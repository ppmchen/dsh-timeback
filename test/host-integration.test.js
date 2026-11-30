/**
 * Integration test for the Host plugin: mounts `apply()` on a fake Host
 * context, drives real turn events, then exercises capture, the HTTP routes,
 * the model tools, file restore and conversation branching against a temporary
 * workspace.
 */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { apply } from '../index.js'
import { FakeSubprocess } from './fake-subprocess.js'

let root
let workspaceDir
let dataDir
let ctx
let service
let handlers
let tools
let routes
let session
let childSession

/** Build a fake Session object with the fields timeback reads. */
function makeSession(id, cwd) {
  return {
    id,
    header: { cwd, origin: undefined, delegationDepth: 0 },
    seq: 0,
  }
}

/** Poll until a predicate holds or the deadline passes. */
async function waitFor(predicate, timeoutMs = 5_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await predicate()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('waitFor timed out')
}

/** Build a fake request carrying an optional JSON body. */
function request(method, url, body) {
  return {
    method,
    url,
    headers: {},
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(JSON.stringify(body))
    },
  }
}

/** Build a fake response capturing the written JSON. */
function response() {
  return {
    statusCode: 0,
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value
    },
    end(body) {
      this.body = body ?? ''
    },
  }
}

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'timeback-host-'))
  workspaceDir = path.join(root, 'ws')
  dataDir = path.join(root, 'data')
  await fs.mkdir(path.join(workspaceDir, 'src'), { recursive: true })
  await fs.writeFile(path.join(workspaceDir, 'src', 'app.js'), 'v1\n')
  await fs.writeFile(path.join(workspaceDir, 'README.md'), 'readme\n')

  handlers = new Map()
  tools = new Map()
  routes = []
  session = makeSession('session-test', workspaceDir)
  childSession = makeSession('session-child', workspaceDir)
  const sessions = new Map([
    ['session-test', session],
    ['session-child', childSession],
  ])

  ctx = {
    logger: { info() {}, warn() {} },
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, [])
      handlers.get(name).push(fn)
      return () => {}
    },
    effect(fn) {
      const dispose = fn()
      return () => {
        if (typeof dispose === 'function') dispose()
      }
    },
    get(name) {
      if (name === 'sessions') {
        return { get: (id) => sessions.get(String(id)) }
      }
      if (name === 'workingDirectory') return null
      throw new Error(`no service ${name}`)
    },
    tools: {
      register(definition) {
        tools.set(definition.name, definition)
        return () => {}
      },
    },
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    subprocess: new FakeSubprocess(),
    sessionController: {
      async fork(request) {
        return { sessionId: 'session-child' }
      },
      async list() {
        return {
          items: [
            { sessionId: 'session-test', running: false, cwd: workspaceDir },
            { sessionId: 'session-child', running: false, cwd: workspaceDir },
          ],
        }
      },
    },
  }

  apply(ctx, { dataDir, timeoutMs: 20_000, capture: 'all' })
  await new Promise((resolve) => setTimeout(resolve, 100))
  // The plugin closure is not exported; reach the service through its tools.
  service = { tools }
})

after(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

test('a turn records before/after checkpoints with file changes', async () => {
  for (const handler of handlers.get('session/event') ?? []) {
    handler(session, { type: 'turn/start', seq: 0, data: { turn: 1 } })
  }
  await new Promise((resolve) => setTimeout(resolve, 30))
  for (const handler of handlers.get('session/event') ?? []) {
    handler(session, {
      type: 'user/message',
      seq: 1,
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'fix the login flow' }] },
    })
  }
  await fs.writeFile(path.join(workspaceDir, 'src', 'app.js'), 'v2\n')
  await fs.writeFile(path.join(workspaceDir, 'src', 'new.js'), 'new\n')
  await fs.rm(path.join(workspaceDir, 'README.md'))
  for (const handler of handlers.get('agent/turn-stopping') ?? []) {
    await handler({ agent: { session }, turn: 1 })
  }
  for (const handler of handlers.get('session/event') ?? []) {
    handler(session, { type: 'turn/end', seq: 9, data: { turn: 1 } })
  }

  const registryFile = path.join(dataDir, 'index.json')
  const record = await waitFor(async () => {
    const state = JSON.parse(await fs.readFile(registryFile, 'utf8'))
    const entry = state.sessions['session-test']
    return entry?.checkpoints?.some((checkpoint) => checkpoint.phase === 'after') ? entry : undefined
  })
  const before = record.checkpoints.find((checkpoint) => checkpoint.phase === 'before')
  const after = record.checkpoints.find((checkpoint) => checkpoint.phase === 'after')
  assert.ok(before?.snapshot?.tree)
  assert.ok(after?.snapshot?.tree)
  assert.equal(after.seq, 9)
  assert.equal(after.prompt, 'fix the login flow')
  assert.ok(after.files.total >= 3)
  assert.ok(after.files.added.includes('src/new.js'))
  assert.ok(after.files.deleted.includes('README.md'))
  assert.ok(after.files.modified.includes('src/app.js'))
})

test('the model tools are registered and timeback_tree returns checkpoints', async () => {
  assert.deepEqual([...tools.keys()].sort(), ['timeback_checkpoint', 'timeback_rewind', 'timeback_tree', 'timeback_workspace'])
  const tree = await tools.get('timeback_tree').execute({}, { agent: { session } })
  assert.equal(tree.ok, true)
  assert.equal(tree.currentSessionId, 'session-test')
  assert.equal(tree.workspace.mode, 'all')
  assert.equal(tree.workspace.enabled, true)
  const node = tree.sessions.find((entry) => entry.sessionId === 'session-test')
  assert.equal(node.isCurrent, true)
  assert.ok(node.checkpoints.length >= 2)
  assert.equal(node.checkpoints.find((checkpoint) => checkpoint.phase === 'after').files.added, 1)
})

test('HTTP routes expose health, tree and action endpoints', async () => {
  const route = routes.find((entry) => entry.kind === 'prefix' && entry.path === '/timeback')
  assert.ok(route)
  const healthRes = response()
  await route.handler(request('GET', '/timeback/api/health'), healthRes)
  assert.equal(healthRes.statusCode, 200)
  assert.equal(JSON.parse(healthRes.body).git, true)

  const treeRes = response()
  await route.handler(request('GET', '/timeback/api/tree?session=session-test'), treeRes)
  assert.equal(treeRes.statusCode, 200)
  assert.equal(JSON.parse(treeRes.body).currentSessionId, 'session-test')

  const unknownRes = response()
  await route.handler(request('GET', '/timeback/api/nope'), unknownRes)
  assert.equal(unknownRes.statusCode, 404)
})

test('files-only rewind restores the before-turn snapshot', async () => {
  const state = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  const before = state.sessions['session-test'].checkpoints.find((checkpoint) => checkpoint.phase === 'before')
  const result = await tools.get('timeback_rewind').execute({ checkpointId: before.id, mode: 'files-only' }, { agent: { session } })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.mode, 'files-only')
  assert.equal(result.childSessionId, null)
  assert.equal(await fs.readFile(path.join(workspaceDir, 'src', 'app.js'), 'utf8'), 'v1\n')
  assert.equal(await fs.readFile(path.join(workspaceDir, 'README.md'), 'utf8'), 'readme\n')
  await assert.rejects(fs.stat(path.join(workspaceDir, 'src', 'new.js')), { code: 'ENOENT' })
  // The safety snapshot was recorded before the restore.
  const updated = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  assert.ok(updated.sessions['session-test'].checkpoints.some((checkpoint) => checkpoint.phase === 'safety'))
})

test('branch-and-files rewind forks the Session at the after-turn checkpoint and restores files', async () => {
  const state = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  const after = state.sessions['session-test'].checkpoints.find((checkpoint) => checkpoint.phase === 'after')
  const result = await tools.get('timeback_rewind').execute({ checkpointId: after.id }, { agent: { session } })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(result.childSessionId, 'session-child')
  assert.equal(await fs.readFile(path.join(workspaceDir, 'src', 'app.js'), 'utf8'), 'v2\n')
  assert.equal(await fs.readFile(path.join(workspaceDir, 'src', 'new.js'), 'utf8'), 'new\n')
  await assert.rejects(fs.stat(path.join(workspaceDir, 'README.md')), { code: 'ENOENT' })

  const updated = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  const child = updated.sessions['session-child']
  assert.equal(child.parentSessionId, 'session-test')
  assert.equal(child.forkAtSeq, 9)
  assert.ok(child.checkpoints.some((checkpoint) => checkpoint.phase === 'inherited'))

  const tree = await tools.get('timeback_tree').execute({ sessionId: 'session-child' }, { agent: { session: childSession } })
  assert.equal(tree.rootSessionId, 'session-test')
  assert.equal(tree.sessions.length, 2)
  assert.equal(tree.sessions[1].parentSessionId, 'session-test')
  assert.equal(tree.sessions[1].isCurrent, true)
})

test('checkpoint action through the HTTP route creates a manual checkpoint', async () => {
  session.seq = 10
  const route = routes.find((entry) => entry.kind === 'prefix' && entry.path === '/timeback')
  const res = response()
  await route.handler(request('POST', '/timeback/api/action', { action: 'checkpoint', sessionId: 'session-test', label: 'e2e' }), res)
  assert.equal(res.statusCode, 200)
  const body = JSON.parse(res.body)
  assert.equal(body.ok, true, JSON.stringify(body))
  assert.equal(body.checkpoint.phase, 'manual')
  assert.equal(body.checkpoint.label, 'e2e')
})
