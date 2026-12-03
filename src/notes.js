/**
 * Notes board storage.
 *
 * The board is a Markdown note collection shared by the whole profile, not by a
 * workspace: the user edits it from the panel, and the agent appends notes with
 * a tool. Every mutation creates a numbered snapshot in `notes-history/`; a
 * checkpoint records the board version it saw, and a rewind restores that board
 * state together with the files and the conversation.
 */

import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

const TITLE_LIMIT = 200
const BODY_LIMIT = 20_000
const SOURCES = new Set(['user', 'agent', 'session'])
const MAX_HISTORY = 800

/** One notes-board failure with a stable code. */
export class NotesError extends Error {
  constructor(message, code = 'notes/failed') {
    super(message)
    this.name = 'NotesError'
    this.code = code
  }
}

function clip(value, limit) {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value)
  return text.length <= limit ? text : text.slice(0, limit)
}

function normalizeEntry(input, now) {
  const source = SOURCES.has(input?.source) ? input.source : 'user'
  return {
    id: typeof input?.id === 'string' && input.id !== '' ? input.id : `nt-${randomUUID()}`,
    title: clip(input?.title, TITLE_LIMIT).trim() || '未命名记录',
    body: clip(input?.body, BODY_LIMIT),
    source,
    kind: input?.kind === 'doc' ? 'doc' : 'sticky',
    sessionId: typeof input?.sessionId === 'string' && input.sessionId !== '' ? input.sessionId : null,
    checkpointId: typeof input?.checkpointId === 'string' && input.checkpointId !== '' ? input.checkpointId : null,
    workspace: typeof input?.workspace === 'string' && input.workspace !== '' ? input.workspace : null,
    createdAt: Number.isFinite(input?.createdAt) ? input.createdAt : now,
    updatedAt: Number.isFinite(input?.updatedAt) ? input.updatedAt : now,
  }
}

/** One empty sticky-note board canvas. */
const BOARD_ANCHORS = new Set(['top', 'right', 'bottom', 'left'])
const MAX_EDGES = 200

function emptyCanvas() {
  return { notes: {}, background: [], drawings: {}, edges: [], texts: [], windows: [] }
}

/** Clamp note-to-note connector edges. */
function normalizeEdges(list) {
  if (!Array.isArray(list)) return []
  const edges = []
  for (const raw of list.slice(0, MAX_EDGES)) {
    if (raw === null || typeof raw !== 'object') continue
    const from = raw.from
    const to = raw.to
    if (!from || !to || typeof from.noteId !== 'string' || typeof to.noteId !== 'string') continue
    if (!BOARD_ANCHORS.has(from.anchor) || !BOARD_ANCHORS.has(to.anchor)) continue
    if (from.noteId === to.noteId) continue
    edges.push({
      id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : `eg-${Math.random().toString(36).slice(2, 10)}`,
      from: { noteId: from.noteId, anchor: from.anchor },
      to: { noteId: to.noteId, anchor: to.anchor },
      color: STROKE_COLORS.test(String(raw.color || '')) ? String(raw.color) : '#7aa2ff',
    })
  }
  return edges
}

const STROKE_COLORS = /^#[0-9a-f]{3,8}$/i
const STROKE_KINDS = new Set(['pen', 'line', 'rect', 'ellipse', 'arrow', 'triangle'])
const MAX_STROKES = 120
const MAX_POINTS = 800

/** Clamp one stroke list to the stored shape. */
function normalizeStrokes(list) {
  if (!Array.isArray(list)) return []
  const strokes = []
  for (const raw of list.slice(0, MAX_STROKES)) {
    if (raw === null || typeof raw !== 'object' || !Array.isArray(raw.points)) continue
    const kind = STROKE_KINDS.has(raw.kind) ? raw.kind : 'pen'
    let points = raw.points
      .filter((point) => Array.isArray(point) && point.length >= 2)
      .map((point) => [Math.round(Number(point[0]) || 0), Math.round(Number(point[1]) || 0)])
      .slice(0, MAX_POINTS)
    if (kind !== 'pen') points = points.slice(0, 2)
    if (points.length < 2) continue
    strokes.push({
      kind,
      color: STROKE_COLORS.test(String(raw.color || '')) ? String(raw.color) : '#e6b84c',
      width: Math.min(8, Math.max(1, Number(raw.width) || 2)),
      points,
    })
  }
  return strokes
}

/** Clamp the sticky-note canvas (layout + drawings) to the stored shape. */
function normalizeCanvas(value) {
  const canvas = value && typeof value === 'object' ? value : {}
  const notes = {}
  if (canvas.notes && typeof canvas.notes === 'object') {
    for (const [id, layout] of Object.entries(canvas.notes)) {
      if (typeof id !== 'string' || !layout || typeof layout !== 'object') continue
      notes[id] = {
        x: Math.round(Number(layout.x) || 0),
        y: Math.round(Number(layout.y) || 0),
        z: Math.round(Number(layout.z) || 0),
        kind: layout.kind === 'doc' ? 'doc' : 'sticky',
        width: Math.min(1200, Math.max(160, Math.round(Number(layout.width) || 232))),
        height: Math.min(900, Math.max(120, Math.round(Number(layout.height) || 176))),
        color: STROKE_COLORS.test(String(layout.color || '')) ? String(layout.color) : '#f0c36b',
      }
    }
  }
  const drawings = {}
  if (canvas.drawings && typeof canvas.drawings === 'object') {
    for (const [id, strokes] of Object.entries(canvas.drawings)) {
      const normalized = normalizeStrokes(strokes)
      if (normalized.length > 0) drawings[id] = normalized
    }
  }
  const texts = []
  if (Array.isArray(canvas.texts)) {
    for (const [index, raw] of canvas.texts.slice(0, 200).entries()) {
      if (!raw || typeof raw !== 'object') continue
      const text = clip(raw.text, 4000)
      if (text === '') continue
      texts.push({
        id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : `tx-${index}`,
        text,
        x: Math.round(Number(raw.x) || 0),
        y: Math.round(Number(raw.y) || 0),
        width: Math.min(1200, Math.max(80, Math.round(Number(raw.width) || 320))),
        color: /^#[0-9a-f]{6}$/i.test(String(raw.color || '')) ? String(raw.color).toLowerCase() : '#e6e6e6',
        fontSize: Math.min(96, Math.max(8, Math.round(Number(raw.fontSize) || 18))),
      })
    }
  }
  const windows = []
  if (Array.isArray(canvas.windows)) {
    for (const [index, raw] of canvas.windows.slice(0, 40).entries()) {
      if (!raw || typeof raw !== 'object') continue
      const kind = raw.kind === 'image' ? 'image' : raw.kind === 'table' ? 'table' : ''
      if (kind === '') continue
      const id = typeof raw.id === 'string' && raw.id !== '' ? raw.id : `win-${index}`
      const base = {
        id,
        kind,
        title: clip(raw.title, 200).trim() || (kind === 'table' ? '表格' : '图片'),
        x: Math.round(Number(raw.x) || 0),
        y: Math.round(Number(raw.y) || 0),
        width: Math.min(1600, Math.max(160, Math.round(Number(raw.width) || (kind === 'image' ? 360 : 480)))),
        height: Math.min(1200, Math.max(120, Math.round(Number(raw.height) || (kind === 'image' ? 260 : 260)))),
      }
      if (kind === 'table') {
        const rows = []
        for (const row of Array.isArray(raw.rows) ? raw.rows.slice(0, 50) : []) {
          if (!Array.isArray(row)) continue
          rows.push(row.slice(0, 20).map((cell) => clip(typeof cell === 'string' ? cell : String(cell ?? ''), 500)))
        }
        windows.push({ ...base, rows: rows.length > 0 ? rows : [['']] })
      } else {
        const src = typeof raw.src === 'string' ? raw.src : ''
        if (!/^data:image\//i.test(src) || src.length > 3_000_000) continue
        windows.push({ ...base, src, alt: clip(raw.alt, 300) })
      }
    }
  }
  return { notes, background: normalizeStrokes(canvas.background), drawings, edges: normalizeEdges(canvas.edges), texts, windows }
}

/** Clone one board state without sharing references. */
function cloneBoard(board) {
  return {
    version: board.version,
    updatedAt: board.updatedAt,
    entries: board.entries.map((entry) => ({ ...entry })),
    canvas: {
      notes: Object.fromEntries(Object.entries(board.canvas?.notes ?? {}).map(([id, layout]) => [id, { ...layout }])),
      background: (board.canvas?.background ?? []).map((stroke) => ({ ...stroke, points: stroke.points.map((point) => [...point]) })),
      drawings: Object.fromEntries(
        Object.entries(board.canvas?.drawings ?? {}).map(([id, strokes]) => [id, strokes.map((stroke) => ({ ...stroke, points: stroke.points.map((point) => [...point]) }))]),
      ),
      edges: (board.canvas?.edges ?? []).map((edge) => ({ ...edge, from: { ...edge.from }, to: { ...edge.to } })),
      texts: (board.canvas?.texts ?? []).map((text) => ({ ...text })),
      windows: (board.canvas?.windows ?? []).map((window) => ({
        ...window,
        ...(Array.isArray(window.rows) ? { rows: window.rows.map((row) => [...row]) } : {}),
      })),
    },
  }
}

export class NotesStore {
  /**
   * @param options - data directory, logger, clock and id factories.
   */
  constructor(options = {}) {
    this.dataDir = options.dataDir
    if (typeof this.dataDir !== 'string' || this.dataDir === '') throw new NotesError('缺少 notes 数据目录', 'notes/no-dir')
    this.file = path.join(this.dataDir, 'notes.json')
    this.historyDir = path.join(this.dataDir, 'notes-history')
    this.logger = options.logger
    this.now = options.now ?? (() => Date.now())
    this.maxHistory = Number.isSafeInteger(options.maxHistory) && options.maxHistory >= 10 ? options.maxHistory : MAX_HISTORY
    this.state = null
    this.opening = null
    this.queue = Promise.resolve()
  }

  /** @returns {number} current board version. */
  get version() {
    return this.state?.version ?? 0
  }

  /** Load the board once. */
  async open() {
    if (this.state) return this
    if (this.opening) return this.opening
    this.opening = (async () => {
      await fs.mkdir(this.dataDir, { recursive: true, mode: 0o700 })
      await fs.mkdir(this.historyDir, { recursive: true, mode: 0o700 })
      let loaded = null
      try {
        loaded = JSON.parse(await fs.readFile(this.file, 'utf8'))
      } catch (error) {
        if (error?.code !== 'ENOENT') throw new NotesError(`读取记录板失败：${error?.message ?? error}`, 'notes/read-failed')
      }
      const now = this.now()
      const entries = Array.isArray(loaded?.entries) ? loaded.entries.filter((entry) => entry && typeof entry === 'object').map((entry) => normalizeEntry(entry, now)) : []
      this.state = {
        version: Number.isSafeInteger(loaded?.version) && loaded.version >= 0 ? loaded.version : 0,
        updatedAt: Number.isFinite(loaded?.updatedAt) ? loaded.updatedAt : now,
        entries,
        canvas: normalizeCanvas(loaded?.canvas),
      }
      return this
    })().finally(() => {
      this.opening = null
    })
    return this.opening
  }

  /** @returns {Promise<{version:number,updatedAt:number,entries:object[]}>} cloned board. */
  async board() {
    await this.open()
    return cloneBoard(this.state)
  }

  /** One note by id (or undefined). */
  async get(id) {
    await this.open()
    return this.state.entries.find((entry) => entry.id === id)
  }

  /** Run one board mutation under the write queue and snapshot the result. */
  async mutate(mutator, what = '记录板操作') {
    const run = async () => {
      await this.open()
      const draft = cloneBoard(this.state)
      const result = await mutator(draft)
      draft.version = this.state.version + 1
      draft.updatedAt = this.now()
      await this.writeHistory(draft)
      this.state = draft
      await this.writeCurrent(draft)
      return { board: cloneBoard(draft), result }
    }
    const task = this.queue.then(run, run)
    this.queue = task.catch(() => {})
    const outcome = await task.catch((error) => {
      throw error instanceof NotesError ? error : new NotesError(`${what}失败：${error?.message ?? error}`, 'notes/mutate-failed')
    })
    return outcome
  }

  /** Create one note. */
  async create(input) {
    const now = this.now()
    const entry = normalizeEntry({ ...input, createdAt: now, updatedAt: now }, now)
    const outcome = await this.mutate((draft) => {
      draft.entries.push(entry)
      return { entry }
    }, '新建记录')
    return { entry: outcome.result.entry, board: outcome.board }
  }

  /** Update one note's title and/or body. */
  async update(id, patch) {
    const outcome = await this.mutate((draft) => {
      const entry = draft.entries.find((candidate) => candidate.id === id)
      if (!entry) throw new NotesError('记录不存在或已删除', 'notes/not-found')
      if (patch.title !== undefined) entry.title = clip(patch.title, TITLE_LIMIT).trim() || '未命名记录'
      if (patch.body !== undefined) entry.body = clip(patch.body, BODY_LIMIT)
      if (patch.kind !== undefined) entry.kind = patch.kind === 'doc' ? 'doc' : 'sticky'
      entry.updatedAt = this.now()
      return { entry }
    }, '更新记录')
    return { entry: outcome.result.entry, board: outcome.board }
  }

  /** Delete one note. */
  async remove(id) {
    const outcome = await this.mutate((draft) => {
      const index = draft.entries.findIndex((candidate) => candidate.id === id)
      if (index === -1) throw new NotesError('记录不存在或已删除', 'notes/not-found')
      const [entry] = draft.entries.splice(index, 1)
      delete draft.canvas.notes[entry.id]
      delete draft.canvas.drawings[entry.id]
      draft.canvas.edges = draft.canvas.edges.filter((edge) => edge.from.noteId !== entry.id && edge.to.noteId !== entry.id)
      return { entry }
    }, '删除记录')
    return { entry: outcome.result.entry, board: outcome.board }
  }

  /**
   * Persist the sticky-note canvas (positions, background drawings and per-note
   * drawings). Layout/drawing changes are board revisions too, so a rewind
   * restores the visual board along with the Markdown notes.
   */
  async updateCanvas(value) {
    const outcome = await this.mutate((draft) => {
      draft.canvas = normalizeCanvas(value)
      // Keep only drawings for notes that still exist.
      const ids = new Set(draft.entries.map((entry) => entry.id))
      for (const id of Object.keys(draft.canvas.drawings)) {
        if (!ids.has(id)) delete draft.canvas.drawings[id]
      }
      for (const id of Object.keys(draft.canvas.notes)) {
        if (!ids.has(id)) delete draft.canvas.notes[id]
      }
      draft.canvas.edges = draft.canvas.edges.filter((edge) => ids.has(edge.from.noteId) && ids.has(edge.to.noteId))
      return { canvas: draft.canvas }
    }, '更新便签板')
    return { board: outcome.board }
  }

  /**
   * Restore the board to one version. The restore itself becomes a new version,
   * so later rewinds can still point at older snapshots and the monotonic
   * version numbers never collide.
   * @returns {Promise<{restoredFrom:number,version:number,entries:number}|null>}
   */
  async restore(version) {
    await this.open()
    if (!Number.isSafeInteger(version) || version < 0) return null
    // Version 0 is the empty board a profile starts with; its snapshot is
    // implicit because the file is only written on the first mutation.
    let snapshot = { entries: [], canvas: emptyCanvas() }
    if (version > 0) {
      try {
        snapshot = JSON.parse(await fs.readFile(path.join(this.historyDir, `${version}.json`), 'utf8'))
      } catch {
        return null
      }
    }
    if (!Array.isArray(snapshot?.entries)) return null
    const outcome = await this.mutate((draft) => {
      draft.entries = snapshot.entries.filter((entry) => entry && typeof entry === 'object').map((entry) => normalizeEntry(entry, this.now()))
      draft.canvas = normalizeCanvas(snapshot.canvas)
      return { restoredFrom: version }
    }, '回溯记录板')
    return { restoredFrom: version, version: outcome.board.version, entries: outcome.board.entries.length }
  }

  /** Keep history bounded: referenced versions plus the newest unreferenced ones. */
  async pruneHistory(referenced, keep = 200) {
    await this.open()
    const keepVersions = new Set()
    for (const version of referenced ?? []) {
      if (Number.isSafeInteger(version) && version >= 0) keepVersions.add(version)
    }
    let names
    try {
      names = await fs.readdir(this.historyDir)
    } catch {
      return
    }
    const versions = names
      .map((name) => /^(\d+)\.json$/.exec(name)?.[1])
      .filter(Boolean)
      .map(Number)
      .sort((left, right) => right - left)
    const newestUnreferenced = []
    for (const version of versions) {
      if (keepVersions.has(version)) continue
      if (newestUnreferenced.length < Math.max(20, keep)) newestUnreferenced.push(version)
    }
    const drop = new Set(newestUnreferenced.slice(0, Math.max(0, newestUnreferenced.length - keep)))
    for (const version of drop) {
      if (keepVersions.has(version)) continue
      await fs.rm(path.join(this.historyDir, `${version}.json`), { force: true }).catch(() => {})
    }
  }

  /** Persist the current board atomically. */
  async writeCurrent(board) {
    await this.writeJson(this.file, board)
  }

  /** Persist one historical snapshot. */
  async writeHistory(board) {
    await this.writeJson(path.join(this.historyDir, `${board.version}.json`), board)
  }

  /** Write one JSON file atomically with private permissions. */
  async writeJson(file, value) {
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
    const temp = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
    await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
    await fs.rename(temp, file)
    await fs.chmod(file, 0o600).catch(() => {})
  }
}

export default { NotesStore, NotesError }
