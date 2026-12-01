/**
 * Opt-in workspace recording: by default nothing is snapshotted until the user
 * enables the workspace through the panel action, and disabling it stops new
 * checkpoints while keeping existing ones.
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
let handlers
let routes
let session

/** Poll until a predicate holds or the deadline passes. */
async function waitFor(predicate, timeoutMs = 20_000) {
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

/** Call one registered Host route. */
async function call(method, url, body) {
  const route = routes.find((entry) => entry.kind === 'prefix' && entry.path === '/timeback')
  const res = response()
  await route.handler(request(method, url, body), res)
  let parsed
  try {
    parsed = JSON.parse(res.body)
  } catch {
    parsed = res.body
  }
  return { status: res.statusCode, body: parsed }
}

/** Fire one turn through all capture hooks and wait for its checkpoint write. */
async function runTurn(turn, fileName, content) {
  const startedSeq = turn * 100
  for (const handler of handlers.get('session/event') ?? []) {
    handler(session, { type: 'turn/start', seq: startedSeq, data: { turn } })
  }
  for (const handler of handlers.get('session/event') ?? []) {
    handler(session, {
      type: 'user/message',
      seq: startedSeq + 1,
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: `turn ${turn}` }] },
    })
  }
  // Real turns mutate files through tools, which wait for the baseline
  // snapshot before the tool body runs; emulate that gate.
  for (const handler of handlers.get('tools/pre-execute') ?? []) {
    await handler({ agent: { session } }, async () => undefined)
  }
  if (fileName) await fs.writeFile(path.join(workspaceDir, fileName), content)
  for (const handler of handlers.get('agent/turn-stopping') ?? []) {
    await handler({ agent: { session }, turn })
  }
  for (const handler of handlers.get('session/event') ?? []) {
    handler(session, { type: 'turn/end', seq: startedSeq + 2, data: { turn } })
  }
}

/** Read the registry document, if it exists. */
async function readRegistry() {
  try {
    return JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  } catch {
    return undefined
  }
}

/** Checkpoint count of the test session in the registry. */
async function checkpointCount() {
  const registry = await readRegistry()
  return registry?.sessions?.['session-optin']?.checkpoints?.length ?? 0
}

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'timeback-optin-'))
  workspaceDir = path.join(root, 'ws')
  dataDir = path.join(root, 'data')
  await fs.mkdir(workspaceDir, { recursive: true })
  await fs.writeFile(path.join(workspaceDir, 'a.txt'), 'v1\n')

  handlers = new Map()
  routes = []
  session = { id: 'session-optin', header: { cwd: workspaceDir, origin: undefined, delegationDepth: 0 }, seq: 0 }
  const sessions = new Map([['session-optin', session]])
  const ctx = {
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
      if (name === 'sessions') return { get: (id) => sessions.get(String(id)) }
      if (name === 'workingDirectory') return null
      throw new Error(`no service ${name}`)
    },
    tools: { register: () => () => {} },
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
    subprocess: new FakeSubprocess(),
    sessionController: {
      async fork() {
        return { sessionId: 'session-optin-child' }
      },
      async list() {
        return { items: [{ sessionId: 'session-optin', running: false, cwd: workspaceDir }] }
      },
    },
  }
  apply(ctx, { dataDir, timeoutMs: 20_000 })
  await new Promise((resolve) => setTimeout(resolve, 100))
})

after(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

test('a fresh workspace is not recorded until it is enabled', async () => {
  await runTurn(1, 'a.txt', 'v2\n')
  await new Promise((resolve) => setTimeout(resolve, 120))
  assert.equal(await checkpointCount(), 0)

  const tree = await call('GET', '/timeback/api/tree?session=session-optin')
  assert.equal(tree.status, 200)
  assert.equal(tree.body.workspace.mode, 'workspace')
  assert.equal(tree.body.workspace.enabled, false)
  assert.deepEqual(tree.body.workspace.enabledWorkspaces, [])

  await runTurn(2, 'a.txt', 'v3\n')
  await new Promise((resolve) => setTimeout(resolve, 120))
  assert.equal(await checkpointCount(), 0)
})

test('enabling the workspace through the action route records the next turn', async () => {
  const toggled = await call('POST', '/timeback/api/action', { action: 'set-workspace', sessionId: 'session-optin', enabled: true })
  assert.equal(toggled.status, 200)
  assert.equal(toggled.body.ok, true)
  assert.equal(toggled.body.workspace.enabled, true)
  assert.equal(toggled.body.workspaces.length, 1)

  await runTurn(3, 'a.txt', 'v4\n')
  const count = await waitFor(async () => {
    const value = await checkpointCount()
    return value >= 2 ? value : undefined
  })
  assert.ok(count >= 2)
  const registry = await readRegistry()
  const checkpoints = registry.sessions['session-optin'].checkpoints
  assert.ok(checkpoints.some((checkpoint) => checkpoint.phase === 'before'))
  const after = checkpoints.find((checkpoint) => checkpoint.phase === 'after')
  assert.equal(after.prompt, 'turn 3')
  assert.ok(after.files.total >= 1)

  const tree = await call('GET', '/timeback/api/tree?session=session-optin')
  assert.equal(tree.body.workspace.enabled, true)
  assert.equal(tree.body.workspace.root, workspaceDir)
  assert.equal(tree.body.workspace.enabledWorkspaces[0].path, workspaceDir)
})

test('the workspaces action reports the mode and enabled list', async () => {
  const listed = await call('POST', '/timeback/api/action', { action: 'workspaces', cwd: workspaceDir })
  assert.equal(listed.status, 200)
  assert.equal(listed.body.mode, 'workspace')
  assert.equal(listed.body.workspace.enabled, true)
  assert.deepEqual(listed.body.workspaces.map((entry) => entry.path), [workspaceDir])

  const bySession = await call('POST', '/timeback/api/action', { action: 'workspaces', sessionId: 'session-optin' })
  assert.equal(bySession.status, 200)
  assert.equal(bySession.body.workspace.cwd, workspaceDir)
})

test('disabling the workspace stops new checkpoints but keeps the old ones', async () => {
  const before = await checkpointCount()
  const toggled = await call('POST', '/timeback/api/action', { action: 'set-workspace', sessionId: 'session-optin', enabled: false })
  assert.equal(toggled.status, 200)
  assert.equal(toggled.body.workspace.enabled, false)
  assert.deepEqual(toggled.body.workspaces, [])

  await runTurn(4, 'a.txt', 'v5\n')
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.equal(await checkpointCount(), before)

  const tree = await call('GET', '/timeback/api/tree?session=session-optin')
  assert.equal(tree.body.workspace.enabled, false)
  assert.ok(tree.body.sessions[0].checkpoints.length > 0)
  assert.equal(tree.body.sessions[0].recording, false)
})

test('enabling a workspace by path and disabling it again through the list works', async () => {
  const enabled = await call('POST', '/timeback/api/action', { action: 'set-workspace', cwd: workspaceDir, enabled: true })
  assert.equal(enabled.status, 200)
  assert.equal(enabled.body.workspace.root, workspaceDir)
  const disabled = await call('POST', '/timeback/api/action', { action: 'set-workspace', cwd: workspaceDir, enabled: false })
  assert.equal(disabled.status, 200)
  assert.equal(disabled.body.workspace.enabled, false)
})

test('an explicit cwd wins over the session default when both are provided', async () => {
  const otherDir = path.join(root, 'other-ws')
  await fs.mkdir(otherDir, { recursive: true })
  const enabled = await call('POST', '/timeback/api/action', {
    action: 'set-workspace',
    sessionId: 'session-optin',
    cwd: otherDir,
    enabled: true,
  })
  assert.equal(enabled.status, 200)
  assert.deepEqual(enabled.body.workspaces.map((entry) => entry.path), [otherDir])
  assert.equal(enabled.body.workspace.cwd, otherDir)
  const disabled = await call('POST', '/timeback/api/action', { action: 'set-workspace', sessionId: 'session-optin', cwd: otherDir, enabled: false })
  assert.equal(disabled.status, 200)
  assert.deepEqual(disabled.body.workspaces, [])
})

test('a missing workspace path is refused with a stable code', async () => {
  const missing = await call('POST', '/timeback/api/action', {
    action: 'set-workspace',
    cwd: path.join(root, 'does-not-exist'),
    enabled: true,
  })
  assert.equal(missing.status, 400)
  assert.equal(missing.body.code, 'timeback/workspace-missing')
})

test('workspace tree lists all entries and path exclude selection persists', async () => {
  await fs.mkdir(path.join(workspaceDir, 'sub'), { recursive: true })
  await fs.writeFile(path.join(workspaceDir, 'sub', 'b.txt'), 'b\n')
  const tree = await call('POST', '/timeback/api/action', { action: 'workspace-tree', sessionId: 'session-optin' })
  assert.equal(tree.status, 200)
  assert.equal(tree.body.ok, true)
  const paths = tree.body.entries.map((entry) => entry.path)
  assert.ok(paths.includes('a.txt'))
  assert.ok(paths.includes('sub') && paths.includes('sub/b.txt'))

  const saved = await call('POST', '/timeback/api/action', {
    action: 'set-workspace-paths',
    sessionId: 'session-optin',
    excludePaths: ['sub', 'sub/b.txt', '../evil'],
  })
  assert.equal(saved.status, 200)
  assert.deepEqual(saved.body.workspace.excludePaths, ['sub'])
  assert.equal(saved.body.workspace.enabled, true)

  const reloaded = await call('POST', '/timeback/api/action', { action: 'workspace-tree', sessionId: 'session-optin' })
  assert.deepEqual(reloaded.body.excludePaths, ['sub'])

  // Clearing the selection records everything again for later tests.
  const cleared = await call('POST', '/timeback/api/action', {
    action: 'set-workspace-paths',
    sessionId: 'session-optin',
    excludePaths: [],
  })
  assert.deepEqual(cleared.body.workspace.excludePaths, [])
})

test('turn checkpoints record only the selected workspace paths', async () => {
  const saved = await call('POST', '/timeback/api/action', {
    action: 'set-workspace-paths',
    sessionId: 'session-optin',
    excludePaths: ['sub'],
  })
  assert.equal(saved.status, 200)
  assert.deepEqual(saved.body.workspace.excludePaths, ['sub'])

  await runTurn(6, 'sub/b.txt', 'excluded change\n')
  const after = await waitFor(async () => {
    const registry = await readRegistry()
    const checkpoints = registry?.sessions?.['session-optin']?.checkpoints ?? []
    return checkpoints.find((checkpoint) => checkpoint.turn === 6 && checkpoint.phase === 'after')
  })
  assert.deepEqual(after.snapshot.excludePaths, ['sub'])
  assert.equal(after.files, null, 'changes inside an excluded folder create no diff')
})

test('excluded list only reports opt-outs that override an enabled parent', async () => {
  const child = path.join(workspaceDir, 'child-optout')
  await fs.mkdir(child, { recursive: true })
  // Workspace currently disabled: its own off-state must not look like a
  // subdirectory override.
  await call('POST', '/timeback/api/action', { action: 'set-workspace', cwd: workspaceDir, enabled: false })
  const off = await call('POST', '/timeback/api/action', { action: 'workspaces', cwd: workspaceDir })
  assert.deepEqual(off.body.workspace.excludedWorkspaces, [])

  // With the parent enabled, a child opt-out is a real override and is shown.
  await call('POST', '/timeback/api/action', { action: 'set-workspace', cwd: workspaceDir, enabled: true })
  await call('POST', '/timeback/api/action', { action: 'set-workspace', cwd: child, enabled: false })
  const on = await call('POST', '/timeback/api/action', { action: 'workspaces', cwd: workspaceDir })
  assert.deepEqual(on.body.workspace.excludedWorkspaces.map((entry) => entry.path), [child])

  // Clean up: restore inheritance for the child.
  await call('POST', '/timeback/api/action', { action: 'set-workspace', cwd: child, enabled: true })
  const cleared = await call('POST', '/timeback/api/action', { action: 'workspaces', cwd: workspaceDir })
  assert.deepEqual(cleared.body.workspace.excludedWorkspaces, [])
})
