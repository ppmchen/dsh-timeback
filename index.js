/**
 * Timeback — Host half.
 *
 * Records a workspace snapshot for every conversation turn, keeps the branch
 * tree, and rewinds a conversation and its files together: the conversation is
 * forked at the chosen turn (the append-only Session log is never rewritten)
 * while the work tree is restored from the snapshot captured at that turn.
 *
 * Adds:
 *  - the `timeback_*` model-facing tools,
 *  - `GET  /timeback/api/health` and `GET /timeback/api/tree`,
 *  - `POST /timeback/api/action` for the Web panel,
 *  - turn/event hooks that drive snapshot capture.
 */

import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { GitRunner } from './src/git-runner.js'
import { SnapshotStore } from './src/snapshots.js'
import { CheckpointRegistry } from './src/registry.js'
import { NotesStore } from './src/notes.js'
import { ConstraintsStore } from './src/constraints.js'
import { TimebackService, TimebackError } from './src/service.js'

export const name = 'timeback'
export const inject = ['webServer', 'subprocess', 'tools', 'sessionController']

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
}
const BODY_LIMIT = 2 * 1024 * 1024
const RENDER_LIMIT = 12_000

/** Plugin package version, used by the browser half to detect a stale bundle. */
const PLUGIN_VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
})()

/**
 * Resolve the snapshot/registry directory.
 * @param ctx - Host context used to locate the profile when the environment omits DSH_HOME.
 * @param configured - explicit `dataDir` configuration, when present.
 * @returns {string} absolute data directory.
 */
function resolveDataDir(ctx, configured) {
  if (typeof configured === 'string' && configured.trim() !== '') {
    const value = configured.trim()
    return path.resolve(value.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value)
  }
  if (process.env.DSH_HOME) return path.join(process.env.DSH_HOME, 'timeback')
  const profileDir = optionalService(ctx, 'profileContext')?.dir
  if (typeof profileDir === 'string' && profileDir !== '') {
    // <home>/profiles/<name> → keep snapshots beside the profiles directory,
    // so recreating the profile from a default template does not orphan them.
    const match = /^(.*)[\\/]profiles[\\/][^\\/]+$/.exec(profileDir)
    return path.join(match ? match[1] : profileDir, 'timeback')
  }
  return path.join(os.homedir(), '.dsh', 'timeback')
}

/** Resolve the effective plugin configuration. */
function resolveConfig(ctx, raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const dataDir = resolveDataDir(ctx, input.dataDir)
  const exclude = Array.isArray(input.exclude)
    ? input.exclude.filter((entry) => typeof entry === 'string' && entry.trim() !== '')
    : undefined
  return {
    dataDir,
    version: PLUGIN_VERSION,
    capture: normalizeCapture(input.capture),
    timeoutMs: Number.isSafeInteger(input.timeoutMs) && input.timeoutMs >= 1000 ? input.timeoutMs : 30_000,
    maxBytes: Number.isSafeInteger(input.maxBytes) && input.maxBytes >= 65_536 ? input.maxBytes : 8 * 1024 * 1024,
    maxCheckpoints: Number.isSafeInteger(input.maxCheckpoints) && input.maxCheckpoints >= 20 ? input.maxCheckpoints : 400,
    maxFiles: Number.isSafeInteger(input.maxFiles) && input.maxFiles >= 100 ? input.maxFiles : 20_000,
    probeTimeoutMs: Number.isSafeInteger(input.probeTimeoutMs) && input.probeTimeoutMs >= 1_000 ? input.probeTimeoutMs : 8_000,
    restoreDeletesExtra: input.restoreDeletesExtra !== false,
    routePath: normalizePath(input.routePath ?? '/timeback'),
    ...(exclude && exclude.length > 0 ? { exclude } : {}),
  }
}

/** Resolve the automatic-capture mode. */
function normalizeCapture(value) {
  if (value === 'off') return 'off'
  if (value === 'all' || value === 'turn') return 'all'
  return 'workspace'
}

/** Normalize an HTTP mount path. */
function normalizePath(value) {
  const withSlash = String(value).startsWith('/') ? String(value) : `/${String(value)}`
  return withSlash.length > 1 && withSlash.endsWith('/') ? withSlash.slice(0, -1) : withSlash
}

/** Best-effort access to an optional Host service. */
function optionalService(ctx, serviceName) {
  try {
    return ctx.get(serviceName) ?? null
  } catch {
    return null
  }
}

/** Write one JSON response. */
function writeJson(res, status, value, req) {
  const body = JSON.stringify(value)
  res.statusCode = status
  for (const [key, header] of Object.entries(JSON_HEADERS)) res.setHeader(key, header)
  res.setHeader('content-length', Buffer.byteLength(body))
  if (req?.method === 'HEAD') {
    res.end()
    return
  }
  res.end(body)
}

/** Apply the Web Connection origin trust policy when the service is composed. */
function requestRejection(ctx, req) {
  const connection = optionalService(ctx, 'connection')
  if (!connection?.requestRejection) return 0
  try {
    return connection.requestRejection({ headers: req.headers }) || 0
  } catch {
    return 0
  }
}

/** Browser-session credential admission on top of the origin check. */
function requestAdmission(ctx, req) {
  const connection = optionalService(ctx, 'connection')
  if (!connection?.admit) return 0
  try {
    const admission = connection.admit({ headers: req.headers })
    return admission && typeof admission === 'object' && 'rejection' in admission ? admission.rejection : 0
  } catch {
    return 0
  }
}

/** Parse a bounded JSON request body. */
async function readJsonBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > BODY_LIMIT) throw new TimebackError('请求体过大', 'timeback/body-too-large')
    chunks.push(chunk)
  }
  if (total === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new TimebackError('请求体不是合法 JSON', 'timeback/body-invalid')
  }
}

/** Strip non-JSON values (undefined object members) from a tool result. */
function toLossless(value) {
  try {
    return JSON.parse(JSON.stringify(value))
  } catch {
    return value
  }
}

/** Render a JSON tool result as bounded text. */
function renderValue(value) {
  let text
  try {
    text = JSON.stringify(value, null, 2)
  } catch {
    text = String(value)
  }
  return [{ type: 'text', text: text.length <= RENDER_LIMIT ? text : `${text.slice(0, RENDER_LIMIT)}\n…（已截断）` }]
}

/** Build one model-facing tool definition. */
function tool(name, description, properties, required, execute) {
  return {
    name,
    description,
    parameters: { type: 'object', properties, required, additionalProperties: false },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => renderValue(value) },
    async execute(args, exec) {
      try {
        return toLossless(await execute(args, exec))
      } catch (error) {
        if (error instanceof TimebackError) return { ok: false, code: error.code, error: error.message }
        throw error
      }
    },
  }
}

/**
 * Host plugin entry point.
 * @param ctx - Host context.
 * @param rawConfig - row configuration from the bundle patch.
 */
export function apply(ctx, rawConfig) {
  const config = resolveConfig(ctx, rawConfig)
  const logger = ctx.logger ?? console
  const lifetime = new AbortController()
  ctx.effect(() => () => lifetime.abort(), 'timeback: plugin lifetime')

  const runner = new GitRunner(ctx.subprocess, {
    timeoutMs: config.timeoutMs,
    maxBytes: config.maxBytes,
    lifetime,
    logger,
  })
  const protectedPaths = [config.dataDir]
  if (process.env.DSH_HOME) protectedPaths.push(process.env.DSH_HOME)
  const profileDir = optionalService(ctx, 'profileContext')?.dir
  if (typeof profileDir === 'string' && profileDir !== '') protectedPaths.push(profileDir)
  const store = new SnapshotStore({
    dataDir: config.dataDir,
    runner,
    exclude: config.exclude,
    logger,
    protectedPaths,
    maxFiles: config.maxFiles,
    probeTimeoutMs: config.probeTimeoutMs,
  })
  const notes = new NotesStore({ dataDir: config.dataDir, logger })
  const constraints = new ConstraintsStore({ dataDir: config.dataDir, logger })
  const registry = new CheckpointRegistry({
    dataDir: config.dataDir,
    maxCheckpoints: config.maxCheckpoints,
    logger,
    onDrop: (sessionId, dropped) => store.dropCheckpointRefs(sessionId, dropped.map((checkpoint) => checkpoint.id)),
  })
  const service = new TimebackService({
    ctx,
    config,
    store,
    registry,
    notes,
    constraints,
    logger,
    lifetime,
    sessionController: ctx.sessionController,
    workingDirectory: optionalService(ctx, 'workingDirectory'),
    sessions: optionalService(ctx, 'sessions'),
    sessionTitle: optionalService(ctx, 'sessionTitle'),
    workspaceRegistry: optionalService(ctx, 'workspaceRegistry'),
  })
  service.start().catch((error) => logger.warn?.(`timeback: initialization failed: ${error?.message ?? error}`))

  /* ---------------------------------------------------------------- */
  /* workspace constraints injection                                   */
  /* ---------------------------------------------------------------- */
  // One synthetic user-context message per turn carries the active workspace
  // constraints. agent/pre-step is the logged/context extension point; the
  // decision's messages are admitted into the step.
  const injectedWorkspaceConstraints = new Map()
  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    try {
      payload.signal?.throwIfAborted?.()
      const liveSession = payload.agent?.session
      const cwd = service.cwdOf(liveSession)
      const sessionId = liveSession?.id ? String(liveSession.id) : null
      const active = await service.activeConstraintsForSession(sessionId, cwd)
      if (active.workspace.length === 0 && active.session.length === 0) return decision
      const signature = [
        ...active.workspace.map((entry) => `workspace:${entry.id}:${entry.updatedAt}`),
        ...active.session.map((entry) => `session:${entry.id}:${entry.updatedAt}`),
      ].join('\n')
      const agentKey = sessionId
      const previous = agentKey ? injectedWorkspaceConstraints.get(agentKey) : undefined
      if (previous && previous.turn === payload.turn && previous.signature === signature) return decision
      if (agentKey) injectedWorkspaceConstraints.set(agentKey, { turn: payload.turn, signature })
      const lines = ['约束（来自 timeback 设置，必须遵守）：']
      if (cwd) lines.push(`工作区：${cwd}`)
      if (active.workspace.length > 0) {
        lines.push('工作区约束（适用于该工作区所有会话）：')
        lines.push(...active.workspace.map((entry, index) => `${index + 1}. ${entry.text}`))
      }
      if (active.session.length > 0) {
        lines.push('本会话约束（仅适用于当前会话）：')
        lines.push(...active.session.map((entry, index) => `${index + 1}. ${entry.text}`))
      }
      const text = lines.join('\n')
      return {
        ...decision,
        messages: [
          ...decision.messages,
          {
            id: `msg-${randomUUID()}`,
            role: 'user',
            content: [{ type: 'text', text }],
            source: {
              kind: 'timeback-constraints',
              form: 'instructions',
              ...(cwd ? { workspace: cwd } : {}),
              ...(sessionId ? { sessionId } : {}),
            },
          },
        ],
      }
    } catch (error) {
      logger.warn?.(`timeback: constraint injection failed: ${error?.message ?? error}`)
      return decision
    }
  })

  /* ---------------------------------------------------------------- */
  /* capture hooks                                                     */
  /* ---------------------------------------------------------------- */
  if (config.capture !== 'off') {
    ctx.on('session/event', (session, event) => {
      if (!event || !session) return
      if (event.type === 'turn/start') service.onTurnStart(session, event.data?.turn)
      else if (event.type === 'user/message') service.onUserMessage(session, event)
      else if (event.type === 'turn/end') service.onTurnEnd(session, event.data?.turn, event.seq)
    })
    ctx.on('agent/turn-stopping', async (payload) => {
      const session = payload?.agent?.session
      if (session) await service.onTurnStopping(session, payload.turn)
    })
    ctx.on('tools/pre-execute', async (exec, next) => {
      await service.gateTool(exec)
      return next()
    })
  }
  ctx.on('session/disposed', (session) => {
    if (session?.id) injectedWorkspaceConstraints.delete(String(session.id))
    service.onSessionDisposed(session)
  })

  /* ---------------------------------------------------------------- */
  /* HTTP routes for the Web panel                                     */
  /* ---------------------------------------------------------------- */
  const actionRoutes = new Set([
    'rewind',
    'restore-files',
    'checkpoint',
    'status',
    'set-workspace',
    'set-workspace-paths',
    'workspace-tree',
    'workspaces',
    'prune',
    'notes-list',
    'note-save',
    'note-delete',
    'card-note',
    'board-canvas',
    'constraint-add',
    'constraint-update',
    'constraint-delete',
  ])
  const handler = async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      const method = req.method || 'GET'
      const rejection = requestRejection(ctx, req)
      if (rejection) {
        writeJson(res, rejection, { ok: false, code: 'timeback/untrusted', error: '请求来源不受信任' }, req)
        return
      }
      const admission = requestAdmission(ctx, req)
      if (admission) {
        writeJson(res, admission, { ok: false, code: 'timeback/unauthenticated', error: '浏览器会话未认证' }, req)
        return
      }
      const pathname = url.pathname
      if (method === 'GET' || method === 'HEAD') {
        if (pathname === `${config.routePath}/api/health`) {
          writeJson(res, 200, await service.status(), req)
          return
        }
        if (pathname === `${config.routePath}/api/notes`) {
          const sessionId = url.searchParams.get('session') ?? undefined
          const cwd = url.searchParams.get('cwd') ?? undefined
          writeJson(res, 200, { ok: true, board: await service.board({ sessionId, cwd }) }, req)
          return
        }
        if (pathname === `${config.routePath}/api/tree`) {
          const sessionId = url.searchParams.get('session')
          if (!sessionId) throw new TimebackError('缺少 session 参数', 'timeback/session-required')
          const includeFiles = url.searchParams.get('files') === '1'
          writeJson(res, 200, await service.tree({ sessionId, includeFiles }), req)
          return
        }
        writeJson(res, 404, { ok: false, code: 'timeback/not-found', error: `未知路由 ${pathname}` }, req)
        return
      }
      if (method !== 'POST' || pathname !== `${config.routePath}/api/action`) {
        writeJson(res, 405, { ok: false, code: 'timeback/method', error: '不支持的请求方法或路由' }, req)
        return
      }
      const body = await readJsonBody(req)
      const action = typeof body.action === 'string' ? body.action : ''
      if (!actionRoutes.has(action)) throw new TimebackError(`未知操作：${action}`, 'timeback/action-unknown')
      if (action === 'status') {
        writeJson(res, 200, await service.status(), req)
        return
      }
      if (action === 'workspaces') {
        writeJson(
          res,
          200,
          {
            ok: true,
            ...(await service.listWorkspaces({
              sessionId: typeof body.sessionId === 'string' && body.sessionId !== '' ? body.sessionId : undefined,
              cwd: typeof body.cwd === 'string' && body.cwd !== '' ? body.cwd : undefined,
            })),
          },
          req,
        )
        return
      }
      if (action === 'set-workspace') {
        writeJson(
          res,
          200,
          {
            ok: true,
            ...(await service.setWorkspace({
              sessionId: typeof body.sessionId === 'string' && body.sessionId !== '' ? body.sessionId : undefined,
              cwd: typeof body.cwd === 'string' && body.cwd !== '' ? body.cwd : undefined,
              enabled: body.enabled !== false,
            })),
          },
          req,
        )
        return
      }
      if (action === 'workspace-tree') {
        writeJson(
          res,
          200,
          await service.listWorkspaceTree({
            sessionId: typeof body.sessionId === 'string' && body.sessionId !== '' ? body.sessionId : undefined,
            cwd: typeof body.cwd === 'string' && body.cwd !== '' ? body.cwd : undefined,
          }),
          req,
        )
        return
      }
      if (action === 'set-workspace-paths') {
        writeJson(
          res,
          200,
          {
            ok: true,
            ...(await service.setWorkspacePaths({
              sessionId: typeof body.sessionId === 'string' && body.sessionId !== '' ? body.sessionId : undefined,
              cwd: typeof body.cwd === 'string' && body.cwd !== '' ? body.cwd : undefined,
              excludePaths: Array.isArray(body.excludePaths) ? body.excludePaths : [],
            })),
          },
          req,
        )
        return
      }
      if (action === 'board-canvas') {
        writeJson(
          res,
          200,
          await service.saveBoardCanvas(body.canvas ?? {}, {
            sessionId: typeof body.sessionId === 'string' && body.sessionId !== '' ? body.sessionId : undefined,
            cwd: typeof body.cwd === 'string' && body.cwd !== '' ? body.cwd : undefined,
          }),
          req,
        )
        return
      }
      if (action === 'notes-list') {
        writeJson(
          res,
          200,
          {
            ok: true,
            board: await service.board({
              sessionId: typeof body.sessionId === 'string' && body.sessionId !== '' ? body.sessionId : undefined,
              cwd: typeof body.cwd === 'string' && body.cwd !== '' ? body.cwd : undefined,
            }),
          },
          req,
        )
        return
      }
      if (action === 'note-save') {
        writeJson(
          res,
          200,
          await service.saveBoardNote(
            {
              id: typeof body.id === 'string' ? body.id : undefined,
              title: typeof body.title === 'string' ? body.title : '',
              body: typeof body.body === 'string' ? body.body : '',
              kind: body.kind === 'doc' ? 'doc' : undefined,
              sessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
              cwd: typeof body.cwd === 'string' ? body.cwd : undefined,
            },
            'user',
          ),
          req,
        )
        return
      }
      if (action === 'note-delete') {
        writeJson(
          res,
          200,
          await service.deleteBoardNote(typeof body.id === 'string' ? body.id : '', {
            sessionId: typeof body.sessionId === 'string' && body.sessionId !== '' ? body.sessionId : undefined,
            cwd: typeof body.cwd === 'string' && body.cwd !== '' ? body.cwd : undefined,
          }),
          req,
        )
        return
      }
      if (action === 'constraint-add') {
        writeJson(
          res,
          200,
          {
            ok: true,
            ...(await service.addConstraint({
              sessionId: typeof body.sessionId === 'string' && body.sessionId !== '' ? body.sessionId : undefined,
              cwd: typeof body.cwd === 'string' && body.cwd !== '' ? body.cwd : undefined,
              text: typeof body.text === 'string' ? body.text : '',
              scope: body.scope === 'session' ? 'session' : 'workspace',
            })),
          },
          req,
        )
        return
      }
      if (action === 'constraint-update') {
        writeJson(
          res,
          200,
          {
            ok: true,
            ...(await service.updateConstraint({
              sessionId: typeof body.sessionId === 'string' && body.sessionId !== '' ? body.sessionId : undefined,
              cwd: typeof body.cwd === 'string' && body.cwd !== '' ? body.cwd : undefined,
              id: typeof body.id === 'string' ? body.id : '',
              text: typeof body.text === 'string' ? body.text : '',
              scope: body.scope === 'session' ? 'session' : 'workspace',
            })),
          },
          req,
        )
        return
      }
      if (action === 'constraint-delete') {
        writeJson(
          res,
          200,
          {
            ok: true,
            ...(await service.deleteConstraint({
              sessionId: typeof body.sessionId === 'string' && body.sessionId !== '' ? body.sessionId : undefined,
              cwd: typeof body.cwd === 'string' && body.cwd !== '' ? body.cwd : undefined,
              id: typeof body.id === 'string' ? body.id : '',
              scope: body.scope === 'session' ? 'session' : 'workspace',
            })),
          },
          req,
        )
        return
      }
      if (action === 'card-note') {
        writeJson(
          res,
          200,
          await service.saveCardNote({
            sessionId: typeof body.sessionId === 'string' ? body.sessionId : '',
            checkpointId: typeof body.checkpointId === 'string' ? body.checkpointId : undefined,
            note: typeof body.note === 'string' ? body.note : '',
          }),
          req,
        )
        return
      }
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      if (action === 'checkpoint') {
        if (!sessionId) throw new TimebackError('缺少 sessionId', 'timeback/session-required')
        const label = typeof body.label === 'string' && body.label.trim() !== '' ? body.label.trim().slice(0, 120) : '手动检查点'
        writeJson(res, 200, { ok: true, ...(await service.createCheckpoint({ sessionId, label })) }, req)
        return
      }
      const checkpointId = typeof body.checkpointId === 'string' ? body.checkpointId : ''
      if (!checkpointId) throw new TimebackError('缺少 checkpointId', 'timeback/checkpoint-required')
      if (action === 'prune') {
        writeJson(
          res,
          200,
          await service.prune({
            sessionId: sessionId || undefined,
            checkpointId,
            mode: body.mode === 'branch-only' ? 'branch-only' : 'branch-and-files',
            childSessionId: typeof body.childSessionId === 'string' && body.childSessionId !== '' ? body.childSessionId : undefined,
          }),
          req,
        )
        return
      }
      const mode = action === 'restore-files' ? 'files-only' : body.mode === 'branch-only' ? 'branch-only' : 'branch-and-files'
      writeJson(
        res,
        200,
        await service.rewind({
          sessionId: sessionId || undefined,
          checkpointId,
          mode,
          ...(typeof body.name === 'string' && body.name.trim() !== '' ? { name: body.name.trim().slice(0, 120) } : {}),
        }),
        req,
      )
    } catch (error) {
      const status = error instanceof TimebackError ? 400 : 500
      const payload = {
        ok: false,
        code: error?.code ?? 'timeback/internal',
        error: error?.message ? String(error.message) : String(error),
        ...(error instanceof TimebackError ? { details: error.details } : {}),
      }
      if (status === 500) logger.warn?.(`timeback: request failed: ${payload.error}`)
      writeJson(res, status, payload, req)
    }
  }
  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: config.routePath, handler }),
    'timeback: browser routes',
  )

  /* ---------------------------------------------------------------- */
  /* model-facing tools                                                */
  /* ---------------------------------------------------------------- */
  const disposers = []
  const sessionIdParam = { type: 'string', description: '会话 id；省略时使用当前会话' }
  const resolveSessionId = (args, exec) => {
    const sessionId = typeof args.sessionId === 'string' && args.sessionId !== '' ? args.sessionId : exec?.agent?.session?.id
    if (!sessionId) throw new TimebackError('当前没有可用的会话', 'timeback/session-required')
    return String(sessionId)
  }
  disposers.push(
    ctx.tools.register(
      tool(
        'timeback_tree',
        '列出当前会话的 timeback 分支树和检查点。只有用户在工作区里手动开启记录后，每个回合才会有开始前/结束后的文件快照；返回值里的 workspace 说明当前工作区是否开启。可用 timeback_rewind 回到某个检查点。',
        {
          sessionId: sessionIdParam,
          includeFiles: { type: 'boolean', description: '是否包含每个检查点的变更文件路径列表' },
        },
        [],
        async (args, exec) => service.tree({ sessionId: resolveSessionId(args, exec), includeFiles: args.includeFiles === true }),
      ),
    ),
  )
  disposers.push(
    ctx.tools.register(
      tool(
        'timeback_checkpoint',
        '为当前会话立即创建一个手动检查点（对话位置 + 工作区文件快照）。之后可用 timeback_rewind 回到这里。',
        { label: { type: 'string', description: '检查点标签，省略时使用本地化的默认标签' }, sessionId: sessionIdParam },
        [],
        async (args, exec) =>
          service.createCheckpoint({ sessionId: resolveSessionId(args, exec), label: args.label }),
      ),
    ),
  )
  disposers.push(
    ctx.tools.register(
      tool(
        'timeback_note',
        '在时间回溯的 Markdown 记录板上读写记录。记录板按工作区隔离：不同工作区/目录各有自己的记录板，同一工作区的所有会话共享；回溯到某个检查点时，记录板也会一起恢复到该检查点时的状态。action=list 查看；create 新建（title/body，body 为 Markdown）；update 修改（id/title/body）；delete 删除（id）。用户让你记录笔记、决策、进展或结论时使用它。',
        {
          action: { type: 'string', enum: ['list', 'create', 'update', 'delete'], description: 'list/create/update/delete' },
          id: { type: 'string', description: 'update/delete 的记录 id（nt-…）' },
          title: { type: 'string', description: '记录标题（create/update，可选）' },
          body: { type: 'string', description: '记录正文，Markdown 文本' },
          kind: { type: 'string', enum: ['sticky', 'doc'], description: 'create 时可选：sticky 便签（默认）或 doc 完整 Markdown 文档页' },
          sessionId: sessionIdParam,
        },
        ['action'],
        async (args, exec) => {
          const toolSessionId = typeof args.sessionId === 'string' && args.sessionId !== '' ? args.sessionId : exec?.agent?.session?.id
          if (args.action === 'list') {
            return { ok: true, ...(await service.board({ sessionId: toolSessionId })), sessionId: toolSessionId ?? null }
          }
          if (args.action === 'create') {
            return service.saveBoardNote({ title: args.title, body: args.body, kind: args.kind === 'doc' ? 'doc' : 'sticky', sessionId: toolSessionId }, 'agent')
          }
          if (args.action === 'update') return service.saveBoardNote({ id: args.id, title: args.title, body: args.body, sessionId: toolSessionId }, 'agent')
          if (args.action === 'delete') return service.deleteBoardNote(String(args.id ?? ''), { sessionId: toolSessionId })
          throw new TimebackError(`未知操作：${String(args.action)}`, 'timeback/action-unknown')
        },
      ),
    ),
  )
  disposers.push(
    ctx.tools.register(
      tool(
        'timeback_rewind',
        '回到某个 timeback 检查点：在检查点的对话位置创建一个新分支会话，并把工作区文件恢复到该检查点。原会话与历史不会被删除，必要时可用返回的 childSessionId 切到新分支；注意工具调用不会自动切换当前会话。',
        {
          checkpointId: { type: 'string', description: 'timeback_tree 返回的检查点 id（cp-…）' },
          mode: {
            type: 'string',
            enum: ['branch-and-files', 'branch-only', 'files-only'],
            description: 'branch-and-files：分支并恢复文件（默认）；branch-only：只分支；files-only：只恢复文件、不新建会话',
          },
          name: { type: 'string', description: '分支会话的名称；省略时使用自动生成的名称' },
          sessionId: sessionIdParam,
        },
        ['checkpointId'],
        async (args, exec) =>
          service.rewind({
            sessionId: resolveSessionId(args, exec),
            checkpointId: String(args.checkpointId),
            mode: args.mode,
            ...(typeof args.name === 'string' && args.name.trim() !== '' ? { name: args.name.trim().slice(0, 120) } : {}),
          }),
      ),
    ),
  )
  disposers.push(
    ctx.tools.register(
      tool(
        'timeback_workspace',
        '查看或修改 timeback 的工作区记录开关。默认所有工作区都不记录；只有显式开启过的工作区目录（含其子目录）才会在每回合保存文件快照；子目录可以单独关闭以覆盖父目录的继承。只有用户明确要求开启/关闭时才调用 enable/disable，不要自行开启记录。',
        {
          action: { type: 'string', enum: ['list', 'enable', 'disable'], description: 'list 查看状态；enable/disable 修改记录开关' },
          cwd: { type: 'string', description: '工作区目录（绝对路径）；省略时使用当前会话的工作目录' },
          sessionId: sessionIdParam,
        },
        ['action'],
        async (args, exec) => {
          const sessionId = typeof args.sessionId === 'string' && args.sessionId !== '' ? args.sessionId : exec?.agent?.session?.id
          const explicitCwd = typeof args.cwd === 'string' && args.cwd !== ''
          const input = explicitCwd
            ? { cwd: args.cwd }
            : sessionId
              ? { sessionId: String(sessionId) }
              : {}
          if (args.action === 'list') return { ok: true, ...(await service.listWorkspaces(input)) }
          if (args.action === 'enable' || args.action === 'disable') {
            return { ok: true, ...(await service.setWorkspace({ ...input, enabled: args.action === 'enable' })) }
          }
          throw new TimebackError(`未知操作：${String(args.action)}`, 'timeback/action-unknown')
        },
      ),
    ),
  )
  ctx.effect(() => () => {
    for (const dispose of disposers) {
      try {
        dispose?.()
      } catch {
        // Already disposed by the owning context.
      }
    }
  }, 'timeback: tools')
}

export default { name, inject, apply }
