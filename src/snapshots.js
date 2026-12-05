/**
 * Persistent, content-addressed workspace snapshots over a private git object
 * store.
 *
 * Every workspace gets one private bare repository under the plugin data
 * directory. A snapshot records the complete work-tree as a git tree object and
 * points a ref at it, so the repository's own `.git` (if any), index, refs and
 * commits are never read or written. Restoring a snapshot rewrites exactly the
 * paths that differ, removes the paths that did not exist yet, and leaves the
 * work tree's file modes and symlinks as the snapshot recorded them.
 */

import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

/** Ignore patterns written into each private repository beyond the work tree's own `.gitignore`. */
const DEFAULT_EXCLUDE = ['node_modules/', '.venv/', 'venv/', '__pycache__/', '.pytest_cache/', '.cache/']

/** Bytes one snapshot diff may return before the summary is marked truncated. */
const DIFF_MAX_BYTES = 32 * 1024 * 1024
/** Paths listed in one capture/restore result. */
const PATH_LIST_LIMIT = 100
/** Bounds for the prune-only cleanup of ignored files created after a cut. */
const IGNORED_CLEANUP_LIMIT = 500
const IGNORED_CLEANUP_BYTES = 100 * 1024 * 1024

/** A response that cannot be served as ordinary data. */
export class SnapshotError extends Error {
  constructor(message, code = 'snapshot/failed', details = {}) {
    super(message)
    this.name = 'SnapshotError'
    this.code = code
    this.details = details
  }
}

/** Whether an fs error names a missing path. */
function isMissing(error) {
  return error?.code === 'ENOENT'
}

/** Whether one repo-relative path stays inside the work tree. */
function isSafeRelative(relative) {
  if (typeof relative !== 'string' || relative === '') return false
  if (relative.startsWith('/') || relative.startsWith('\\')) return false
  if (/^[A-Za-z]:[\\/]/.test(relative)) return false
  return !relative.split(/[\\/]/).some((segment) => segment === '..' || segment === '')
}

/** Keep only work-tree-relative paths that are safe as literal git pathspecs. */
function sanitizeExcludePaths(list) {
  if (!Array.isArray(list)) return []
  const out = []
  const seen = new Set()
  for (const raw of list) {
    if (typeof raw !== 'string') continue
    const value = raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
    if (!isSafeRelative(value) || value.startsWith(':') || seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out.filter((candidate) => !out.some((other) => other !== candidate && candidate.startsWith(`${other}/`))).sort()
}

/** Literal pathspecs restricting a git operation to the selected paths. */
function selectionPathspecs(excludePaths) {
  const excludes = sanitizeExcludePaths(excludePaths)
  if (excludes.length === 0) return null
  return ['.', ...excludes.map((value) => `:(exclude,literal)${value}`)]
}

/** Hard cap a list of paths. */
function capPaths(paths) {
  return paths.length <= PATH_LIST_LIMIT ? paths : paths.slice(0, PATH_LIST_LIMIT)
}

/** Produce a git ref component that cannot collide with ref syntax. */
function refComponent(value) {
  return String(value || 'unknown').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 120)
}

/** Map one `diff-tree --name-status -z` status letter to a summary bucket. */
function bucketOf(status) {
  if (status === 'A') return 'added'
  if (status === 'D') return 'deleted'
  return 'modified'
}

/**
 * Snapshot and restore one or more workspaces.
 */
export class SnapshotStore {
  /**
   * @param options - data directory, git runner, ignore patterns, logger.
   */
  constructor(options) {
    this.dataDir = options.dataDir
    this.runner = options.runner
    this.exclude = Array.isArray(options.exclude) && options.exclude.length > 0 ? options.exclude : DEFAULT_EXCLUDE
    this.protectedPaths = Array.isArray(options.protectedPaths) ? options.protectedPaths.filter(Boolean) : []
    this.maxFiles = Number.isSafeInteger(options.maxFiles) && options.maxFiles > 0 ? options.maxFiles : 20_000
    this.probeTimeoutMs = Number.isSafeInteger(options.probeTimeoutMs) && options.probeTimeoutMs > 0 ? options.probeTimeoutMs : 8_000
    this.logger = options.logger
    this.probes = new Map()
    this.blocked = new Map()
    this.repoDir = path.join(this.dataDir, 'repos')
    this.repos = new Map()
    this.tail = Promise.resolve()
  }

  /**
   * Serialize every mutating snapshot operation. Snapshots are small enough
   * that one queue keeps the private index and repositories race-free.
   * @param operation - queued operation.
   * @returns the operation's result.
   */
  exclusive(operation) {
    const run = this.tail.then(operation, operation)
    this.tail = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  /** @returns {Promise<boolean>} whether git is usable. */
  async available() {
    return this.runner.available || (await this.runner.ready()) !== null
  }

  /**
   * Resolve (and lazily initialize) the private repository for one work tree.
   * @param cwd - absolute work-tree directory.
   * @param signal - cancellation.
   * @returns {Promise<{id: string, cwd: string, gitDir: string}>}
   */
  async ensureRepo(cwd, signal) {
    const canonical = await fs.realpath(path.resolve(cwd)).catch((error) => {
      if (isMissing(error)) throw new SnapshotError(`工作目录不存在：${cwd}`, 'snapshot/cwd-missing')
      throw error
    })
    const stat = await fs.stat(canonical)
    if (!stat.isDirectory()) throw new SnapshotError(`工作目录不是目录：${canonical}`, 'snapshot/cwd-invalid')
    const id = createHash('sha1').update(canonical).digest('hex').slice(0, 16)
    const cached = this.repos.get(id)
    if (cached) return cached
    const gitDir = path.join(this.repoDir, id)
    const created = await fs.mkdir(gitDir, { recursive: true }).then(() => exists(path.join(gitDir, 'HEAD')))
    if (!created) {
      const init = await this.runner.run(['init', '-q', '--bare', gitDir], { signal })
      if (init.exitCode !== 0) throw new SnapshotError(`初始化快照仓库失败：${init.stderr.trim()}`, 'snapshot/init-failed')
      for (const [key, value] of [
        ['core.bare', 'false'],
        ['core.autocrlf', 'false'],
        ['core.safecrlf', 'false'],
        ['core.logAllRefUpdates', 'false'],
        // Desktop on Windows often sits deeper than MAX_PATH; let git use the
        // long-path API instead of failing captures for nested projects.
        ['core.longpaths', 'true'],
      ]) {
        const configured = await this.runner.run(['--git-dir', gitDir, 'config', key, value], { signal })
        if (configured.exitCode !== 0) throw new SnapshotError(`配置快照仓库失败：${configured.stderr.trim()}`, 'snapshot/init-failed')
      }
    }
    const repo = { id, cwd: canonical, gitDir, exclude: this.excludesFor(canonical) }
    await this.writeExcludes(repo)
    this.repos.set(id, repo)
    return repo
  }

  /** Ignore patterns for one work tree, including plugin/DSH data directories inside it. */
  excludesFor(cwd) {
    const patterns = [...this.exclude]
    for (const protectedPath of this.protectedPaths) {
      const relative = path.relative(cwd, path.resolve(protectedPath))
      if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) continue
      const posix = relative.split(path.sep).join('/')
      if (posix !== '') patterns.push(`${posix}/`)
    }
    return patterns
  }

  /** Write the private ignore list so dependency directories never enter snapshots. */
  async writeExcludes(repo) {
    const file = path.join(repo.gitDir, 'info', 'exclude')
    const body = [
      '# timeback: private snapshot ignore list (never written into the work tree)',
      ...repo.exclude,
      '',
    ].join('\n')
    try {
      await fs.mkdir(path.dirname(file), { recursive: true })
      const current = await fs.readFile(file, 'utf8').catch(() => undefined)
      if (current === body) return
      await fs.writeFile(file, body, 'utf8')
    } catch (error) {
      if (this.logger) this.logger.warn?.(`timeback: cannot write snapshot exclude file: ${error?.message ?? error}`)
    }
  }

  /** @returns {object|undefined} a cached "too large" verdict for one work tree. */
  blockedWorkspace(cwd) {
    let canonical
    try {
      canonical = path.resolve(cwd)
    } catch {
      return undefined
    }
    return this.blocked.get(canonical)
  }

  /**
   * Cheaply bound one work tree before a real snapshot. `git add --dry-run`
   * lists what would be staged without writing any object, so an accidentally
   * huge workspace (a home directory, a dataset root) is refused before it can
   * consume time and disk.
   * @returns {Promise<{ok: boolean, files?: number, reason?: string}>}
   */
  async probeWorkspace(repo, signal, excludePaths = []) {
    const excludes = sanitizeExcludePaths(excludePaths)
    const cacheKey = `${repo.id}:${excludes.join('|')}`
    const cached = this.probes.get(cacheKey)
    if (cached) return cached
    const probeIndex = path.join(repo.gitDir, 'probe.index')
    const probeLock = `${probeIndex}.lock`
    const env = { GIT_INDEX_FILE: probeIndex }
    const isLockError = (result) =>
      result?.exitCode !== 0 &&
      /\.lock['"]?: File exists|Another git process seems to be running|Unable to create .*\.lock/i.test(String(result?.stderr || ''))
    const clean = async () => {
      await fs.rm(probeIndex, { force: true }).catch(() => {})
      await fs.rm(probeLock, { force: true }).catch(() => {})
    }
    const run = async () => {
      const pathspecs = selectionPathspecs(excludes)
      return this.git(repo, ['--work-tree', repo.cwd, 'add', '-A', '--ignore-errors', '--dry-run', '--', ...(pathspecs ?? ['.'])], {
        env,
        signal,
        timeoutMs: this.probeTimeoutMs,
        maxBytes: 2 * 1024 * 1024,
      })
    }
    let verdict
    try {
      await clean()
      let dryRun = await run()
      // On Windows a timed-out/killed git can leave probe.index.lock behind;
      // clear it and retry once instead of blaming the workspace size.
      if (isLockError(dryRun)) {
        await clean()
        await new Promise((resolve) => setTimeout(resolve, 250))
        dryRun = await run()
      }
      const lines = dryRun.stdout === '' ? 0 : dryRun.stdout.split('\n').filter((line) => line !== '').length
      if (dryRun.truncated || lines > this.maxFiles) {
        verdict = { ok: false, tooLarge: true, files: dryRun.truncated ? -1 : lines, reason: 'workspace-too-large' }
      } else if (isLockError(dryRun)) {
        verdict = { ok: false, code: 'probe-failed', reason: `git lock is stuck: ${dryRun.stderr.trim().slice(0, 200)}` }
      } else if (dryRun.exitCode !== 0 && dryRun.exitCode !== 1) {
        verdict = { ok: false, code: 'probe-failed', reason: dryRun.stderr.trim().slice(0, 200) || `git exit ${dryRun.exitCode}` }
      } else {
        verdict = { ok: true }
      }
    } catch (error) {
      const message = String(error?.message ?? error)
      verdict = {
        ok: false,
        code: /timed? ?out|timeout/i.test(message) ? 'probe-timeout' : 'probe-failed',
        reason: message,
      }
    } finally {
      await clean()
    }
    this.probes.set(cacheKey, verdict)
    if (!verdict.ok && verdict.tooLarge && excludes.length === 0) {
      this.blocked.set(repo.cwd, verdict)
      this.logger?.warn?.(
        `timeback: refusing to snapshot ${repo.cwd}: ${verdict.reason}` +
          (verdict.files > 0 ? ` (${verdict.files} files > maxFiles ${this.maxFiles})` : '') +
          '; raise maxFiles or add exclude patterns to enable snapshots for this workspace',
      )
    }
    return verdict
  }

  /** Run git against one private snapshot repository. */
  git(repo, args, options = {}) {
    return this.runner.run(['--git-dir', repo.gitDir, ...args], options)
  }

  /**
   * Remove a lock file left behind by a killed/timed-out git process. All
   * private-repository operations are serialized by `exclusive()`, so a lock in
   * our own data directory cannot belong to a live timeback operation; on
   * Windows git sometimes leaves it after a timeout and every later snapshot
   * would fail forever with "Another git process seems to be running".
   */
  async clearStaleLock(gitDir, name = 'index.lock') {
    try {
      await fs.rm(path.join(gitDir, name), { force: true })
    } catch {
      // No lock present / not removable.
    }
  }

  /**
   * Stage the work tree into the private index and return its tree id.
   * @param repo - private repository.
   * @param signal - cancellation.
   * @returns {Promise<string>} tree object id.
   */
  async treeOfHead(repo, signal, excludePaths = []) {
    await this.clearStaleLock(repo.gitDir)
    const pathspecs = selectionPathspecs(excludePaths)
    // A selection needs a fresh index, otherwise files outside the selection
    // would survive from the previous full capture.
    const indexPath = pathspecs ? path.join(repo.gitDir, 'index.filtered') : path.join(repo.gitDir, 'index')
    if (pathspecs) {
      await fs.rm(indexPath, { force: true })
      await this.clearStaleLock(repo.gitDir, 'index.filtered.lock')
    }
    const env = { GIT_INDEX_FILE: indexPath }
    try {
      const args = ['--work-tree', repo.cwd, 'add', '-A', '--ignore-errors']
      if (pathspecs) args.push('--', ...pathspecs)
      const add = await this.git(repo, args, { env, signal })
      // Exit code 1 means individual unreadable entries were skipped; the tree
      // built from everything else is still usable.
      if (add.exitCode !== 0 && add.exitCode !== 1) {
        throw new SnapshotError(`快照失败（git add）：${add.stderr.trim()}`, 'snapshot/add-failed')
      }
      const write = await this.git(repo, ['write-tree'], { env, signal })
      if (write.exitCode !== 0) throw new SnapshotError(`快照失败（write-tree）：${write.stderr.trim()}`, 'snapshot/tree-failed')
      const tree = write.stdout.trim()
      if (!/^[0-9a-f]{40,64}$/.test(tree)) throw new SnapshotError('快照失败：git 返回了无效的 tree id', 'snapshot/tree-invalid')
      return tree
    } finally {
      if (pathspecs) {
        await fs.rm(indexPath, { force: true }).catch(() => {})
        await this.clearStaleLock(repo.gitDir, 'index.filtered.lock')
      }
    }
  }

  /**
   * Capture the work tree as a snapshot tree and preserve it with a ref.
   * @param options - workspace, session, checkpoint identity, previous tree.
   * @returns {Promise<{tree: string, repoId: string, cwd: string, files: object|null}>}
   */
  async capture(options) {
    return this.exclusive(async () => {
      await this.available()
      const repo = await this.ensureRepo(options.cwd, options.signal)
      const excludePaths = sanitizeExcludePaths(options.excludePaths)
      const blocked = excludePaths.length === 0 ? this.blocked.get(repo.cwd) : undefined
      if (blocked) {
        throw new SnapshotError(
          `工作区过大，未创建文件快照（${blocked.reason}）。可在插件配置里提高 maxFiles 或添加 exclude 规则。`,
          'snapshot/workspace-too-large',
          { files: blocked.files ?? null, maxFiles: this.maxFiles },
        )
      }
      const probe = await this.probeWorkspace(repo, options.signal, excludePaths)
      if (!probe.ok) {
        if (probe.tooLarge || probe.reason === 'workspace-too-large') {
          throw new SnapshotError(
            `工作区过大，未创建文件快照（${probe.reason}）。可在插件配置里提高 maxFiles 或添加 exclude 规则。`,
            'snapshot/workspace-too-large',
            { files: probe.files ?? null, maxFiles: this.maxFiles },
          )
        }
        throw new SnapshotError(
          `快照前检查失败（${probe.reason}）。请重试；如果反复出现，请清理 dataDir/repos 下的 *.lock 文件。`,
          'snapshot/probe-failed',
          { reason: probe.reason, maxFiles: this.maxFiles },
        )
      }
      const tree = await this.treeOfHead(repo, options.signal, excludePaths)
      const ref = `refs/timeback/${refComponent(options.sessionId)}/${refComponent(options.checkpointId)}`
      const updated = await this.git(repo, ['update-ref', ref, tree], { signal: options.signal })
      if (updated.exitCode !== 0) {
        throw new SnapshotError(`保存快照引用失败：${updated.stderr.trim()}`, 'snapshot/ref-failed')
      }
      let files = null
      if (options.previousTree && /^[0-9a-f]{40,64}$/.test(options.previousTree) && options.previousTree !== tree) {
        files = await this._diffSummary(repo, options.previousTree, tree, options.signal)
      }
      return { tree, repoId: repo.id, cwd: repo.cwd, files }
    })
  }

  /**
   * Summarize the paths that differ between two snapshot trees.
   * @returns {Promise<{total: number, added: string[], modified: string[], deleted: string[], files: object[], truncated: boolean}>}
   */
  async diffTrees(options) {
    return this.exclusive(async () => {
      await this.available()
      const repo = await this.ensureRepo(options.cwd, options.signal)
      return this._diffSummary(repo, options.fromTree, options.toTree, options.signal)
    })
  }

  async _diffSummary(repo, fromTree, toTree, signal) {
    const entries = await this._diffEntries(repo, fromTree, toTree, signal, DIFF_MAX_BYTES, true)
    const added = []
    const modified = []
    const deleted = []
    const byBucket = { added, modified, deleted }
    for (const entry of entries.entries) {
      const bucket = bucketOf(entry.status)
      if (byBucket[bucket].length < PATH_LIST_LIMIT) byBucket[bucket].push(entry.path)
    }
    return {
      total: entries.entries.length,
      added,
      modified,
      deleted,
      files: entries.entries.slice(0, PATH_LIST_LIMIT).map((entry) => ({ path: entry.path, status: bucketOf(entry.status) })),
      truncated: entries.truncated || entries.entries.length > PATH_LIST_LIMIT,
    }
  }

  /**
   * Read `diff-tree --raw -z` records: `:<oldmode> <newmode> <oldsha> <newsha>
   * <status>\0<path>\0`. Modes identify symlinks and gitlinks (nested
   * repositories), which restore must never treat as ordinary files.
   * @returns {Promise<{entries: {status: string, path: string, oldMode: string, newMode: string}[], truncated: boolean}>}
   */
  async _diffEntries(repo, fromTree, toTree, signal, maxBytes, allowTruncated) {
    const diff = await this.git(
      repo,
      ['diff-tree', '-r', '--raw', '--no-renames', '-z', fromTree, toTree],
      { signal, maxBytes: maxBytes ?? DIFF_MAX_BYTES },
    )
    if (diff.exitCode !== 0) throw new SnapshotError(`比较快照失败：${diff.stderr.trim()}`, 'snapshot/diff-failed')
    const parts = diff.stdout.split('\0')
    const entries = []
    for (let index = 0; index + 1 < parts.length; index += 2) {
      const metadata = parts[index]
      const file = parts[index + 1]
      if (metadata === '' || file === '' || metadata[0] !== ':') continue
      const fields = metadata.slice(1).split(' ')
      if (fields.length < 5) continue
      const status = fields[4][0]
      if (!isSafeRelative(file)) continue
      entries.push({ status, path: file, oldMode: fields[0], newMode: fields[1] })
    }
    if (diff.truncated && !allowTruncated) {
      throw new SnapshotError('快照差异过大，无法安全恢复', 'snapshot/diff-too-large')
    }
    return { entries, truncated: diff.truncated }
  }

  /**
   * Restore the work tree to one snapshot tree.
   *
   * Deletions run before checkouts so a file that became a directory (or the
   * reverse) cannot block the restore; paths whose entry is a nested repository
   * (gitlink) in either tree are never written or recursively deleted, because
   * their contents are not part of the snapshot.
   * @returns {Promise<{noop: boolean, restored: number, deleted: number, skipped: number, gitlinks: number, failed: string[], restoredPaths: string[], deletedPaths: string[]}>}
   */
  async restore(options) {
    return this.exclusive(async () => {
      await this.available()
      const repo = await this.ensureRepo(options.cwd, options.signal)
      const type = await this.git(repo, ['cat-file', '-t', options.targetTree], { signal: options.signal })
      if (type.exitCode !== 0 || type.stdout.trim() !== 'tree') {
        throw new SnapshotError('目标文件快照不存在或已损坏', 'snapshot/target-missing')
      }
      const excludePaths = sanitizeExcludePaths(options.excludePaths)
      const currentTree = options.currentTree ?? (await this.treeOfHead(repo, options.signal, excludePaths))
      if (currentTree === options.targetTree) {
        return { noop: true, restored: 0, deleted: 0, skipped: 0, gitlinks: 0, failed: [], restoredPaths: [], deletedPaths: [] }
      }
      const entries = await this._diffEntries(repo, currentTree, options.targetTree, options.signal, DIFF_MAX_BYTES, false)
      return this.applyRestoreEntries(repo, options, entries.entries)
    })
  }

  /**
   * Restore only the paths attributable to one Session, leaving changes made by
   * other branches in the same work tree alone. `sessionTree` is the Session's
   * latest snapshot, `currentTree` the live pre-restore tree, and `paths` the
   * union of files this Session changed after the cut. A candidate is protected
   * when the live tree differs from the Session's latest tree for that path
   * (another branch wrote it after this Session's last snapshot).
   * @returns {Promise<object>} restore counts plus protected/scoped metadata.
   */
  async restoreScoped(options) {
    return this.exclusive(async () => {
      await this.available()
      const repo = await this.ensureRepo(options.cwd, options.signal)
      const type = await this.git(repo, ['cat-file', '-t', options.targetTree], { signal: options.signal })
      if (type.exitCode !== 0 || type.stdout.trim() !== 'tree') {
        throw new SnapshotError('目标文件快照不存在或已损坏', 'snapshot/target-missing')
      }
      const candidates = [...new Set((Array.isArray(options.paths) ? options.paths : []).filter((entry) => isSafeRelative(entry)))]
      if (candidates.length === 0) {
        return { noop: true, scoped: true, restored: 0, deleted: 0, skipped: 0, gitlinks: 0, failed: [], restoredPaths: [], deletedPaths: [], protectedPaths: [], selectedPaths: [] }
      }
      const excludePaths = sanitizeExcludePaths(options.excludePaths)
      const currentTree = options.currentTree ?? (await this.treeOfHead(repo, options.signal, excludePaths))
      if (currentTree === options.targetTree) {
        return { noop: true, scoped: true, restored: 0, deleted: 0, skipped: 0, gitlinks: 0, failed: [], restoredPaths: [], deletedPaths: [], protectedPaths: [], selectedPaths: [] }
      }
      const candidateSet = new Set(candidates)
      // Paths another branch changed after this Session's latest snapshot are
      // not ours to revert. Compare only the candidate set, not the whole tree.
      let protectedPaths = []
      if (options.sessionTree && options.sessionTree !== currentTree) {
        const other = await this._diffEntries(repo, options.sessionTree, currentTree, options.signal, DIFF_MAX_BYTES, false)
        protectedPaths = other.entries.map((entry) => entry.path).filter((entry) => candidateSet.has(entry))
      }
      const protectedSet = new Set(protectedPaths)
      const selected = candidates.filter((entry) => !protectedSet.has(entry))
      if (selected.length === 0) {
        return { noop: true, scoped: true, restored: 0, deleted: 0, skipped: 0, gitlinks: 0, failed: [], restoredPaths: [], deletedPaths: [], protectedPaths: capPaths(protectedPaths), selectedPaths: [] }
      }
      const selectedSet = new Set(selected)
      const entries = await this._diffEntries(repo, currentTree, options.targetTree, options.signal, DIFF_MAX_BYTES, false)
      const filtered = entries.entries.filter((entry) => selectedSet.has(entry.path))
      const applied = await this.applyRestoreEntries(repo, options, filtered)
      return {
        ...applied,
        scoped: true,
        protectedPaths: capPaths(protectedPaths),
        selectedPaths: capPaths(selected),
      }
    })
  }

  /** Apply already-diffed entries to the work tree. */
  async applyRestoreEntries(repo, options, entries) {
    const restorePaths = []
    const deletePaths = []
    let gitlinks = 0
    for (const entry of entries) {
      const gitlink = entry.oldMode === '160000' || entry.newMode === '160000'
      if (gitlink) {
        gitlinks += 1
        continue
      }
      if (entry.status === 'D') deletePaths.push(entry.path)
      else restorePaths.push(entry.path)
    }
    const failed = []
    let deleted = 0
    let skipped = 0
    if (options.deleteExtra === false) {
      skipped = deletePaths.length
    } else if (deletePaths.length > 0) {
      for (const relative of deletePaths) {
        try {
          await fs.rm(path.join(repo.cwd, relative), { force: true, recursive: true })
          deleted += 1
        } catch (error) {
          failed.push(`${relative}: ${error?.message ?? error}`)
        }
      }
    }
    if (deletePaths.length > 0) await this.pruneEmptyDirs(repo.cwd, deletePaths)
    if (restorePaths.length > 0) await this._checkoutPaths(repo, options.targetTree, restorePaths, failed, options.signal)
    return {
      noop: false,
      restored: restorePaths.length,
      deleted,
      skipped,
      gitlinks,
      failed,
      restoredPaths: capPaths(restorePaths),
      deletedPaths: capPaths(deletePaths),
    }
  }

  /**
   * Full path list changed between two snapshot trees. Used to attribute later
   * turns of one Session to that Session rather than to the whole workspace.
   * @returns {Promise<{paths: string[], truncated: boolean}>}
   */
  async changedPaths(options) {
    return this.exclusive(async () => {
      await this.available()
      const repo = await this.ensureRepo(options.cwd, options.signal)
      for (const tree of [options.fromTree, options.toTree]) {
        const type = await this.git(repo, ['cat-file', '-t', tree], { signal: options.signal })
        if (type.exitCode !== 0 || type.stdout.trim() !== 'tree') {
          throw new SnapshotError('文件快照不存在或已损坏', 'snapshot/target-missing')
        }
      }
      const entries = await this._diffEntries(repo, options.fromTree, options.toTree, options.signal, DIFF_MAX_BYTES, true)
      return { paths: entries.entries.map((entry) => entry.path), truncated: entries.truncated }
    })
  }

  /**
   * Move ignored/untracked files created after a checkpoint out of the work
   * tree. Git snapshots deliberately never capture ignored content, so a
   * delete-after that only restores the snapshot leaves generated logs/data
   * behind and a fresh Session can still read and reuse them. Prune calls this
   * explicitly; moved files are kept under dataDir/restore-trash so the action
   * is recoverable. Returns counts and a cap-safe skip reason.
   */
  async cleanupIgnoredAfter(options = {}) {
    return this.exclusive(async () => {
      await this.available()
      if (!options.cwd) return { moved: 0, failed: [], trashDir: null, skippedReason: 'missing-cwd' }
      const repo = await this.ensureRepo(options.cwd, options.signal)
      const excludes = sanitizeExcludePaths(options.excludePaths)
      const pathspecs = selectionPathspecs(excludes) ?? ['.']
      const listed = await this.git(
        repo,
        ['--work-tree', repo.cwd, 'ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', ...pathspecs],
        { cwd: repo.cwd, signal: options.signal, maxBytes: 8 * 1024 * 1024 },
      )
      if (listed.exitCode !== 0) return { moved: 0, failed: [], trashDir: null, skippedReason: `ls-files: ${listed.stderr.trim().slice(0, 200)}` }
      if (listed.truncated) return { moved: 0, failed: [], trashDir: null, skippedReason: 'ignored-file-list-too-large' }
      const cutoff = Number.isFinite(options.after) ? Number(options.after) : NaN
      if (!Number.isFinite(cutoff)) return { moved: 0, failed: [], trashDir: null, skippedReason: 'missing-cutoff' }
      const relativePaths = [...new Set(listed.stdout.split('\0').filter((value) => isSafeRelative(value)))]
      const candidates = []
      let totalBytes = 0
      for (const relative of relativePaths) {
        let stat
        try {
          stat = await fs.lstat(path.join(repo.cwd, relative))
        } catch {
          continue
        }
        if (!stat.isFile() && !stat.isSymbolicLink()) continue
        if (stat.mtimeMs <= cutoff) continue
        totalBytes += stat.size
        candidates.push({ relative, size: stat.size })
      }
      if (candidates.length === 0) return { moved: 0, failed: [], trashDir: null, skippedReason: null, candidates: 0 }
      if (candidates.length > IGNORED_CLEANUP_LIMIT || totalBytes > IGNORED_CLEANUP_BYTES) {
        return {
          moved: 0,
          failed: [],
          trashDir: null,
          skippedReason: 'ignored-files-too-many',
          candidates: candidates.length,
          bytes: totalBytes,
        }
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const trashDir = path.join(this.dataDir, 'restore-trash', `${stamp}-${randomUUID().slice(0, 8)}`)
      await fs.mkdir(trashDir, { recursive: true, mode: 0o700 })
      const moved = []
      const failed = []
      for (const candidate of candidates) {
        const source = path.join(repo.cwd, candidate.relative)
        const destination = path.join(trashDir, candidate.relative)
        try {
          await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 })
          try {
            await fs.rename(source, destination)
          } catch (error) {
            if (error?.code !== 'EXDEV') throw error
            await fs.copyFile(source, destination)
            await fs.rm(source, { force: true })
          }
          moved.push(candidate.relative)
        } catch (error) {
          failed.push(`${candidate.relative}: ${error?.message ?? error}`)
        }
      }
      if (moved.length > 0) await this.pruneEmptyDirs(repo.cwd, moved)
      try {
        await fs.writeFile(
          path.join(trashDir, 'manifest.json'),
          `${JSON.stringify({ createdAt: Date.now(), cwd: repo.cwd, after: cutoff, moved, failed }, null, 2)}\n`,
          { encoding: 'utf8', mode: 0o600 },
        )
      } catch {
        // The moved files are the important part.
      }
      return { moved: moved.length, movedPaths: capPaths(moved), failed: capPaths(failed), trashDir, skippedReason: null }
    })
  }

  /**
   * Forget the refs of dropped checkpoints so their objects become reachable
   * only when some other ref still points at them, then let git collect.
   * @param sessionId - owning session.
   * @param checkpointIds - dropped checkpoint ids.
   */
  async dropCheckpointRefs(sessionId, checkpointIds) {
    if (!Array.isArray(checkpointIds) || checkpointIds.length === 0) return
    await this.exclusive(async () => {
      for (const [repoId, repo] of this.repos) {
        for (const checkpointId of checkpointIds) {
          const ref = `refs/timeback/${refComponent(sessionId)}/${refComponent(checkpointId)}`
          await this.git(repo, ['update-ref', '-d', ref], {}).catch(() => {})
        }
        // A quick opportunistic collection; failures are harmless.
        await this.git(repo, ['gc', '--auto', '--quiet'], {}).catch(() => {})
        this.probes.delete(repoId)
      }
    })
  }

  /**
   * Refuse restore paths occupied by a non-empty directory that git never
   * snapshotted, so `checkout-index -f` can never silently drop ignored or
   * untracked content. Empty directories are already safe to replace.
   * @returns {Promise<string[]>} paths that are still safe to check out.
   */
  async preflightPaths(repo, paths, failed) {
    const safe = []
    for (const relative of paths) {
      const target = path.join(repo.cwd, relative)
      try {
        const stat = await fs.lstat(target)
        if (!stat.isDirectory()) {
          safe.push(relative)
          continue
        }
        try {
          await fs.rmdir(target)
          safe.push(relative)
        } catch (error) {
          if (isMissing(error)) {
            safe.push(relative)
            continue
          }
          failed.push(`${relative}: ${error?.code === 'ENOTEMPTY' ? '非空目录挡住了恢复，且其中内容未被快照（已跳过，防止删除未跟踪文件）' : error?.message ?? error}`)
        }
      } catch (error) {
        if (isMissing(error)) safe.push(relative)
        else failed.push(`${relative}: ${error?.message ?? error}`)
      }
    }
    return safe
  }

  /** Write selected snapshot paths into the work tree from one target tree index. */
  async _checkoutPaths(repo, targetTree, paths, failed, signal) {
    const indexFile = path.join(repo.gitDir, `restore-${randomUUID()}.index`)
    const env = { GIT_INDEX_FILE: indexFile }
    try {
      const read = await this.git(repo, ['read-tree', targetTree], { env, signal })
      if (read.exitCode !== 0) throw new SnapshotError(`准备恢复索引失败：${read.stderr.trim()}`, 'snapshot/restore-index-failed')
      const safe = await this.preflightPaths(repo, paths, failed)
      if (safe.length === 0) return
      const checkout = await this.runner.run(
        ['--git-dir', repo.gitDir, 'checkout-index', '-f', '-z', '--stdin'],
        { cwd: repo.cwd, env, stdin: `${safe.join('\0')}\0`, signal },
      )
      if (checkout.exitCode === 0) return
      // One bad path (permission, a directory in the way) must not abandon the rest.
      for (const relative of safe) {
        const single = await this.runner.run(
          ['--git-dir', repo.gitDir, 'checkout-index', '-f', '-z', '--stdin'],
          { cwd: repo.cwd, env, stdin: `${relative}\0`, signal },
        )
        if (single.exitCode === 0) continue
        const recovered = await this.clearConflict(repo.cwd, relative)
        if (recovered.ok) {
          const retry = await this.runner.run(
            ['--git-dir', repo.gitDir, 'checkout-index', '-f', '-z', '--stdin'],
            { cwd: repo.cwd, env, stdin: `${relative}\0`, signal },
          )
          if (retry.exitCode === 0) continue
        }
        failed.push(`${relative}: ${recovered.reason ?? (single.stderr.trim().split('\n').pop() || 'checkout failed')}`)
      }
    } finally {
      await fs.rm(indexFile, { force: true }).catch(() => {})
    }
  }

  /**
   * Remove an empty directory that blocks restoring a file at the same path.
   * A non-empty directory may hold ignored/untracked content that git never
   * snapshotted, so it is refused rather than deleted.
   * @returns {Promise<{ok: boolean, reason?: string}>}
   */
  async clearConflict(cwd, relative) {
    try {
      const target = path.join(cwd, relative)
      const stat = await fs.lstat(target)
      if (!stat.isDirectory()) return { ok: false, reason: 'a file occupies this path' }
      await fs.rmdir(target)
      return { ok: true }
    } catch (error) {
      if (error?.code === 'ENOTEMPTY' || error?.code === 'EEXIST') {
        return { ok: false, reason: 'a non-empty directory occupies this path (untracked content is never deleted)' }
      }
      if (isMissing(error)) return { ok: true }
      return { ok: false, reason: error?.message ?? String(error) }
    }
  }

  /** Remove directories left empty by deleted files, never above the work tree. */
  async pruneEmptyDirs(cwd, relativePaths) {
    const directories = new Set()
    for (const relative of relativePaths) {
      let directory = path.dirname(relative)
      while (directory && directory !== '.' && directory !== '/') {
        directories.add(directory)
        directory = path.dirname(directory)
      }
    }
    const ordered = [...directories].sort((left, right) => right.split('/').length - left.split('/').length)
    for (const relative of ordered) {
      try {
        await fs.rmdir(path.join(cwd, relative))
      } catch {
        // Not empty, missing, or not a directory: nothing to clean.
      }
    }
  }
}

/** Whether a path exists. */
async function exists(target) {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

export default SnapshotStore
