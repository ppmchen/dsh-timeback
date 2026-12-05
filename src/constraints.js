/**
 * Workspace constraints: user-authored rules attached to one workspace
 * directory. They are injected into the model context of every Session that
 * runs in that workspace, and are deliberately separate from file snapshots
 * and from the Markdown notes board.
 */
import { promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'

const MAX_CONSTRAINTS = 50
const MAX_TEXT = 2000

export class ConstraintsError extends Error {
  constructor(message, code = 'timeback/constraints-failed') {
    super(message)
    this.name = 'ConstraintsError'
    this.code = code
  }
}

/** One workspace's persisted constraint list. */
export class ConstraintsStore {
  constructor(options = {}) {
    if (typeof options.dataDir !== 'string' || options.dataDir === '') {
      throw new ConstraintsError('缺少 constraints 数据目录', 'timeback/constraints-no-dir')
    }
    this.dataDir = options.dataDir
    this.file = path.join(this.dataDir, 'workspace-constraints.json')
    this.logger = options.logger ?? null
    this.state = null
    this.opening = null
    this.queue = Promise.resolve()
  }

  /** Load once. Missing/corrupt state starts empty and is repaired on write. */
  async open() {
    if (this.state) return
    if (this.opening) return this.opening
    this.opening = (async () => {
      try {
        await fs.mkdir(this.dataDir, { recursive: true, mode: 0o700 })
        const raw = await fs.readFile(this.file, 'utf8')
        const parsed = JSON.parse(raw)
        this.state = normalizeState(parsed)
      } catch (error) {
        if (error?.code !== 'ENOENT') this.logger?.warn?.(`timeback: constraints load failed: ${error?.message ?? error}`)
        this.state = emptyState()
      }
    })()
    try {
      await this.opening
    } finally {
      this.opening = null
    }
  }

  async mutate(operation) {
    await this.open()
    const run = async () => {
      const draft = emptyState()
      for (const [key, list] of Object.entries(this.state.workspaces)) {
        draft.workspaces[key] = list.map((entry) => ({ ...entry }))
      }
      for (const [key, list] of Object.entries(this.state.sessions)) {
        draft.sessions[key] = list.map((entry) => ({ ...entry }))
      }
      const result = operation(draft)
      await this.flush(draft)
      this.state = draft
      return result
    }
    const next = this.queue.then(run, run)
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }

  async flush(state) {
    const temporary = `${this.file}.tmp-${process.pid}-${Date.now()}`
    await fs.writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    await fs.rename(temporary, this.file)
    try {
      await fs.chmod(this.file, 0o600)
    } catch {
      // Best effort on filesystems without POSIX modes.
    }
  }

  /** Constraints for a canonical workspace directory. */
  async list(workspace) {
    await this.open()
    return (this.state.workspaces[workspace] ?? []).map((entry) => ({ ...entry }))
  }

  /** All workspace keys and their constraints (used for ancestor inheritance). */
  async listAll() {
    await this.open()
    return Object.entries(this.state.workspaces).map(([workspace, list]) => ({
      workspace,
      constraints: list.map((entry) => ({ ...entry })),
    }))
  }

  /** Constraints attached directly to one Session id. */
  async listSession(sessionId) {
    await this.open()
    return (this.state.sessions[sessionId] ?? []).map((entry) => ({ ...entry }))
  }

  /** Add one constraint to a Session. */
  async addSession(sessionId, text) {
    const body = String(text ?? '').trim()
    if (body === '') throw new ConstraintsError('约束内容不能为空', 'timeback/constraint-empty')
    return this.mutate((state) => {
      const list = state.sessions[sessionId] ?? []
      if (list.length >= MAX_CONSTRAINTS) {
        throw new ConstraintsError(`每个会话最多 ${MAX_CONSTRAINTS} 条约束`, 'timeback/constraint-limit')
      }
      const now = Date.now()
      const entry = { id: `ws-${randomUUID()}`, text: body.slice(0, MAX_TEXT), createdAt: now, updatedAt: now }
      state.sessions[sessionId] = [...list, entry]
      return { ...entry }
    })
  }

  /** Update one Session constraint by id. */
  async updateSessionConstraint(sessionId, id, text) {
    const body = String(text ?? '').trim()
    if (body === '') throw new ConstraintsError('约束内容不能为空', 'timeback/constraint-empty')
    return this.mutate((state) => {
      const list = state.sessions[sessionId] ?? []
      const entry = list.find((candidate) => candidate.id === String(id))
      if (!entry) throw new ConstraintsError('找不到该会话约束', 'timeback/constraint-unknown')
      entry.text = body.slice(0, MAX_TEXT)
      entry.updatedAt = Date.now()
      return { ...entry }
    })
  }

  /** Remove one Session constraint by id. */
  async removeSession(sessionId, id) {
    return this.mutate((state) => {
      const list = state.sessions[sessionId] ?? []
      const entry = list.find((candidate) => candidate.id === String(id))
      if (!entry) throw new ConstraintsError('找不到该会话约束', 'timeback/constraint-unknown')
      state.sessions[sessionId] = list.filter((candidate) => candidate.id !== entry.id)
      return { ...entry }
    })
  }

  /** Add one constraint to a workspace. */
  async add(workspace, text) {
    const body = String(text ?? '').trim()
    if (body === '') throw new ConstraintsError('约束内容不能为空', 'timeback/constraint-empty')
    return this.mutate((state) => {
      const list = state.workspaces[workspace] ?? []
      if (list.length >= MAX_CONSTRAINTS) {
        throw new ConstraintsError(`每个工作区最多 ${MAX_CONSTRAINTS} 条约束`, 'timeback/constraint-limit')
      }
      const now = Date.now()
      const entry = {
        id: `wc-${randomUUID()}`,
        text: body.slice(0, MAX_TEXT),
        createdAt: now,
        updatedAt: now,
      }
      state.workspaces[workspace] = [...list, entry]
      return { ...entry }
    })
  }

  /** Update one constraint by id inside a workspace. */
  async update(workspace, id, text) {
    const body = String(text ?? '').trim()
    if (body === '') throw new ConstraintsError('约束内容不能为空', 'timeback/constraint-empty')
    return this.mutate((state) => {
      const list = state.workspaces[workspace] ?? []
      const entry = list.find((candidate) => candidate.id === String(id))
      if (!entry) throw new ConstraintsError('找不到该工作区约束', 'timeback/constraint-unknown')
      entry.text = body.slice(0, MAX_TEXT)
      entry.updatedAt = Date.now()
      return { ...entry }
    })
  }

  /** Remove one constraint by id inside a workspace. */
  async remove(workspace, id) {
    return this.mutate((state) => {
      const list = state.workspaces[workspace] ?? []
      const entry = list.find((candidate) => candidate.id === String(id))
      if (!entry) throw new ConstraintsError('找不到该工作区约束', 'timeback/constraint-unknown')
      state.workspaces[workspace] = list.filter((candidate) => candidate.id !== entry.id)
      return { ...entry }
    })
  }
}

function emptyState() {
  return { version: 1, workspaces: {}, sessions: {} }
}

function normalizeList(list, prefix) {
  const entries = []
  for (const raw of (Array.isArray(list) ? list : []).slice(0, MAX_CONSTRAINTS)) {
    if (!raw || typeof raw !== 'object') continue
    const text = String(raw.text ?? '').trim()
    if (text === '') continue
    entries.push({
      id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : `${prefix}-${randomUUID()}`,
      text: text.slice(0, MAX_TEXT),
      createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
      updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
    })
  }
  return entries
}

function normalizeState(value) {
  const state = value && typeof value === 'object' ? value : {}
  const workspaces = {}
  const sessions = {}
  if (state.workspaces && typeof state.workspaces === 'object' && !Array.isArray(state.workspaces)) {
    for (const [workspace, list] of Object.entries(state.workspaces)) {
      if (typeof workspace !== 'string' || workspace === '') continue
      const entries = normalizeList(list, 'wc')
      if (entries.length > 0) workspaces[workspace] = entries
    }
  }
  if (state.sessions && typeof state.sessions === 'object' && !Array.isArray(state.sessions)) {
    for (const [sessionId, list] of Object.entries(state.sessions)) {
      if (typeof sessionId !== 'string' || sessionId === '') continue
      const entries = normalizeList(list, 'ws')
      if (entries.length > 0) sessions[sessionId] = entries
    }
  }
  return { version: 1, workspaces, sessions }
}
