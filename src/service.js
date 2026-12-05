/**
 * Timeback service: capture a workspace snapshot at every conversation turn,
 * expose the conversation/branch tree, and rewind conversation and files
 * together by forking the Session and restoring the matching snapshot.
 *
 * The Session log remains the only authority for conversation state. The
 * registry and the snapshot store are derived sidecars keyed by Session id and
 * event sequence numbers; nothing here appends Session events.
 */

import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { NotesStore } from './notes.js'
import { workspaceContains, workspaceKey } from './registry.js'

/** A user-facing operation failure. */
export class TimebackError extends Error {
  constructor(message, code = 'timeback/failed', details = {}) {
    super(message)
    this.name = 'TimebackError'
    this.code = code
    this.details = details
  }
}

/** The text of one direct human prompt, bounded for a tree label. */
function promptText(message, limit = 96) {
  const blocks = Array.isArray(message?.content) ? message.content : []
  for (const block of blocks) {
    if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '') {
      const collapsed = block.text.replace(/\s+/g, ' ').trim()
      return collapsed.length <= limit ? collapsed : `${collapsed.slice(0, limit - 1)}…`
    }
  }
  return null
}

/** Extract display text from a title string or a SessionTitleSnapshot object. */
function titleText(value) {
  if (typeof value === 'string') return value.trim()
  if (value && typeof value === 'object' && typeof value.title === 'string') return value.title.trim()
  return ''
}

/** Whether a session is a top-level conversation timeback should record. */
function eligible(session) {
  const header = session?.header
  if (!header) return false
  if (header.origin === 'subagent' || (header.delegationDepth ?? 0) > 0) return false
  return typeof header.cwd === 'string' && header.cwd !== ''
}

/** Shorten a session id for labels. */
function shortSession(sessionId) {
  return String(sessionId).slice(0, 8)
}

/**
 * Orchestrates checkpoints, the branch tree, and rewinds.
 */
/**
 * Compute lineage repairs for trees damaged by older prune versions: a
 * replacement branch left under its archived source (or early sibling branches
 * left under that archived source) disappears from tree() once the source is
 * filtered. Pure so it can be regression-tested without a live registry.
 * @param sessions - registry session records.
 * @param archivedIds - ids currently archived in the workspace.
 * @returns {Array<{sessionId:string,parentSessionId:string|null,forkAtSeq:number|null,forkCheckpointId:string|null}>}
 */
export function computePrunedLineageRepairs(sessions, archivedIds) {
  const archived = new Set([...archivedIds].map((id) => String(id)))
  if (archived.size === 0) return []
  const all = Array.isArray(sessions) ? sessions : []
  const byId = new Map(all.map((session) => [String(session.id), session]))
  const visible = all.filter((session) => !archived.has(String(session.id)))
  const visibleIds = new Set(visible.map((session) => String(session.id)))
  const replacementFor = new Map()
  for (const session of visible) {
    const source = session.pruneSourceSessionId ? String(session.pruneSourceSessionId) : null
    if (source && archived.has(source)) replacementFor.set(source, String(session.id))
  }
  // Old prune versions have no marker. Among a filtered parent's visible
  // children, the replacement is the one forked at the latest cut; earlier
  // forks are the sibling branches that must be adopted by it.
  for (const archivedId of archived) {
    if (replacementFor.has(archivedId)) continue
    const kids = visible
      .filter((session) => String(session.parentSessionId ?? '') === archivedId)
      .sort((left, right) => (Number(right.forkAtSeq) || 0) - (Number(left.forkAtSeq) || 0) || (Number(right.createdAt) || 0) - (Number(left.createdAt) || 0))
    if (kids.length > 0) replacementFor.set(archivedId, String(kids[0].id))
  }
  const resolve = (session, guard = new Set()) => {
    const id = String(session.id)
    if (guard.has(id)) return { parent: null, viaArchived: null }
    guard.add(id)
    const parentId = session.parentSessionId ? String(session.parentSessionId) : null
    if (!parentId) return { parent: null, viaArchived: null }
    const parent = byId.get(parentId)
    if (parent && !archived.has(parentId)) return { parent: parentId, viaArchived: null }
    const replacement = replacementFor.get(parentId)
    if (replacement && replacement !== id && visibleIds.has(replacement)) return { parent: replacement, viaArchived: null }
    if (parent) {
      const up = resolve(parent, guard)
      return { parent: up.parent, viaArchived: parentId }
    }
    return { parent: null, viaArchived: parentId }
  }
  const repairs = []
  for (const session of visible) {
    const oldParent = session.parentSessionId ? String(session.parentSessionId) : null
    const result = resolve(session)
    if (oldParent === result.parent) continue
    const patch = { sessionId: String(session.id), parentSessionId: result.parent }
    if (result.parent === null) {
      patch.forkAtSeq = null
      patch.forkCheckpointId = null
    } else if (result.viaArchived) {
      const archivedParent = byId.get(result.viaArchived)
      patch.forkAtSeq = archivedParent?.forkAtSeq ?? null
      patch.forkCheckpointId = archivedParent?.forkCheckpointId ?? null
    }
    repairs.push(patch)
  }
  return repairs
}

export class TimebackService {
  /**
   * @param options - Host context, resolved config, store, registry.
   */
  constructor(options) {
    this.ctx = options.ctx
    this.config = options.config
    this.store = options.store
    this.registry = options.registry
    this.logger = options.logger
    this.gitAvailable = false
    this.captureMode = this.config.capture === 'off' ? 'off' : this.config.capture === 'all' ? 'all' : 'workspace'
    this.started = false
    this.records = new Map()
    this.summaryCache = { at: 0, map: new Map() }
    this.lifetime = options.lifetime
    this.sessionController = options.sessionController
    this.workingDirectory = options.workingDirectory ?? null
    this.liveSessions = options.sessions ?? null
    this.sessionTitle = options.sessionTitle ?? null
    this.workspaceRegistry = options.workspaceRegistry ?? null
    this.notes = options.notes ?? null
    this.scopedNotes = new Map()
    this.constraints = options.constraints ?? null
    this.notesInit = Promise.resolve()
  }

  /**
   * Notes board for one workspace directory (each workspace gets its own board).
   * The legacy global board is migrated into the first workspace that asks for
   * a board; every other workspace starts empty.
   * @param cwd - canonical workspace directory, or null for the legacy global board.
   * @returns {Promise<NotesStore|null>}
   */
  async notesFor(cwd) {
    if (!this.notes) return null
    if (!cwd) return this.openNotes(this.notes)
    const canonical = await this.canonicalDir(cwd)
    const id = createHash('sha1').update(canonical).digest('hex').slice(0, 16)
    const cached = this.scopedNotes.get(id)
    if (cached) return this.openNotes(cached)
    const dir = path.join(this.config.dataDir, 'boards', id)
    this.notesInit = this.notesInit.then(async () => {
      try {
        await fs.access(path.join(dir, 'notes.json'))
        return
      } catch {
        // First access to this workspace's board.
      }
      await fs.mkdir(dir, { recursive: true, mode: 0o700 })
      const marker = path.join(this.config.dataDir, 'boards', '.legacy-copied')
      let copied = false
      try {
        await fs.access(marker)
        copied = true
      } catch {
        copied = false
      }
      if (!copied) {
        try {
          await fs.copyFile(this.notes.file, path.join(dir, 'notes.json'))
          await fs.cp(this.notes.historyDir, path.join(dir, 'notes-history'), { recursive: true }).catch(() => {})
        } catch {
          // No legacy board, or it could not be copied: start empty.
        }
        await fs.writeFile(marker, new Date().toISOString(), 'utf8').catch(() => {})
      }
    })
    await this.notesInit
    const raced = this.scopedNotes.get(id)
    if (raced) return this.openNotes(raced)
    const store = new NotesStore({ dataDir: dir, logger: this.logger })
    await store.open()
    this.scopedNotes.set(id, store)
    return store
  }

  async openNotes(store) {
    await store.open()
    return store
  }

  /** Notes board selected by an explicit session/cwd (legacy board when absent). */
  async notesForInput(input = {}) {
    if (!input || (!input.cwd && !input.sessionId)) return this.notesFor(null)
    const cwd = await this.resolveWorkspace(input)
    return this.notesFor(cwd)
  }

  /** Current board version of the workspace a session/cwd belongs to. */
  async notesVersionFor(cwd) {
    const notes = await this.notesFor(cwd)
    return notes?.version ?? null
  }

  /** Prepare persistent state and probe git availability. */
  async start() {
    if (this.started) return
    this.started = true
    await this.registry.open()
    this.gitAvailable = await this.store.available()
    if (!this.gitAvailable) {
      this.logger?.warn?.('timeback: git is unavailable, so file snapshots and restores are disabled; conversation branching stays available')
    }
  }

  /** @returns {Promise<object>} plugin health and storage facts. */
  async status() {
    await this.start()
    const sessions = this.registry.sessions()
    return {
      ok: true,
      version: this.config.version ?? '0.0.0',
      service: 'timeback',
      git: this.gitAvailable,
      dataDir: this.config.dataDir,
      capture: this.captureMode,
      workspaces: this.registry.workspaces().length,
      sessions: sessions.length,
      checkpoints: sessions.reduce((total, session) => total + session.checkpoints.length, 0),
      pruneDependencies: this.config.exclude,
    }
  }

  /** The effective working directory for one live Session. */
  cwdOf(session) {
    if (this.workingDirectory?.get) {
      try {
        return this.workingDirectory.get(session)
      } catch {
        // Fall through to the immutable header directory.
      }
    }
    return session?.header?.cwd
  }

  /** The live Session object for one id, when this Host holds it. */
  liveSession(sessionId) {
    try {
      return this.liveSessions?.get?.(sessionId) ?? undefined
    } catch {
      return undefined
    }
  }

  /**
   * Whether automatic snapshots are enabled for one workspace.
   * @param cwd - absolute directory.
   * @returns {Promise<boolean>}
   */
  /** Canonical directory for workspace lookups, falling back to the raw path. */
  async canonicalDir(cwd) {
    if (!cwd) return ''
    try {
      return await fs.realpath(cwd)
    } catch {
      return cwd
    }
  }

  async recordingEnabled(cwd) {
    if (!cwd || this.captureMode === 'off') return false
    if (this.captureMode === 'all') return true
    await this.registry.open()
    return this.registry.isWorkspaceEnabled(await this.canonicalDir(cwd))
  }

  /** Constraints attached directly to one workspace directory. */
  async ownConstraintsFor(cwd) {
    if (!this.constraints || !cwd) return []
    const canonical = await this.canonicalDir(cwd)
    return this.constraints.list(canonical)
  }

  /**
   * Constraints active for a directory: inherited from containing workspace
   * roots plus the directory's own list. Nearest workspace entries come last so
   * more specific constraints read after broader ones.
   */
  async constraintsFor(cwd) {
    if (!this.constraints || !cwd) return []
    const canonical = await this.canonicalDir(cwd)
    const all = await this.constraints.listAll()
    const inherited = all
      .filter((entry) => entry.workspace !== canonical && workspaceContains(entry.workspace, canonical))
      .sort((left, right) => left.workspace.length - right.workspace.length)
      .flatMap((entry) => entry.constraints.map((constraint) => ({ ...constraint, workspace: entry.workspace, inherited: true })))
    const own = (await this.constraints.list(canonical)).map((constraint) => ({
      ...constraint,
      workspace: canonical,
      inherited: false,
    }))
    return [...inherited, ...own]
  }

  /** Session-scoped constraints for one Session id. */
  async sessionConstraintsFor(sessionId) {
    if (!this.constraints || !sessionId) return []
    const list = await this.constraints.listSession(String(sessionId))
    return list.map((entry) => ({ ...entry, scope: 'session', sessionId: String(sessionId), inherited: false }))
  }

  /** Both active constraint groups for one live Session. */
  async activeConstraintsForSession(sessionId, cwd) {
    const workspace = (await this.constraintsFor(cwd)).map((entry) => ({ ...entry, scope: 'workspace' }))
    const session = await this.sessionConstraintsFor(sessionId)
    return { workspace, session }
  }

  /**
   * Resolve the scope/target of a constraint mutation. Workspace is the default
   * for backward compatibility with the first version of the constraint UI.
   */
  constraintTarget(input = {}) {
    const scope = input.scope === 'session' ? 'session' : 'workspace'
    const sessionId = typeof input.sessionId === 'string' && input.sessionId !== '' ? input.sessionId : null
    if (scope === 'session' && !sessionId) {
      throw new TimebackError('缺少 sessionId', 'timeback/session-required')
    }
    return { scope, sessionId }
  }

  async constraintStateFor(target, cwd) {
    const result = { scope: target.scope, constraints: null, sessionConstraints: null, cwd: null, sessionId: target.sessionId }
    if (target.scope === 'workspace' || cwd) {
      const canonical = cwd ? await this.canonicalDir(cwd) : null
      if (canonical) {
        result.cwd = canonical
        result.constraints = await this.constraintsFor(canonical)
      }
    }
    if (target.sessionId) result.sessionConstraints = await this.sessionConstraintsFor(target.sessionId)
    return result
  }

  /** Add a workspace or Session constraint; returns the updated lists. */
  async addConstraint(input = {}) {
    await this.start()
    if (!this.constraints) throw new TimebackError('约束存储不可用', 'timeback/constraints-unavailable')
    const target = this.constraintTarget(input)
    let cwd = null
    let entry
    if (target.scope === 'session') {
      entry = await this.constraints.addSession(target.sessionId, input.text)
      try {
        cwd = await this.resolveWorkspace({ sessionId: target.sessionId })
      } catch {
        cwd = null
      }
    } else {
      cwd = await this.resolveWorkspace(input)
      entry = await this.constraints.add(await this.canonicalDir(cwd), input.text)
    }
    return { entry, ...(await this.constraintStateFor(target, cwd)) }
  }

  async updateConstraint(input = {}) {
    await this.start()
    if (!this.constraints) throw new TimebackError('约束存储不可用', 'timeback/constraints-unavailable')
    const target = this.constraintTarget(input)
    let cwd = null
    let entry
    if (target.scope === 'session') {
      entry = await this.constraints.updateSessionConstraint(target.sessionId, input.id, input.text)
      try {
        cwd = await this.resolveWorkspace({ sessionId: target.sessionId })
      } catch {
        cwd = null
      }
    } else {
      cwd = await this.resolveWorkspace(input)
      entry = await this.constraints.update(await this.canonicalDir(cwd), input.id, input.text)
    }
    return { entry, ...(await this.constraintStateFor(target, cwd)) }
  }

  async deleteConstraint(input = {}) {
    await this.start()
    if (!this.constraints) throw new TimebackError('约束存储不可用', 'timeback/constraints-unavailable')
    const target = this.constraintTarget(input)
    let cwd = null
    let entry
    if (target.scope === 'session') {
      entry = await this.constraints.removeSession(target.sessionId, input.id)
      try {
        cwd = await this.resolveWorkspace({ sessionId: target.sessionId })
      } catch {
        cwd = null
      }
    } else {
      cwd = await this.resolveWorkspace(input)
      entry = await this.constraints.remove(await this.canonicalDir(cwd), input.id)
    }
    return { entry, ...(await this.constraintStateFor(target, cwd)) }
  }

  /**
   * Translate the workspace-root selection onto one capture directory.
   * @param cwd - directory whose tree is snapshotted.
   * @returns {Promise<{root: string|null, excludePaths: string[], excludedAll: boolean}>}
   */
  async selectionFor(cwd) {
    await this.registry.open()
    const selection = this.registry.workspaceSelection(cwd)
    if (!selection.root || selection.excludePaths.length === 0) return { ...selection, excludedAll: false }
    const relative = path.relative(selection.root, await this.canonicalDir(cwd)).split(path.sep).join('/')
    if (relative === '' || relative === '.') return { ...selection, excludedAll: false }
    const translated = []
    for (const excluded of selection.excludePaths) {
      if (excluded === relative || relative.startsWith(`${excluded}/`)) return { ...selection, excludePaths: [], excludedAll: true }
      if (excluded.startsWith(`${relative}/`)) translated.push(excluded.slice(relative.length + 1))
    }
    return { ...selection, excludePaths: translated, excludedAll: false }
  }

  /**
   * Describe the workspace of one directory for the panel.
   * @param cwd - absolute directory, or null when the session has none.
   * @returns {Promise<object>}
   */
  async workspaceStatus(cwd) {
    let root = null
    let exists = false
    if (cwd) {
      try {
        const stat = await fs.stat(cwd)
        exists = stat.isDirectory()
      } catch {
        exists = false
      }
      root = this.registry.workspaceRootFor(await this.canonicalDir(cwd))
    }
    const selection = cwd ? this.registry.workspaceSelection(await this.canonicalDir(cwd)) : { root: null, excludePaths: [] }
    return {
      cwd: cwd ?? null,
      exists,
      root,
      selectionRoot: selection.root,
      mode: this.captureMode,
      enabled: await this.recordingEnabled(cwd),
      excludePaths: [...selection.excludePaths],
      enabledWorkspaces: this.captureMode === 'workspace' ? this.registry.workspaces() : [],
      // Only show opt-outs that actually override an enabled parent workspace;
      // a plain "recording is off" workspace is the default state, not an
      // interesting subdirectory override.
      excludedWorkspaces:
        this.captureMode === 'workspace'
          ? this.registry.excludedWorkspaces().filter((entry) =>
              this.registry.workspaces().some((root) => root.path !== entry.path && workspaceContains(root.path, entry.path)),
            )
          : [],
    }
  }

  /**
   * List the files/directories the user can choose for one workspace.
   * @param input - `{ sessionId?, cwd? }`.
   * @returns {Promise<object>} flat tree plus the current selection.
   */
  async listWorkspaceTree(input) {
    await this.start()
    const cwd = await this.resolveWorkspace(input ?? {})
    const selection = this.registry.workspaceSelection(await this.canonicalDir(cwd))
    const root = selection.root ?? cwd
    const skip = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__', '.pytest_cache', '.cache'])
    const entries = []
    const walk = async (dir, prefix, depth) => {
      if (depth > 10 || entries.length >= 2000) return
      let items
      try {
        items = await fs.readdir(dir, { withFileTypes: true })
      } catch {
        return
      }
      items.sort((left, right) => Number(right.isDirectory()) - Number(left.isDirectory()) || left.name.localeCompare(right.name))
      for (const item of items) {
        if (entries.length >= 2000) return
        if (skip.has(item.name)) continue
        const relative = prefix === '' ? item.name : `${prefix}/${item.name}`
        if (item.isDirectory()) {
          entries.push({ path: relative, type: 'dir' })
          await walk(path.join(dir, item.name), relative, depth + 1)
        } else {
          entries.push({ path: relative, type: 'file' })
        }
      }
    }
    await walk(root, '', 0)
    return { ok: true, cwd, root, excludePaths: [...selection.excludePaths], entries }
  }

  /**
   * Persist the files/directories selected for snapshots.
   * @param input - `{ sessionId?, cwd?, excludePaths }`.
   * @returns {Promise<object>} the updated workspace state.
   */
  async setWorkspacePaths(input) {
    await this.start()
    const resolved = await this.resolveWorkspace(input ?? {})
    if (this.captureMode !== 'workspace') {
      throw new TimebackError(
        this.captureMode === 'off'
          ? '插件配置 capture=off 已关闭自动记录；请修改插件配置后再开启'
          : '插件配置 capture=all 已对所有工作区开启记录，无需单独勾选',
        'timeback/capture-mode-fixed',
      )
    }
    await this.registry.open()
    const root = this.registry.workspaceRootFor(await this.canonicalDir(resolved)) ?? resolved
    await this.registry.setWorkspaceEnabled(root, true)
    const saved = await this.registry.setWorkspaceExcludePaths(root, input?.excludePaths)
    const workspace = await this.workspaceStatus(resolved)
    return { workspace, workspaces: workspace.enabledWorkspaces, ...saved }
  }

  /** Persist the reason a workspace could not be snapshotted for this Session. */
  noteCaptureError(sessionId, message) {
    this.registry
      .updateSession(sessionId, { captureError: message ? String(message).slice(0, 400) : null })
      .catch(() => {})
  }

  /** In-memory capture state for one live Session. */
  record(session) {
    const sessionId = String(session.id)
    let record = this.records.get(sessionId)
    if (!record) {
      record = {
        session,
        sessionId,
        turn: null,
        prompt: null,
        beforePromise: null,
        beforeCheckpoint: null,
        afterPending: null,
        lastTree: null,
        lastError: null,
      }
      this.records.set(sessionId, record)
    }
    record.session = session
    return record
  }

  /** Start a baseline snapshot when a turn opens. */
  onTurnStart(session, turn) {
    if (!eligible(session)) return
    const record = this.record(session)
    record.turn = turn
    record.prompt = null
    record.afterPromise = null
    record.afterSnapshot = null
    record.afterCheckpoint = null
    record.turnEndPromise = null
    const cwd = this.cwdOf(session)
    if (!cwd) return
    const boundarySeq = Number.isSafeInteger(record.lastEndSeq) ? record.lastEndSeq : null
    record.recording = false
    record.beforePromise = this.recordingEnabled(cwd)
      .then((enabled) => {
        record.recording = enabled
        if (!enabled) return null
        return this.capture({
          session,
          cwd,
          phase: 'before',
          turn,
          seq: boundarySeq,
          label: null,
          prompt: null,
          previousTree: record.lastTree,
        })
      })
      .then((checkpoint) => {
        record.beforeCheckpoint = checkpoint
        record.lastTree = checkpoint?.snapshot?.tree ?? record.lastTree
        record.lastError = null
        return checkpoint
      })
      .catch((error) => {
        record.beforePromise = null
        record.lastError = messageOf(error)
        this.noteCaptureError(record.sessionId, record.lastError)
        this.logger?.warn?.(`timeback: baseline snapshot failed for ${shortSession(session.id)} turn ${turn}: ${record.lastError}`)
        return null
      })
  }

  /** Remember the direct human prompt of the current turn for tree labels. */
  onUserMessage(session, event) {
    if (!eligible(session)) return
    if (event?.data?.source?.kind !== 'user') return
    const record = this.records.get(String(session.id))
    if (!record) return
    record.prompt = promptText(event.data)
  }

  /** Snapshot the settled work tree before the turn closes. */
  async onTurnStopping(session, turn) {
    if (!eligible(session)) return
    const record = this.records.get(String(session.id))
    if (!record || record.turn !== turn) return
    await this.captureAfter(record)
  }

  /** Finish the turn checkpoint once its event sequence is known. */
  onTurnEnd(session, turn, seq) {
    if (!eligible(session)) return
    const record = this.record(session)
    record.lastEndSeq = seq
    if (!record.beforePromise && record.turn === null) record.turn = turn
    const pending = (async () => {
      const after = await this.captureAfter(record)
      if (!after) return
      const checkpoint = await this.registry.addCheckpoint(String(session.id), {
        id: after.checkpointId,
        turn,
        phase: 'after',
        seq,
        label: null,
        prompt: record.prompt,
        snapshot: after.snapshot,
        files: after.files,
        boardVersion: after.boardVersion ?? null,
        lastEndSeq: seq,
      })
      record.lastTree = checkpoint?.snapshot?.tree ?? record.lastTree
      record.afterCheckpoint = checkpoint
    })().catch((error) => {
      record.lastError = messageOf(error)
      this.noteCaptureError(record.sessionId, record.lastError)
      this.logger?.warn?.(`timeback: turn checkpoint failed for ${shortSession(session.id)} turn ${turn}: ${record.lastError}`)
    })
    record.turnEndPromise = pending
  }

  /** Capture the after-turn tree once per turn. */
  async captureAfter(record) {
    if (record.beforePromise) {
      try {
        await record.beforePromise
      } catch {
        // The baseline failure is logged where it happens.
      }
    }
    if (!record.recording) return null
    if (record.afterSnapshot) return record.afterSnapshot
    if (record.afterPromise) return record.afterPromise
    record.afterPromise = (async () => {
      const session = record.session
      const cwd = this.cwdOf(session)
      if (!cwd) return null
      const checkpointId = `cp-${randomUUID()}`
      await this.registry.ensureSession({ sessionId: record.sessionId, cwd })
      const selection = await this.selectionFor(cwd)
      if (selection.excludedAll) return null
      const snapshot = await this.store.capture({
        cwd,
        sessionId: record.sessionId,
        checkpointId,
        previousTree: record.beforeCheckpoint?.snapshot?.tree ?? record.lastTree,
        excludePaths: selection.excludePaths,
        signal: this.lifetime?.signal,
      })
      const result = {
        checkpointId,
        snapshot: { tree: snapshot.tree, cwd: snapshot.cwd, repoId: snapshot.repoId, excludePaths: selection.excludePaths },
        files: snapshot.files,
        boardVersion: await this.notesVersionFor(cwd),
      }
      record.afterSnapshot = result
      return result
    })().catch((error) => {
      record.afterPromise = null
      throw error
    })
    return record.afterPromise
  }

  /**
   * Capture one snapshot and persist its checkpoint.
   * @returns {Promise<object>} the stored checkpoint.
   */
  async capture(input) {
    const sessionId = String(input.session.id)
    await this.registry.ensureSession({ sessionId, cwd: input.cwd })
    const checkpointId = `cp-${randomUUID()}`
    const selection = Array.isArray(input.excludePaths)
      ? { ...(await this.selectionFor(input.cwd)), excludePaths: input.excludePaths, excludedAll: false }
      : await this.selectionFor(input.cwd)
    if (selection.excludedAll) {
      throw new TimebackError('当前工作区没有选中任何要记录的路径', 'timeback/selection-empty')
    }
    const snapshot = await this.store.capture({
      cwd: input.cwd,
      sessionId,
      checkpointId,
      previousTree: input.previousTree,
      excludePaths: selection.excludePaths,
      signal: this.lifetime?.signal,
    })
    const checkpoint = await this.registry.addCheckpoint(sessionId, {
      id: checkpointId,
      turn: input.turn,
      phase: input.phase,
      seq: input.seq,
      label: input.label,
      prompt: input.prompt,
      snapshot: { tree: snapshot.tree, cwd: snapshot.cwd, repoId: snapshot.repoId, excludePaths: selection.excludePaths },
      files: snapshot.files,
      boardVersion: await this.notesVersionFor(input.cwd),
    })
    return checkpoint
  }

  /** Await the baseline snapshot before a tool can mutate the work tree. */
  async gateTool(exec) {
    const session = exec?.agent?.session
    if (!session) return
    const record = this.records.get(String(session.id))
    if (!record?.beforePromise) return
    try {
      await record.beforePromise
    } catch {
      // Already logged; a missing baseline must not block the tool.
    }
  }

  /** Drop in-memory capture state for a disposed Session. */
  onSessionDisposed(session) {
    this.records.delete(String(session.id))
  }

  /** Wrap a snapshot failure as a user-facing Timeback failure. */
  toUserError(error) {
    if (error instanceof TimebackError) return error
    if (error?.code === 'snapshot/workspace-too-large') {
      return new TimebackError(error.message, 'timeback/workspace-too-large', error.details ?? {})
    }
    if (error?.name === 'SnapshotError') return new TimebackError(error.message, error.code, error.details ?? {})
    return error
  }

  /** One manual checkpoint at the current conversation position. */
  async createCheckpoint(input) {
    await this.start()
    const sessionId = String(input.sessionId)
    const session = this.liveSession(sessionId)
    if (!session) throw new TimebackError(`会话 ${shortSession(sessionId)} 当前未打开，无法创建检查点`, 'timeback/session-closed')
    const cwd = this.cwdOf(session)
    if (!cwd) throw new TimebackError('该会话没有工作目录，无法创建文件快照', 'timeback/no-cwd')
    if (this.captureMode === 'workspace' && !(await this.recordingEnabled(cwd))) {
      throw new TimebackError(
        '该工作区尚未开启记录。请在「时间回溯」面板勾选「记录此工作区并保存文件快照」后再创建检查点。',
        'timeback/workspace-not-recording',
      )
    }
    const lastSeq = session.seq > 0 ? session.seq - 1 : null
    let checkpoint
    try {
      checkpoint = await this.capture({
        session,
        cwd,
        phase: 'manual',
        turn: this.records.get(sessionId)?.turn ?? null,
        seq: lastSeq,
        label: input.label ?? null,
        prompt: null,
        previousTree: this.records.get(sessionId)?.lastTree ?? null,
      })
    } catch (error) {
      const wrapped = this.toUserError(error)
      this.noteCaptureError(sessionId, wrapped.message)
      throw wrapped
    }
    return { checkpoint: presentCheckpoint(checkpoint, true) }
  }

  /** Sessions and checkpoints in the current Session's branch family. */
  async tree(input) {
    await this.start()
    let currentSessionId = String(input.sessionId)
    const liveAtStart = this.liveSession(currentSessionId)
    if (liveAtStart?.header?.origin === 'subagent' && liveAtStart.header.parentSession) {
      // A subagent inspecting its own tree means the conversation it was
      // delegated from; do not register agent-scoped child sessions.
      currentSessionId = String(liveAtStart.header.parentSession)
    }
    const summaries = await this.summaryMap()
    const archivedIds = this.archivedSessionIds()
    if (archivedIds.size > 0) await this.repairPrunedLineage(archivedIds)
    const live = this.liveSession(currentSessionId)
    if (!this.registry.session(currentSessionId)) {
      const summary = summaries.get(currentSessionId)
      if (!summary && !live) throw new TimebackError(`未知会话：${shortSession(currentSessionId)}`, 'timeback/session-unknown')
      await this.registry.ensureSession({
        sessionId: currentSessionId,
        cwd: summary?.cwd ?? live?.header?.cwd ?? null,
        title: this.titleOf(live, summary),
      })
    }
    const current = this.registry.session(currentSessionId)
    if (current && archivedIds.has(String(current.id))) {
      throw new TimebackError('该会话已归档，无法在时间回溯中显示；请切换到未归档的会话', 'timeback/session-archived')
    }
    let root = current
    const visited = new Set()
    while (root?.parentSessionId && !visited.has(root.parentSessionId)) {
      visited.add(root.id)
      if (archivedIds.has(String(root.parentSessionId))) break
      const parent = this.registry.session(root.parentSessionId)
      if (!parent) break
      root = parent
    }
    const visibleSessions = this.registry.sessions().filter((session) => !archivedIds.has(String(session.id)))
    const visibleIds = new Set(visibleSessions.map((session) => String(session.id)))
    const children = new Map()
    for (const session of visibleSessions) {
      const key = session.parentSessionId ?? null
      if (!children.has(key)) children.set(key, [])
      children.get(key).push(session)
    }
    for (const list of children.values()) list.sort((left, right) => (left.forkAtSeq ?? 0) - (right.forkAtSeq ?? 0) || left.createdAt - right.createdAt)
    const ordered = []
    const walk = (session, depth) => {
      ordered.push({ session, depth })
      for (const child of children.get(session.id) ?? []) walk(child, depth + 1)
    }
    walk(root, 0)
    const sessions = ordered.map(({ session, depth }) => {
      const liveSession = this.liveSession(session.id)
      const summary = summaries.get(session.id)
      const captureRecord = this.records.get(session.id)
      const recordingHere = this.captureMode === 'all' || (this.captureMode === 'workspace' && this.registry.workspaceRootFor(session.cwd ?? '') !== null)
      return {
        sessionId: session.id,
        title: this.titleOf(liveSession, summary) ?? session.title ?? null,
        cwd: session.cwd ?? summary?.cwd ?? null,
        parentSessionId: session.parentSessionId && visibleIds.has(String(session.parentSessionId)) ? session.parentSessionId : null,
        forkAtSeq: session.parentSessionId && visibleIds.has(String(session.parentSessionId)) ? session.forkAtSeq ?? null : null,
        depth,
        isCurrent: session.id === currentSessionId,
        createdAt: session.createdAt,
        running: summary?.running === true,
        checkpointCount: session.checkpoints.length,
        note: session.note ?? null,
        recording: recordingHere,
        status: { error: recordingHere ? captureRecord?.lastError ?? session.captureError ?? null : null },
        checkpoints: session.checkpoints.map((checkpoint) => presentCheckpoint(checkpoint, input.includeFiles === true)),
      }
    })
    const currentCwd = live ? this.cwdOf(live) : current.cwd
    const workspace = await this.workspaceStatus(currentCwd)
    const constraints = await this.constraintsFor(currentCwd)
    const sessionConstraints = await this.sessionConstraintsFor(currentSessionId)
    return {
      ok: true,
      git: this.gitAvailable,
      version: this.config.version ?? '0.0.0',
      dataDir: this.config.dataDir,
      currentSessionId,
      rootSessionId: root.id,
      boardVersion: await this.notesVersionFor(currentCwd),
      workspace,
      constraints,
      sessionConstraints,
      sessions,
      limits: {
        restoreDeletesExtra: this.config.restoreDeletesExtra,
        exclude: this.store?.exclude ?? this.config.exclude ?? [],
        maxFiles: this.config.maxFiles ?? null,
      },
    }
  }

  /**
   * Other visible recorded branches in the same work tree. Their later files
   * must survive a rewind of this Session, so file restore becomes path-scoped.
   * @returns {object[]} other Session records with snapshots.
   */
  otherBranchesFor(cwd, sessionId, excludeSessionId = null, ignoreSessionIds = []) {
    if (!cwd) return []
    const archived = this.archivedSessionIds()
    const excluded = new Set([
      String(sessionId),
      excludeSessionId ? String(excludeSessionId) : '',
      ...(Array.isArray(ignoreSessionIds) ? ignoreSessionIds.map((entry) => String(entry)) : []),
    ].filter(Boolean))
    return this.registry.sessions().filter((session) => {
      const id = String(session.id)
      if (excluded.has(id) || archived.has(id) || !session.cwd) return false
      if (!(Array.isArray(session.checkpoints) && session.checkpoints.some((entry) => entry?.snapshot?.tree))) return false
      return (
        String(session.cwd) === String(cwd) ||
        workspaceContains(String(cwd), String(session.cwd)) ||
        workspaceContains(String(session.cwd), String(cwd))
      )
    })
  }

  /**
   * Attribute this Session's later file changes: diff each completed turn's
   * before/after snapshot, which excludes files merely changed by other
   * branches before/after those snapshots. Returns the union of changed paths
   * and the Session's latest own snapshot tree.
   * @param sessionId - branch being rewound.
   * @param checkpoint - cut checkpoint.
   * @returns {Promise<{paths: string[], latestTree: string|null, truncated: boolean}>}
   */
  async sessionFileAttribution(sessionId, checkpoint) {
    const list = this.registry.checkpoints(sessionId)
    const targetIndex = list.findIndex((entry) => entry.id === checkpoint.id)
    const groups = new Map()
    for (const entry of list) {
      if (!Number.isInteger(entry.turn)) continue
      if (entry.phase !== 'before' && entry.phase !== 'after') continue
      let group = groups.get(entry.turn)
      if (!group) {
        group = {}
        groups.set(entry.turn, group)
      }
      group[entry.phase] = entry
    }
    const paths = new Set()
    let truncated = false
    for (const group of groups.values()) {
      const before = group.before
      const after = group.after
      if (!before?.snapshot?.tree || !after?.snapshot?.tree) continue
      const afterIndex = list.indexOf(after)
      const include = targetIndex >= 0 ? afterIndex > targetIndex : after.createdAt > checkpoint.createdAt
      if (!include) continue
      const cwd = after.snapshot.cwd ?? before.snapshot.cwd
      if (!cwd) continue
      try {
        const changed = await this.store.changedPaths({
          cwd,
          fromTree: before.snapshot.tree,
          toTree: after.snapshot.tree,
          signal: this.lifetime?.signal,
        })
        for (const entry of changed.paths) paths.add(entry)
        if (changed.truncated) truncated = true
      } catch (error) {
        this.logger?.warn?.(`timeback: could not attribute file changes: ${error?.message ?? error}`)
        truncated = true
      }
    }
    let latestTree = null
    for (let index = list.length - 1; index >= 0; index -= 1) {
      const entry = list[index]
      if (entry.phase === 'safety') continue
      if (entry.snapshot?.tree) {
        latestTree = entry.snapshot.tree
        break
      }
    }
    const allPaths = [...paths]
    return { paths: allPaths.slice(0, 2000), latestTree, truncated: truncated || allPaths.length > 2000 }
  }

  /**
   * Copy the checkpoints before a prune cut into its replacement branch. Used
   * both by a fresh prune (right after the fork) and when a truncated branch
   * created by an earlier branch-only rewind is reused.
   * @param sourceSessionId - session whose history is kept.
   * @param childSessionId - replacement branch.
   * @param checkpoint - cut checkpoint.
   * @param beforeId - child inherited checkpoint to insert after.
   * @returns {Promise<number>} number of copied checkpoints.
   */
  async copyKeptHistory(sourceSessionId, childSessionId, checkpoint, beforeId = null) {
    const kept = (entry) => {
      if (entry.id === checkpoint.id || entry.phase === 'inherited') return false
      if (Number.isInteger(entry.seq) && Number.isInteger(checkpoint.seq) && entry.seq < checkpoint.seq) return true
      if (Number.isInteger(entry.turn) && Number.isInteger(checkpoint.turn) && entry.turn < checkpoint.turn) return true
      // The first turn's before-checkpoint has a null seq (no boundary yet).
      if (entry.turn === checkpoint.turn && entry.phase === 'before') return true
      return false
    }
    const existing = new Set(
      this.registry.checkpoints(childSessionId).map((entry) => `${entry.turn ?? ''}:${entry.phase ?? ''}:${entry.seq ?? ''}`),
    )
    const history = this.registry
      .checkpoints(sourceSessionId)
      .filter(kept)
      .filter((entry) => !existing.has(`${entry.turn ?? ''}:${entry.phase ?? ''}:${entry.seq ?? ''}`))
    if (history.length === 0) return 0
    const child = this.registry.checkpoints(childSessionId)
    const inherited = beforeId ?? child.find((entry) => entry.phase === 'inherited' && entry.seq === checkpoint.seq)?.id ?? null
    await this.registry.insertCheckpoints(
      childSessionId,
      history.map((entry) => ({ ...entry, id: undefined, lastEndSeq: entry.seq })),
      inherited,
    )
    return history.length
  }

  /**
   * Fork the conversation at one checkpoint and/or restore its file snapshot.
   * @param input - source session, checkpoint id, and requested mode.
   * @returns branch session identity and restore facts.
   */
  async rewind(input) {
    await this.start()
    const mode = input.mode === 'files-only' || input.mode === 'branch-only' ? input.mode : 'branch-and-files'
    const found = this.registry.findCheckpoint(input.checkpointId)
    if (!found) throw new TimebackError('找不到该检查点', 'timeback/checkpoint-unknown')
    const sessionId = String(input.sessionId ?? found.sessionId)
    if (found.sessionId !== sessionId) throw new TimebackError('该检查点不属于当前会话', 'timeback/checkpoint-mismatch')
    const checkpoint = found.checkpoint
    const session = this.registry.session(sessionId)
    if (!session) throw new TimebackError('该会话未被 timeback 记录', 'timeback/session-unknown')
    if (await this.isRunning(sessionId)) {
      throw new TimebackError('会话正在运行，请等待本轮结束或先停止后再回退', 'timeback/session-running')
    }
    const wantsFiles = mode !== 'branch-only'
    const wantsBranch = mode !== 'files-only'
    if (wantsFiles && !checkpoint.snapshot?.tree) {
      throw new TimebackError('该检查点没有可恢复的文件快照，只能分支会话', 'timeback/no-file-snapshot')
    }
    if (wantsBranch && !Number.isSafeInteger(checkpoint.seq)) {
      throw new TimebackError('该检查点没有可用的会话位置，只能恢复文件', 'timeback/no-branch-position')
    }
    let childSessionId = null
    if (wantsBranch) {
      let value
      try {
        value = await this.sessionController.fork({ sessionId, atSeq: checkpoint.seq })
      } catch (error) {
        throw new TimebackError(
          `创建分支会话失败：${error?.message ? String(error.message) : String(error)}`,
          error?.code ?? 'timeback/fork-failed',
          error?.details ?? {},
        )
      }
      childSessionId = String(value.sessionId)
      const cwd = checkpoint.snapshot?.cwd ?? session.cwd ?? null
      await this.registry.ensureSession({
        sessionId: childSessionId,
        cwd,
        parentSessionId: sessionId,
        forkAtSeq: checkpoint.seq,
        forkCheckpointId: checkpoint.id,
      })
      const customName = typeof input.name === 'string' && input.name.trim() !== '' ? input.name.trim().slice(0, 120) : ''
      if (customName) {
        await this.registry.updateSession(childSessionId, { title: customName })
        const childLive = this.liveSession(childSessionId)
        if (childLive && this.sessionTitle?.rename) {
          // sessionTitle.rename may be synchronous in some DSH integrations;
          // never assume it returns a Promise.
          try {
            await Promise.resolve(this.sessionTitle.rename(childLive, customName))
          } catch {
            // Renaming is cosmetic; the branch already exists.
          }
        }
      } else {
        this.nameBranch(childSessionId, sessionId, checkpoint)
      }
      const inherited = await this.registry.addCheckpoint(childSessionId, {
        turn: checkpoint.turn,
        phase: 'inherited',
        seq: checkpoint.seq,
        label: null,
        prompt: checkpoint.prompt,
        snapshot: checkpoint.snapshot,
        files: null,
        boardVersion: checkpoint.boardVersion ?? null,
      })
      // A prune archives the source session; copy the kept part of its history
      // into the replacement branch so "delete after" does not erase earlier
      // turns from the timeback tree.
      if (input.copyHistory === true) {
        await this.copyKeptHistory(sessionId, childSessionId, checkpoint, inherited?.id)
      }
    }
    let safety = null
    let restore = null
    if (wantsFiles) {
      const cwd = checkpoint.snapshot.cwd
      const workingSession = this.liveSession(sessionId)
      if (!workingSession) throw new TimebackError('源会话未打开，无法获取当前工作区状态；请先打开该会话再回退文件', 'timeback/source-closed')
      const record = this.records.get(sessionId)
      const checkpointSelection = Array.isArray(checkpoint.snapshot?.excludePaths) ? checkpoint.snapshot.excludePaths : []
      try {
        safety = await this.capture({
          session: workingSession,
          cwd,
          phase: 'safety',
          turn: record?.turn ?? null,
          seq: Number.isSafeInteger(checkpoint.seq) ? checkpoint.seq : null,
          label: null,
          prompt: null,
          previousTree: record?.lastTree ?? null,
          excludePaths: checkpointSelection,
        })
      } catch (error) {
        const wrapped = this.toUserError(error)
        this.noteCaptureError(sessionId, wrapped.message)
        throw wrapped
      }
      const ignoreBranchIds = Array.isArray(input.ignoreBranchIds) ? input.ignoreBranchIds : []
      const otherBranches = this.otherBranchesFor(cwd, sessionId, childSessionId, ignoreBranchIds)
      const otherBranchIds = otherBranches.map((entry) => String(entry.id))
      const scopedNoop = (reason) => ({
        noop: true,
        scoped: true,
        restored: 0,
        deleted: 0,
        skipped: 0,
        gitlinks: 0,
        failed: [],
        restoredPaths: [],
        deletedPaths: [],
        protectedPaths: [],
        selectedPaths: [],
        reason,
        otherBranchIds,
      })
      const undoingSafety =
        checkpoint.phase === 'safety' &&
        checkpoint.undo &&
        Array.isArray(checkpoint.undo.paths) &&
        typeof checkpoint.undo.targetTree === 'string'
      if (otherBranches.length === 0) {
        restore = await this.store.restore({
          cwd,
          targetTree: checkpoint.snapshot.tree,
          currentTree: safety?.snapshot?.tree,
          excludePaths: checkpointSelection,
          deleteExtra: this.config.restoreDeletesExtra,
          signal: this.lifetime?.signal,
        })
      } else if (undoingSafety) {
        // Undo of a guarded rewind: restore exactly the paths that rewind
        // touched, unless another branch has written one of them since.
        restore = await this.store.restoreScoped({
          cwd,
          targetTree: checkpoint.snapshot.tree,
          currentTree: safety?.snapshot?.tree,
          sessionTree: checkpoint.undo.targetTree,
          paths: checkpoint.undo.paths,
          excludePaths: checkpointSelection,
          deleteExtra: this.config.restoreDeletesExtra,
          signal: this.lifetime?.signal,
        })
        restore.otherBranchIds = otherBranchIds
        restore.undoOfSafety = true
      } else if (checkpoint.phase === 'safety') {
        // Legacy safety checkpoints predate undo metadata; guard other branches
        // by doing nothing rather than restoring the whole workspace.
        restore = scopedNoop('safety-undo-unattributed')
      } else {
        // Other branches share the work tree. A full workspace restore would
        // overwrite or delete their later work, so restore only paths that this
        // Session's own turns changed after the cut. Paths another branch wrote
        // after this Session's latest snapshot are protected in the store.
        const attribution = await this.sessionFileAttribution(sessionId, checkpoint)
        if (attribution.truncated) {
          restore = scopedNoop('attribution-truncated')
        } else if (attribution.paths.length > 0 && attribution.latestTree) {
          restore = await this.store.restoreScoped({
            cwd,
            targetTree: checkpoint.snapshot.tree,
            currentTree: safety?.snapshot?.tree,
            sessionTree: attribution.latestTree,
            paths: attribution.paths,
            excludePaths: checkpointSelection,
            deleteExtra: this.config.restoreDeletesExtra,
            signal: this.lifetime?.signal,
          })
          restore.otherBranchIds = otherBranchIds
        } else {
          restore = scopedNoop('no-session-file-changes')
        }
      }
      if (restore.failed.length > 0) {
        this.logger?.warn?.(`timeback: restore left ${restore.failed.length} path(s) failed in ${cwd}`)
      }
      if (safety && restore && safety.id) {
        const affectedPaths = [...(restore.restoredPaths ?? []), ...(restore.deletedPaths ?? [])]
        const affectedCount = (restore.restored ?? 0) + (restore.deleted ?? 0)
        try {
          await this.registry.updateCheckpointUndo(sessionId, safety.id, {
            paths: affectedPaths,
            targetTree: checkpoint.snapshot?.tree ?? null,
            complete: affectedPaths.length === affectedCount,
          })
          safety.undo = { paths: affectedPaths, targetTree: checkpoint.snapshot?.tree ?? null, complete: affectedPaths.length === affectedCount }
        } catch (error) {
          this.logger?.warn?.(`timeback: could not record safety undo metadata: ${error?.message ?? error}`)
        }
      }
    }
    // The notes board travels with the rewind: a checkpoint stores the board
    // version it saw, so rewinding restores that Markdown state too.
    let board = null
    const boardCwd = checkpoint.snapshot?.cwd ?? session.cwd ?? null
    const boardNotes = await this.notesFor(boardCwd)
    if (boardNotes && Number.isSafeInteger(checkpoint.boardVersion)) {
      try {
        board = await boardNotes.restore(checkpoint.boardVersion)
      } catch (error) {
        this.logger?.warn?.(`timeback: board restore failed: ${error?.message ?? error}`)
        board = { restoredFrom: checkpoint.boardVersion, error: error?.message ? String(error.message) : String(error) }
      }
    }
    if (this.notes) {
      const referenced = new Set()
      for (const item of this.registry.sessions()) {
        for (const candidate of item.checkpoints ?? []) {
          if (Number.isSafeInteger(candidate.boardVersion)) referenced.add(candidate.boardVersion)
        }
      }
      const stores = [this.notes, ...this.scopedNotes.values()]
      for (const store of stores) store.pruneHistory(referenced).catch(() => {})
    }
    return {
      ok: true,
      mode,
      childSessionId,
      sourceSessionId: sessionId,
      checkpointId: checkpoint.id,
      checkpointTurn: checkpoint.turn,
      safetyCheckpointId: safety?.id ?? null,
      restore,
      board,
      warning: wantsFiles && restore?.skipped > 0 ? `${restore.skipped} 个新增文件被保留（restoreDeletesExtra=false）` : null,
    }
  }

  /** Give the forked Session a recognizable title when the title service exists. */
  nameBranch(childSessionId, parentSessionId, checkpoint) {
    try {
      const child = this.liveSession(childSessionId)
      const parent = this.liveSession(parentSessionId)
      if (!child || !this.sessionTitle?.rename) return
      const parentTitle =
        titleText(this.sessionTitle.get?.(parent)) || titleText(this.registry.session(parentSessionId)?.title) || '会话'
      const suffix = checkpoint.turn === null || checkpoint.turn === undefined ? '' : ` · T${checkpoint.turn}`
      const title = `${parentTitle} · 分支${suffix}`.slice(0, 120)
      Promise.resolve(this.sessionTitle.rename(child, title)).catch(() => {})
    } catch {
      // Naming is a convenience; the branch already exists.
    }
  }

  /**
   * Resolve the concrete workspace directory for an action.
   * @param input - `{ sessionId?, cwd? }`; the session's directory wins.
   * @returns {Promise<string>} canonical absolute directory.
   */
  async resolveWorkspace(input) {
    let target = null
    // An explicit directory wins over the session default, so callers can
    // manage another workspace from the same Session.
    if (typeof input.cwd === 'string' && input.cwd !== '') {
      target = input.cwd
    } else if (input.sessionId) {
      const sessionId = String(input.sessionId)
      const live = this.liveSession(sessionId)
      target = live ? this.cwdOf(live) : this.registry.session(sessionId)?.cwd ?? null
      if (!target) {
        const summary = (await this.summaryMap()).get(sessionId)
        target = summary?.cwd ?? null
      }
    }
    if (!target) throw new TimebackError('无法确定该会话的工作区目录；请先打开会话', 'timeback/workspace-unknown')
    let resolved
    try {
      resolved = await fs.realpath(target)
      const stat = await fs.stat(resolved)
      if (!stat.isDirectory()) throw new Error('not a directory')
    } catch {
      throw new TimebackError(`工作区目录不存在或不可访问：${target}`, 'timeback/workspace-missing')
    }
    return resolved
  }

  /**
   * List the recording mode, enabled workspaces, and one workspace's state.
   * @param input - `{ sessionId?, cwd? }`.
   * @returns {Promise<object>}
   */
  async listWorkspaces(input) {
    await this.start()
    let current = null
    try {
      current = await this.workspaceStatus(await this.resolveWorkspace(input ?? {}))
    } catch {
      current = null
    }
    return {
      mode: this.captureMode,
      workspaces: this.registry.workspaces(),
      workspace: current,
    }
  }

  /**
   * Enable or disable automatic snapshots for one workspace.
   * @param input - `{ sessionId?, cwd?, enabled }`; the session's directory wins.
   * @returns {Promise<object>} the new workspace state.
   */
  async setWorkspace(input) {
    await this.start()
    const requested = typeof input.enabled === 'boolean' ? input.enabled : true
    const resolved = await this.resolveWorkspace(input)
    if (this.captureMode !== 'workspace') {
      throw new TimebackError(
        this.captureMode === 'off'
          ? '插件配置 capture=off 已关闭自动记录；请修改插件配置后再开启'
          : '插件配置 capture=all 已对所有工作区开启记录，无需单独勾选',
        'timeback/capture-mode-fixed',
      )
    }
    const result = await this.registry.setWorkspaceEnabled(resolved, requested)
    const workspace = await this.workspaceStatus(resolved)
    return { workspace, workspaces: workspace.enabledWorkspaces, ...result }
  }

  /* ---------------------------------------------------------------- */
  /* notes board                                                       */
  /* ---------------------------------------------------------------- */

  /** @returns {Promise<{version:number,updatedAt:number,entries:object[]}>} the Markdown board. */
  async board(input = {}) {
    await this.start()
    const notes = await this.notesForInput(input)
    if (!notes) throw new TimebackError('记录板存储不可用', 'timeback/notes-unavailable')
    await notes.open()
    return notes.board()
  }

  /**
   * Create or update one board note.
   * @param input - `{id?, title?, body?, sessionId?}`.
   * @param source - `user` for panel edits, `agent` for tool calls.
   */
  async saveBoardNote(input, source = 'user') {
    await this.start()
    const notes = await this.notesForInput(input)
    if (!notes) throw new TimebackError('记录板存储不可用', 'timeback/notes-unavailable')
    await notes.open()
    const id = typeof input.id === 'string' && input.id !== '' ? input.id : ''
    const title = typeof input.title === 'string' ? input.title : ''
    const body = typeof input.body === 'string' ? input.body : ''
    if (id) {
      try {
        return { ok: true, ...(await notes.update(id, { title, body, ...(input.kind ? { kind: input.kind } : {}) })) }
      } catch (error) {
        if (error?.code === 'notes/not-found') throw new TimebackError('记录不存在或已删除', 'timeback/note-unknown')
        throw error
      }
    }
    if (body.trim() === '' && title.trim() === '') throw new TimebackError('记录内容不能为空', 'timeback/note-empty')
    return {
      ok: true,
      ...(await notes.create({
        title,
        body,
        kind: input.kind === 'doc' ? 'doc' : 'sticky',
        source: source === 'agent' ? 'agent' : 'user',
        sessionId: typeof input.sessionId === 'string' && input.sessionId !== '' ? input.sessionId : null,
        workspace: typeof input.cwd === 'string' && input.cwd !== '' ? input.cwd : null,
      })),
    }
  }

  /** Persist the sticky-note canvas (layout, background strokes, per-note strokes). */
  async saveBoardCanvas(canvas, input = {}) {
    await this.start()
    const notes = await this.notesForInput(input)
    if (!notes) throw new TimebackError('记录板存储不可用', 'timeback/notes-unavailable')
    await notes.open()
    return { ok: true, ...(await notes.updateCanvas(canvas ?? {})) }
  }

  /** Delete one board note. */
  async deleteBoardNote(id, input = {}) {
    await this.start()
    const notes = await this.notesForInput(input)
    if (!notes) throw new TimebackError('记录板存储不可用', 'timeback/notes-unavailable')
    await notes.open()
    if (typeof id !== 'string' || id === '') throw new TimebackError('缺少记录 id', 'timeback/note-id-required')
    try {
      return { ok: true, ...(await notes.remove(id)) }
    } catch (error) {
      if (error?.code === 'notes/not-found') throw new TimebackError('记录不存在或已删除', 'timeback/note-unknown')
      throw error
    }
  }

  /**
   * Save the free-text note attached to one checkpoint card (or to the session
   * start card when `checkpointId` is omitted).
   */
  async saveCardNote(input) {
    await this.start()
    const sessionId = String(input.sessionId ?? '')
    if (!sessionId) throw new TimebackError('缺少会话 id', 'timeback/session-required')
    if (!this.registry.session(sessionId)) {
      const live = this.liveSession(sessionId)
      const summary = (await this.summaryMap()).get(sessionId)
      if (!live && !summary) throw new TimebackError('未知会话', 'timeback/session-unknown')
      await this.registry.ensureSession({
        sessionId,
        cwd: this.cwdOf(live) ?? summary?.cwd ?? null,
        title: this.titleOf(live, summary),
      })
    }
    const checkpointId = typeof input.checkpointId === 'string' && input.checkpointId !== '' ? input.checkpointId : ''
    if (checkpointId) {
      const found = this.registry.findCheckpoint(checkpointId)
      if (!found) throw new TimebackError('找不到该检查点', 'timeback/checkpoint-unknown')
      if (found.sessionId !== sessionId) throw new TimebackError('该检查点不属于当前会话', 'timeback/checkpoint-mismatch')
      const checkpoint = await this.registry.updateCheckpointNote(sessionId, checkpointId, input.note)
      return { ok: true, checkpoint: presentCheckpoint(checkpoint, false) }
    }
    const session = await this.registry.updateSessionNote(sessionId, input.note)
    return { ok: true, sessionId, sessionNote: session.note ?? null }
  }

  /* ---------------------------------------------------------------- */
  /* pruning / archiving                                               */
  /* ---------------------------------------------------------------- */

  /** @returns {Set<string>} Session ids archived in the workspace registry. */
  archivedSessionIds() {
    try {
      const ids = this.workspaceRegistry?.archivedSessionIds ?? []
      return new Set(ids.map((id) => String(id)))
    } catch {
      return new Set()
    }
  }

  /** Persist lineage repairs for trees left damaged by older prune versions. */
  async repairPrunedLineage(archivedIds) {
    try {
      const repairs = computePrunedLineageRepairs(this.registry.sessions(), archivedIds)
      for (const repair of repairs) {
        const { sessionId, ...patch } = repair
        await this.registry.updateSession(sessionId, patch)
      }
      if (repairs.length > 0) this.logger?.warn?.(`timeback: repaired ${repairs.length} pruned branch lineage record(s)`)
      return repairs.length
    } catch (error) {
      this.logger?.warn?.(`timeback: pruned lineage repair failed: ${error?.message ?? error}`)
      return 0
    }
  }

  /**
   * Sessions a prune should archive: the source plus every branch forked after
   * the cut, and all descendants of those discarded branches.
   * @param sessionId - source Session.
   * @param cutSeq - inclusive conversation position kept.
   * @returns {string[]} sessions to archive, source first.
   */
  pruneTargets(sessionId, cutSeq) {
    const children = new Map()
    for (const session of this.registry.sessions()) {
      const parent = session.parentSessionId ? String(session.parentSessionId) : null
      if (parent === null) continue
      if (!children.has(parent)) children.set(parent, [])
      children.get(parent).push(session)
    }
    const targets = [sessionId]
    const queue = [sessionId]
    let first = true
    while (queue.length > 0) {
      const current = queue.shift()
      for (const child of children.get(current) ?? []) {
        // Direct children forked after the cut belong to the discarded segment;
        // anything below an archived branch is discarded with it.
        if (first && !(Number.isInteger(child.forkAtSeq) && child.forkAtSeq > cutSeq)) continue
        targets.push(String(child.id))
        queue.push(String(child.id))
      }
      first = false
    }
    return [...new Set(targets)]
  }

  /**
   * Delete the conversation after one checkpoint: fork a truncated branch at
   * the checkpoint, restore files (unless branch-only), then archive the
   * discarded sessions. DSH logs are append-only, so deletion is archival; an
   * archived Session remains recoverable from the DSH archive list.
   * @param input - `{ sessionId, checkpointId, mode?, childSessionId? }`.
   * @returns branch identity, restore facts, and archived sessions.
   */
  async prune(input) {
    await this.start()
    const found = this.registry.findCheckpoint(input.checkpointId)
    if (!found) throw new TimebackError('找不到该检查点', 'timeback/checkpoint-unknown')
    const sessionId = String(input.sessionId ?? found.sessionId)
    if (found.sessionId !== sessionId) throw new TimebackError('该检查点不属于当前会话', 'timeback/checkpoint-mismatch')
    const checkpoint = found.checkpoint
    if (!Number.isSafeInteger(checkpoint.seq)) {
      throw new TimebackError('该检查点没有可用的会话位置，无法删除其后内容', 'timeback/no-branch-position')
    }
    if (await this.isRunning(sessionId)) {
      throw new TimebackError('会话正在运行，请等待本轮结束或先停止后再删除', 'timeback/session-running')
    }
    const mode = input.mode === 'branch-only' ? 'branch-only' : 'branch-and-files'
    const targets = this.pruneTargets(sessionId, checkpoint.seq)
    const hasLater = this.registry
      .checkpoints(sessionId)
      .some((candidate) => Number.isInteger(candidate.seq) && candidate.seq > checkpoint.seq)
    if (!hasLater && targets.length === 1) {
      throw new TimebackError(
        '该节点之后没有可删除的内容（对话与分支都已经到此为止）',
        'timeback/nothing-to-prune',
      )
    }
    let childSessionId = typeof input.childSessionId === 'string' && input.childSessionId !== '' ? input.childSessionId : null
    const registeredChild = childSessionId ? this.registry.session(childSessionId) : null
    const childUsable =
      registeredChild !== null &&
      registeredChild !== undefined &&
      ((String(registeredChild.parentSessionId) === sessionId && registeredChild.forkAtSeq === checkpoint.seq) ||
        (String(registeredChild.pruneSourceSessionId ?? '') === sessionId && registeredChild.pruneCutSeq === checkpoint.seq))
    let rewind = null
    if (!childUsable) {
      rewind = await this.rewind({
        sessionId,
        checkpointId: checkpoint.id,
        mode,
        copyHistory: true,
        ignoreBranchIds: targets,
      })
      childSessionId = rewind.childSessionId
    } else if (mode === 'branch-and-files') {
      // The truncated branch already exists (for example it was created by a
      // branch-only rewind). Reusing it must still restore files and the board;
      // otherwise delete-after silently archives the old conversation with the
      // later work tree intact.
      rewind = await this.rewind({
        sessionId,
        checkpointId: checkpoint.id,
        mode: 'files-only',
        ignoreBranchIds: [...targets, childSessionId],
      })
    }
    if (childUsable) {
      // A branch-only rewind created the replacement with only its inherited
      // checkpoint. Copy the kept history so the reused delete-after branch has
      // the same tree records as a fresh prune.
      await this.copyKeptHistory(sessionId, childSessionId, checkpoint)
    }
    // The truncated branch replaces the old session, so it should look like the
    // same conversation cut short rather than a differently named new branch.
    const sourceTitle =
      titleText(this.sessionTitle?.get?.(this.liveSession(sessionId))) ||
      titleText(this.registry.session(sessionId)?.title) ||
      titleText((await this.summaryMap()).get(sessionId)?.projections?.values?.title) ||
      null
    if (childSessionId && sourceTitle) {
      try {
        this.registry.updateSession(childSessionId, { title: sourceTitle }).catch(() => {})
        const childLive = this.liveSession(childSessionId)
        if (childLive && this.sessionTitle?.rename) await this.sessionTitle.rename(childLive, sourceTitle)
      } catch {
        // Naming is cosmetic; the truncated branch still exists.
      }
    }
    // The replacement branch must occupy the source's old place in the tree,
    // not remain a child of the soon-archived source. Otherwise every kept
    // sibling branch and ancestor above the source becomes invisible once the
    // source is filtered as archived, and the panel shows only the replacement.
    if (childSessionId) {
      try {
        const sourceSession = this.registry.session(sessionId)
        const targetSet = new Set(targets.map((id) => String(id)))
        await this.registry.updateSession(childSessionId, {
          parentSessionId: sourceSession?.parentSessionId ?? null,
          forkAtSeq: sourceSession?.forkAtSeq ?? null,
          forkCheckpointId: sourceSession?.forkCheckpointId ?? null,
          // Remember the original prune cut even though the lineage fields now
          // describe where the replacement sits in the tree, so retrying with
          // an existing child cannot fork a duplicate branch.
          pruneSourceSessionId: sessionId,
          pruneCutSeq: checkpoint.seq,
        })
        const keptChildren = this.registry
          .sessions()
          .filter((session) => String(session.parentSessionId ?? '') === sessionId && !targetSet.has(String(session.id)))
        for (const child of keptChildren) {
          await this.registry.updateSession(child.id, { parentSessionId: childSessionId })
        }
      } catch (error) {
        this.logger?.warn?.(`timeback: prune could not preserve branch structure: ${error?.message ?? error}`)
      }
    }
    // Git snapshots cannot contain ignored files. For an explicit delete-after
    // with file restore, move ignored files created after the cut into the
    // recoverable trash area; otherwise a fresh Session can still read and reuse
    // generated logs/data that belonged to the discarded turns.
    let ignoredCleanup = null
    if (mode === 'branch-and-files' && checkpoint.snapshot?.tree) {
      const survivingBranches = this.otherBranchesFor(checkpoint.snapshot.cwd, sessionId, childSessionId, targets)
      if (survivingBranches.length > 0) {
        // Ignored files have no per-Session attribution. Moving them here would
        // also move outputs belonging to surviving branches, so leave them
        // alone and report why.
        ignoredCleanup = {
          moved: 0,
          failed: [],
          trashDir: null,
          skippedReason: 'other-branches',
          branches: survivingBranches.map((entry) => String(entry.id)),
        }
      } else {
        try {
          ignoredCleanup = await this.store.cleanupIgnoredAfter({
            cwd: checkpoint.snapshot.cwd,
            after: checkpoint.createdAt,
            excludePaths: Array.isArray(checkpoint.snapshot.excludePaths) ? checkpoint.snapshot.excludePaths : [],
            signal: this.lifetime?.signal,
          })
          if (ignoredCleanup?.failed?.length > 0) {
            this.logger?.warn?.(`timeback: ignored-file cleanup left ${ignoredCleanup.failed.length} path(s): ${ignoredCleanup.failed[0]}`)
          }
        } catch (error) {
          this.logger?.warn?.(`timeback: ignored-file cleanup failed: ${error?.message ?? error}`)
        }
      }
    }
    const archived = []
    const failed = []
    if (!this.workspaceRegistry?.archiveSession) {
      failed.push({ sessionId, error: '工作区服务不可用，无法归档旧会话；已创建截断分支' })
    } else {
      for (const target of targets) {
        try {
          await this.workspaceRegistry.archiveSession(target, { stopActivity: false })
          archived.push(target)
        } catch (error) {
          failed.push({ sessionId: target, error: error?.message ? String(error.message) : String(error) })
        }
      }
    }
    const warnings = []
    if (archived.length > 0) warnings.push(`已归档 ${archived.length} 个旧会话（可在 DSH 归档列表恢复）`)
    if (failed.length > 0) warnings.push(`${failed.length} 个旧会话未能归档（可能正在运行）`)
    return {
      ok: true,
      childSessionId,
      sourceSessionId: sessionId,
      checkpointId: checkpoint.id,
      checkpointTurn: checkpoint.turn,
      restore: rewind?.restore ?? null,
      ignoredCleanup,
      archived,
      failed,
      warning: warnings.length > 0 ? warnings.join('；') : null,
    }
  }

  /** Whether the Session currently runs a turn. */
  async isRunning(sessionId) {
    try {
      const value = await this.sessionController.list({}, AbortSignal.timeout(3000))
      const row = (value?.items ?? []).find((item) => String(item.sessionId) === sessionId)
      return row?.running === true
    } catch {
      return false
    }
  }

  /** Cached Session summaries for titles and cold cwd. */
  async summaryMap() {
    const now = Date.now()
    if (now - this.summaryCache.at < 2_000 && this.summaryCache.map.size > 0) return this.summaryCache.map
    const map = new Map()
    try {
      const value = await this.sessionController.list({}, AbortSignal.timeout(4000))
      for (const item of value?.items ?? []) map.set(String(item.sessionId), item)
    } catch (error) {
      this.logger?.warn?.(`timeback: session list unavailable: ${messageOf(error)}`)
    }
    this.summaryCache = { at: now, map }
    return map
  }

  /** Best available display title for one Session. */
  titleOf(liveSession, summary) {
    if (liveSession) {
      try {
        const title = titleText(this.sessionTitle?.get?.(liveSession))
        if (title !== '') return title
      } catch {
        // Optional service: fall through.
      }
    }
    const hints = summary?.projections?.values
    const projected = hints?.title ?? summary?.projections?.title
    if (typeof projected === 'string' && projected.trim() !== '') return projected
    return null
  }
}

/** Present one stored checkpoint to the Client or a tool. */
export function presentCheckpoint(checkpoint, includeFiles) {
  const files = checkpoint.files
  return {
    id: checkpoint.id,
    turn: checkpoint.turn,
    phase: checkpoint.phase,
    seq: checkpoint.seq,
    createdAt: checkpoint.createdAt,
    label: checkpoint.label,
    prompt: checkpoint.prompt,
    note: checkpoint.note ?? null,
    hasSnapshot: Boolean(checkpoint.snapshot?.tree),
    snapshotCwd: checkpoint.snapshot?.cwd ?? null,
    files: files
      ? {
          total: files.total ?? 0,
          added: (files.added ?? []).length,
          modified: (files.modified ?? []).length,
          deleted: (files.deleted ?? []).length,
          truncated: Boolean(files.truncated),
          ...(includeFiles ? { paths: files.files ?? [] } : {}),
        }
      : null,
    error: checkpoint.error,
  }
}

/** One error message string. */
function messageOf(error) {
  return error?.message ? String(error.message) : String(error)
}

/** Read the plugin data directory from the environment. */
export function defaultDataDir() {
  const home = process.env.DSH_HOME || path.join(process.env.HOME || '/', '.dsh')
  return path.join(home, 'timeback')
}

export default TimebackService
