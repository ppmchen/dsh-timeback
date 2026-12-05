/**
 * Durable checkpoint registry.
 *
 * One small JSON document under the plugin data directory records which
 * workspaces the user opted into recording, every session timeback has
 * observed, its branch parent, and each snapshot checkpoint. Writes are atomic
 * (write + rename) and serialized; the git objects the checkpoints point at
 * live beside it in `repos/`.
 */

import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

/** Current registry document version. */
export const REGISTRY_VERSION = 1

/** Checkpoints retained per session before the oldest are forgotten. */
const DEFAULT_MAX_CHECKPOINTS = 400

/** Normalize a workspace path used as a registry key. */
export function workspaceKey(value) {
  const resolved = path.resolve(String(value))
  return resolved.length > 1 && resolved.endsWith(path.sep) ? resolved.slice(0, -1) : resolved
}

/**
 * Whether one directory is inside (or equal to) a workspace root.
 * @param root - absolute workspace root.
 * @param cwd - absolute directory to test.
 * @returns {boolean}
 */
export function workspaceContains(root, cwd) {
  if (!root || !cwd) return false
  const relative = path.relative(path.resolve(root), path.resolve(cwd))
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

/** Accept a title string or a SessionTitleSnapshot object, storing plain text. */
function normalizeTitle(value) {
  if (typeof value === 'string') {
    const title = value.trim()
    return title === '' ? null : title.slice(0, 200)
  }
  if (value && typeof value === 'object' && typeof value.title === 'string') {
    const title = value.title.trim()
    return title === '' ? null : title.slice(0, 200)
  }
  return null
}

/** Normalize user-picked excluded paths: repo-relative, POSIX, ancestor-collapsed. */
export function normalizeExcludePaths(list) {
  if (!Array.isArray(list)) return []
  const seen = new Set()
  const paths = []
  for (const raw of list.slice(0, 1000)) {
    if (typeof raw !== 'string' || raw === '') continue
    const normalized = raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
    if (!isSafeExclude(normalized)) continue
    if (seen.has(normalized)) continue
    seen.add(normalized)
    paths.push(normalized)
  }
  // A parent exclusion already covers descendants.
  return paths.filter((candidate) => !paths.some((other) => other !== candidate && (candidate === other || candidate.startsWith(`${other}/`)))).sort()
}

/** Whether a workspace-relative exclusion path is safe to pass to git. */
function isSafeExclude(value) {
  if (!value || value.startsWith('/') || value.startsWith(':')) return false
  if (/^[A-Za-z]:[\\/]/.test(value)) return false
  return !value.split('/').some((segment) => segment === '..' || segment === '')
}

/** One registry failure with a stable code for the UI. */
export class RegistryError extends Error {
  constructor(message, code = 'registry/failed') {
    super(message)
    this.name = 'RegistryError'
    this.code = code
  }
}

/**
 * Load, mutate, and persist the checkpoint registry.
 */
export class CheckpointRegistry {
  /**
   * @param options - data directory, optional clock/id factories.
   */
  constructor(options) {
    this.dataDir = options.dataDir
    this.file = path.join(options.dataDir, 'index.json')
    this.maxCheckpoints = Number.isSafeInteger(options.maxCheckpoints) ? options.maxCheckpoints : DEFAULT_MAX_CHECKPOINTS
    this.now = options.now ?? (() => Date.now())
    this.uuid = options.uuid ?? (() => randomUUID())
    this.logger = options.logger
    this.onDrop = options.onDrop ?? null
    this.state = null
    this.loading = null
    this.saving = Promise.resolve()
  }

  /** @returns {Promise<object>} the loaded registry state. */
  async open() {
    if (this.state) return this.state
    if (this.loading) return this.loading
    this.loading = (async () => {
      let parsed
      try {
        parsed = JSON.parse(await fs.readFile(this.file, 'utf8'))
      } catch (error) {
        if (error?.code !== 'ENOENT') {
          this.logger?.warn?.(`timeback: checkpoint registry unreadable, starting fresh: ${error?.message ?? error}`)
        }
        parsed = undefined
      }
      this.state = normalizeState(parsed)
      return this.state
    })()
    return this.loading
  }

  /** Persist the current state atomically. */
  flush() {
    this.saving = this.saving.then(async () => {
      if (!this.state) return
      await fs.mkdir(this.dataDir, { recursive: true, mode: 0o700 })
      await fs.chmod(this.dataDir, 0o700).catch(() => {})
      const temporary = `${this.file}.tmp-${process.pid}-${this.uuid()}`
      await fs.writeFile(temporary, `${JSON.stringify(this.state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      await fs.rename(temporary, this.file)
      await fs.chmod(this.file, 0o600).catch(() => {})
    })
    return this.saving
  }

  /** @returns {object|undefined} one registered session record. */
  session(sessionId) {
    return this.state?.sessions?.[sessionId]
  }

  /** @returns {object[]} every registered session record. */
  sessions() {
    return Object.values(this.state?.sessions ?? {})
  }

  /**
   * Ensure one session record exists and merge creation facts into it.
   * @returns {Promise<object>} the session record.
   */
  async ensureSession(input) {
    await this.open()
    const existing = this.state.sessions[input.sessionId]
    const at = this.now()
    if (existing) {
      let changed = false
      for (const field of ['cwd', 'title', 'parentSessionId', 'forkAtSeq', 'forkCheckpointId']) {
        const value = input[field]
        const next = field === 'title' ? normalizeTitle(value) : value
        if (next !== undefined && next !== null && existing[field] !== next) {
          existing[field] = next
          changed = true
        }
      }
      if (changed) {
        existing.updatedAt = at
        await this.flush()
      }
      return existing
    }
    const record = {
      id: input.sessionId,
      cwd: input.cwd ?? null,
      title: normalizeTitle(input.title),
      captureError: null,
      parentSessionId: input.parentSessionId ?? null,
      forkAtSeq: input.forkAtSeq ?? null,
      forkCheckpointId: input.forkCheckpointId ?? null,
      createdAt: at,
      updatedAt: at,
      lastEndSeq: null,
      note: null,
      checkpoints: [],
    }
    this.state.sessions[input.sessionId] = record
    await this.flush()
    return record
  }

  /**
   * Record one checkpoint.
   * @param sessionId - owning session.
   * @param checkpoint - checkpoint fields; `id` is minted when omitted.
   * @returns {Promise<object>} the stored checkpoint.
   */
  async addCheckpoint(sessionId, checkpoint) {
    await this.open()
    const session = this.state.sessions[sessionId]
    if (!session) throw new RegistryError(`未知会话：${sessionId}`, 'registry/session-unknown')
    const stored = {
      id: checkpoint.id ?? `cp-${this.uuid()}`,
      turn: checkpoint.turn ?? null,
      phase: checkpoint.phase ?? 'manual',
      seq: Number.isSafeInteger(checkpoint.seq) ? checkpoint.seq : null,
      createdAt: checkpoint.createdAt ?? this.now(),
      label: checkpoint.label ?? null,
      prompt: checkpoint.prompt ?? null,
      snapshot: checkpoint.snapshot ?? null,
      files: checkpoint.files ?? null,
      note: normalizeNote(checkpoint.note),
      boardVersion: Number.isSafeInteger(checkpoint.boardVersion) ? checkpoint.boardVersion : null,
      error: checkpoint.error ?? null,
    }
    session.checkpoints.push(stored)
    session.captureError = null
    const excess = session.checkpoints.length - this.maxCheckpoints
    let dropped = []
    if (excess > 0) dropped = session.checkpoints.splice(0, excess)
    session.updatedAt = this.now()
    if (Number.isSafeInteger(checkpoint.lastEndSeq)) session.lastEndSeq = checkpoint.lastEndSeq
    await this.flush()
    if (dropped.length > 0 && this.onDrop) {
      try {
        await this.onDrop(sessionId, dropped)
      } catch (error) {
        this.logger?.warn?.(`timeback: dropping snapshot refs failed: ${error?.message ?? error}`)
      }
    }
    return stored
  }

  /**
   * Insert historical checkpoints at a specific position (used when a pruned
   * branch inherits the kept part of the original conversation).
   * @param sessionId - target session.
   * @param checkpoints - checkpoint data; ids are regenerated.
   * @param beforeId - insert before this checkpoint id (or append).
   * @returns {Promise<object[]>} stored checkpoints.
   */
  async insertCheckpoints(sessionId, checkpoints, beforeId = null) {
    await this.open()
    const session = this.state.sessions[sessionId]
    if (!session) throw new RegistryError(`未知会话：${sessionId}`, 'registry/session-unknown')
    const stored = []
    for (const checkpoint of Array.isArray(checkpoints) ? checkpoints : []) {
      stored.push({
        id: checkpoint.id ?? `cp-${this.uuid()}`,
        turn: checkpoint.turn ?? null,
        phase: checkpoint.phase ?? 'manual',
        seq: Number.isSafeInteger(checkpoint.seq) ? checkpoint.seq : null,
        createdAt: checkpoint.createdAt ?? this.now(),
        label: checkpoint.label ?? null,
        prompt: checkpoint.prompt ?? null,
        snapshot: checkpoint.snapshot ?? null,
        files: checkpoint.files ?? null,
        note: normalizeNote(checkpoint.note),
        boardVersion: Number.isSafeInteger(checkpoint.boardVersion) ? checkpoint.boardVersion : null,
        error: checkpoint.error ?? null,
      })
    }
    if (stored.length === 0) return []
    const index = beforeId ? session.checkpoints.findIndex((checkpoint) => checkpoint.id === beforeId) : -1
    if (index >= 0) session.checkpoints.splice(index, 0, ...stored)
    else session.checkpoints.push(...stored)
    const excess = session.checkpoints.length - this.maxCheckpoints
    if (excess > 0) session.checkpoints.splice(0, excess)
    session.updatedAt = this.now()
    await this.flush()
    return stored
  }

  /**
   * Save the free-text note shown on one checkpoint card.
   * @returns {Promise<object|undefined>} the updated checkpoint.
   */
  async updateCheckpointNote(sessionId, checkpointId, note) {
    await this.open()
    const session = this.state.sessions[sessionId]
    if (!session) throw new RegistryError(`未知会话：${sessionId}`, 'registry/session-unknown')
    const checkpoint = session.checkpoints.find((candidate) => candidate.id === checkpointId)
    if (!checkpoint) throw new RegistryError('找不到该检查点', 'registry/checkpoint-unknown')
    checkpoint.note = normalizeNote(note)
    session.updatedAt = this.now()
    await this.flush()
    return checkpoint
  }

  /** Store the file paths and target tree needed to undo one safety snapshot. */
  async updateCheckpointUndo(sessionId, checkpointId, undo) {
    await this.open()
    const session = this.state.sessions[sessionId]
    if (!session) throw new RegistryError(`未知会话：${sessionId}`, 'registry/session-unknown')
    const checkpoint = session.checkpoints.find((candidate) => candidate.id === checkpointId)
    if (!checkpoint) throw new RegistryError('找不到该检查点', 'registry/checkpoint-unknown')
    checkpoint.undo = undo ?? null
    session.updatedAt = this.now()
    await this.flush()
    return checkpoint
  }

  /** Save the session-level note shown on the branch start card. */
  async updateSessionNote(sessionId, note) {
    await this.open()
    const session = this.state.sessions[sessionId]
    if (!session) throw new RegistryError(`未知会话：${sessionId}`, 'registry/session-unknown')
    session.note = normalizeNote(note)
    session.updatedAt = this.now()
    await this.flush()
    return session
  }

  /** @returns {{sessionId: string, checkpoint: object}|undefined} a checkpoint by id. */
  findCheckpoint(checkpointId) {
    for (const session of this.sessions()) {
      const checkpoint = session.checkpoints.find((candidate) => candidate.id === checkpointId)
      if (checkpoint) return { sessionId: session.id, checkpoint }
    }
    return undefined
  }

  /** @returns {object[]} one session's checkpoints in insertion order. */
  checkpoints(sessionId) {
    return this.session(sessionId)?.checkpoints?.slice() ?? []
  }

  /** @returns {{path: string, enabledAt: number}[]} workspaces opted into recording. */
  workspaces() {
    return Object.entries(this.state?.workspaces ?? {})
      .map(([workspacePath, record]) => ({ path: workspacePath, enabledAt: record?.enabledAt ?? null }))
      .sort((left, right) => left.path.localeCompare(right.path))
  }

  /**
   * Recording selection for the enabled workspace root covering `cwd`.
   * @param cwd - absolute directory.
   * @returns {{root: string|null, excludePaths: string[]}}
   */
  workspaceSelection(cwd) {
    const key = workspaceKey(cwd)
    let root = null
    for (const workspacePath of Object.keys(this.state?.workspaces ?? {})) {
      if (!workspaceContains(workspacePath, key)) continue
      if (root === null || workspacePath.length > root.length) root = workspacePath
    }
    if (root === null) return { root: null, excludePaths: [] }
    return { root, excludePaths: [...(this.state?.workspaces?.[root]?.excludePaths ?? [])] }
  }

  /**
   * Persist which paths of an enabled workspace are excluded from snapshots.
   * @param cwd - absolute directory.
   * @param excludePaths - workspace-relative paths to exclude (empty = all).
   * @returns {Promise<{path: string, excludePaths: string[]}>}
   */
  async setWorkspaceExcludePaths(cwd, excludePaths) {
    await this.open()
    const key = workspaceKey(cwd)
    this.state.workspaces ||= {}
    if (!this.state.workspaces[key]) this.state.workspaces[key] = { enabledAt: this.now() }
    this.state.workspaces[key].excludePaths = normalizeExcludePaths(excludePaths)
    await this.flush()
    return { path: key, excludePaths: [...this.state.workspaces[key].excludePaths] }
  }

  /**
   * The most specific recording policy that covers `cwd`: the longest matching
   * enabled root or explicitly disabled subdirectory.
   * @returns {{path: string, enabled: boolean}|null}
   */
  policyFor(cwd) {
    if (!cwd) return null
    const key = workspaceKey(cwd)
    let matched = null
    const consider = (workspacePath, enabled) => {
      if (!workspaceContains(workspacePath, key)) return
      if (matched === null || workspacePath.length > matched.path.length) {
        matched = { path: workspacePath, enabled }
      } else if (workspacePath.length === matched.path.length && enabled) {
        matched = { path: workspacePath, enabled }
      }
    }
    for (const workspacePath of Object.keys(this.state?.workspaces ?? {})) consider(workspacePath, true)
    for (const workspacePath of Object.keys(this.state?.excluded ?? {})) consider(workspacePath, false)
    return matched
  }

  /**
   * @returns {string|null} the enabled workspace root that covers `cwd`, or null
   * when `cwd` was explicitly disabled or nothing covers it.
   */
  workspaceRootFor(cwd) {
    const policy = this.policyFor(cwd)
    return policy && policy.enabled ? policy.path : null
  }

  /** @returns {{path: string, disabledAt: number|null}[]} subdirectories opted out. */
  excludedWorkspaces() {
    return Object.entries(this.state?.excluded ?? {})
      .map(([workspacePath, record]) => ({ path: workspacePath, disabledAt: record?.disabledAt ?? null }))
      .sort((left, right) => left.path.localeCompare(right.path))
  }

  /** @returns {boolean} whether recording is enabled for this directory. */
  isWorkspaceEnabled(cwd) {
    return this.workspaceRootFor(cwd) !== null
  }

  /**
   * Enable or disable recording for one workspace.
   * @param cwd - absolute workspace directory.
   * @param enabled - requested state.
   * @returns {Promise<{path: string, enabled: boolean}>}
   */
  async setWorkspaceEnabled(cwd, enabled) {
    await this.open()
    const key = workspaceKey(cwd)
    this.state.excluded ||= {}
    if (enabled) {
      delete this.state.excluded[key]
      this.state.workspaces[key] = { enabledAt: this.now() }
    } else {
      delete this.state.workspaces[key]
      // An explicit off on a subdirectory overrides an enabled parent, so the
      // switch really stays off there instead of being inherited back on.
      this.state.excluded[key] = { disabledAt: this.now() }
      // A disabled workspace should not keep showing an old capture failure.
      for (const session of Object.values(this.state.sessions)) {
        if (typeof session.cwd === 'string' && workspaceContains(key, session.cwd)) session.captureError = null
      }
    }
    await this.flush()
    return { path: key, enabled: Boolean(enabled) }
  }

  /** Merge session-level facts such as the latest completed turn sequence. */
  async updateSession(sessionId, patch) {
    await this.open()
    const session = this.state?.sessions?.[sessionId]
    if (!session) return undefined
    let changed = false
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue
      if (key === 'lastEndSeq' && !Number.isSafeInteger(value)) continue
      const next = key === 'title' ? normalizeTitle(value) : value
      if (next === null && key === 'title') continue
      if (session[key] !== next) {
        session[key] = next
        changed = true
      }
    }
    if (changed) {
      session.updatedAt = this.now()
      await this.flush()
    }
    return session
  }
}

const NOTE_LIMIT = 4000

/** Trim a user note to the stored shape. */
function normalizeNote(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  return text === '' ? null : text.slice(0, NOTE_LIMIT)
}

/** Validate a loaded document and repair a missing or partial shape. */
function normalizeState(parsed) {
  const state = parsed && typeof parsed === 'object' ? parsed : {}
  if (!state.sessions || typeof state.sessions !== 'object' || Array.isArray(state.sessions)) state.sessions = {}
  if (!state.workspaces || typeof state.workspaces !== 'object' || Array.isArray(state.workspaces)) state.workspaces = {}
  if (!state.excluded || typeof state.excluded !== 'object' || Array.isArray(state.excluded)) state.excluded = {}
  for (const map of [state.workspaces, state.excluded]) {
    for (const [workspacePath, record] of Object.entries(map)) {
      if (typeof workspacePath !== 'string' || workspacePath === '' || !path.isAbsolute(workspacePath)) {
        delete map[workspacePath]
        continue
      }
      if (!record || typeof record !== 'object') map[workspacePath] = map === state.workspaces ? { enabledAt: Date.now() } : { disabledAt: Date.now() }
    }
    for (const record of Object.values(state.workspaces)) {
      record.excludePaths = normalizeExcludePaths(record.excludePaths)
    }
  }
  // A path cannot be both enabled and excluded; latest write wins on load.
  for (const workspacePath of Object.keys(state.excluded)) {
    if (Object.prototype.hasOwnProperty.call(state.workspaces, workspacePath)) delete state.excluded[workspacePath]
  }
  state.version = REGISTRY_VERSION
  for (const [sessionId, session] of Object.entries(state.sessions)) {
    if (!session || typeof session !== 'object') {
      delete state.sessions[sessionId]
      continue
    }
    session.id = session.id ?? sessionId
    session.title = normalizeTitle(session.title)
    session.checkpoints = Array.isArray(session.checkpoints) ? session.checkpoints.filter((entry) => entry && typeof entry === 'object') : []
    session.note = typeof session.note === 'string' && session.note !== '' ? session.note.slice(0, NOTE_LIMIT) : null
    for (const checkpoint of session.checkpoints) {
      checkpoint.note = typeof checkpoint.note === 'string' && checkpoint.note !== '' ? checkpoint.note.slice(0, NOTE_LIMIT) : null
      checkpoint.boardVersion = Number.isSafeInteger(checkpoint.boardVersion) ? checkpoint.boardVersion : null
    }
    session.updatedAt = Number.isFinite(session.updatedAt) ? session.updatedAt : Date.now()
    session.createdAt = Number.isFinite(session.createdAt) ? session.createdAt : session.updatedAt
    session.captureError = typeof session.captureError === 'string' ? session.captureError : null
  }
  return state
}

export default CheckpointRegistry
