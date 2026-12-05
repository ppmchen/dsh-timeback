/**
 * Pruning a branch must preserve the surrounding conversation tree: the
 * replacement branch takes the source's place and kept earlier sibling branches
 * are adopted by it, instead of becoming invisible children of the archived
 * source.
 */
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { apply } from '../index.js'
import { computePrunedLineageRepairs } from '../src/service.js'
import { FakeSubprocess } from './fake-subprocess.js'

let root
let workspaceDir
let dataDir
let handlers
let routes
let archived
let forks
let session
const children = new Map()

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
function response() {
  return {
    statusCode: 0,
    headers: {},
    setHeader(name, value) { this.headers[name] = value },
    end(body) { this.body = body ?? '' },
  }
}
async function call(method, url, body) {
  const route = routes.find((entry) => entry.kind === 'prefix' && entry.path === '/timeback')
  const res = response()
  await route.handler(request(method, url, body), res)
  let parsed
  try { parsed = JSON.parse(res.body) } catch { parsed = res.body }
  return { status: res.statusCode, body: parsed }
}
async function checkpointsOf(sessionId) {
  const registry = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  return registry.sessions[sessionId]?.checkpoints ?? []
}
async function waitFor(predicate, timeoutMs = 20_000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await predicate()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('waitFor timed out')
}
async function runTurn(turn, content) {
  const seq = turn * 100
  for (const handler of handlers.get('session/event') ?? []) handler(session, { type: 'turn/start', seq, data: { turn } })
  for (const handler of handlers.get('session/event') ?? []) {
    handler(session, { type: 'user/message', seq: seq + 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text: `turn ${turn}` }] } })
  }
  for (const handler of handlers.get('tools/pre-execute') ?? []) await handler({ agent: { session } }, async () => undefined)
  await fs.writeFile(path.join(workspaceDir, 'a.txt'), content)
  for (const handler of handlers.get('agent/turn-stopping') ?? []) await handler({ agent: { session }, turn })
  for (const handler of handlers.get('session/event') ?? []) handler(session, { type: 'turn/end', seq: seq + 2, data: { turn } })
}

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'timeback-prune-structure-'))
  workspaceDir = path.join(root, 'ws')
  dataDir = path.join(root, 'data')
  await fs.mkdir(workspaceDir, { recursive: true })
  await fs.writeFile(path.join(workspaceDir, 'a.txt'), 'v1\n')
  handlers = new Map()
  routes = []
  archived = new Set()
  forks = 0
  session = { id: 'session-tree', header: { cwd: workspaceDir, origin: undefined, delegationDepth: 0 }, seq: 0 }
  children.clear()
  const ctx = {
    logger: { info() {}, warn() {} },
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, [])
      handlers.get(name).push(fn)
      return () => {}
    },
    effect(fn) {
      const dispose = fn()
      return () => { if (typeof dispose === 'function') dispose() }
    },
    get(name) {
      if (name === 'sessions') {
        return { get: (id) => (String(id) === 'session-tree' ? session : children.get(String(id))) }
      }
      if (name === 'workingDirectory') return null
      if (name === 'workspaceRegistry') {
        return {
          get archivedSessionIds() { return [...archived] },
          async archiveSession(id) { archived.add(String(id)) },
        }
      }
      throw new Error(`no service ${name}`)
    },
    tools: { register: () => () => {} },
    webServer: { register(route) { routes.push(route); return () => {} } },
    subprocess: new FakeSubprocess(),
    sessionController: {
      async fork() {
        forks += 1
        const id = `session-tree-child-${forks}`
        children.set(id, { id, header: { cwd: workspaceDir, origin: undefined, delegationDepth: 0 }, seq: 0 })
        return { sessionId: id }
      },
      async list() {
        const items = [{ sessionId: 'session-tree', running: false, cwd: workspaceDir }]
        for (const id of children.keys()) items.push({ sessionId: id, running: false, cwd: workspaceDir })
        return { items }
      },
    },
  }
  apply(ctx, { dataDir, timeoutMs: 20_000, capture: 'all' })
  await new Promise((resolve) => setTimeout(resolve, 100))
})

after(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

test('prune keeps the replacement in place and adopts kept earlier branches', async () => {
  await runTurn(1, 'v2\n')
  const first = await waitFor(async () => (await checkpointsOf('session-tree')).find((cp) => cp.phase === 'after' && cp.turn === 1))
  await runTurn(2, 'v3\n')
  const second = await waitFor(async () => (await checkpointsOf('session-tree')).find((cp) => cp.phase === 'after' && cp.turn === 2))

  // An earlier branch forked from turn 1 must stay in the tree after pruning.
  const early = await call('POST', '/timeback/api/action', {
    action: 'rewind',
    sessionId: 'session-tree',
    checkpointId: first.id,
    mode: 'branch-only',
  })
  assert.equal(early.status, 200, JSON.stringify(early.body))
  assert.equal(early.body.childSessionId, 'session-tree-child-1')
  assert.equal(early.body.ok, true)

  const pruned = await call('POST', '/timeback/api/action', {
    action: 'prune',
    sessionId: 'session-tree',
    checkpointId: first.id,
    mode: 'branch-only',
  })
  assert.equal(pruned.status, 200, JSON.stringify(pruned.body))
  assert.equal(pruned.body.childSessionId, 'session-tree-child-2')
  assert.equal(pruned.body.ok, true)
  assert.equal(forks, 2)

  const registry = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  const replacement = registry.sessions['session-tree-child-2']
  const kept = registry.sessions['session-tree-child-1']
  assert.equal(replacement.parentSessionId, null, 'root replacement takes the source root position')
  assert.equal(replacement.forkAtSeq, null)
  assert.equal(replacement.pruneSourceSessionId, 'session-tree')
  assert.equal(replacement.pruneCutSeq, first.seq)
  assert.equal(kept.parentSessionId, 'session-tree-child-2', 'the early branch is adopted by the replacement')

  const tree = await call('GET', '/timeback/api/tree?session=session-tree-child-2')
  assert.equal(tree.status, 200, JSON.stringify(tree.body))
  assert.equal(tree.body.rootSessionId, 'session-tree-child-2')
  assert.deepEqual(tree.body.sessions.map((entry) => entry.sessionId), ['session-tree-child-2', 'session-tree-child-1'])
  assert.equal(tree.body.sessions[1].parentSessionId, 'session-tree-child-2')
  assert.equal(tree.body.sessions[1].depth, 1)
  assert.equal(tree.body.sessions.some((entry) => entry.sessionId === 'session-tree'), false)
})


test('lineage repair recovers old pruned trees without restarting', () => {
  const sessions = [
    { id: 'source', parentSessionId: null, forkAtSeq: null, createdAt: 1 },
    { id: 'replacement', parentSessionId: 'source', forkAtSeq: 200, createdAt: 3 },
    { id: 'early', parentSessionId: 'source', forkAtSeq: 100, createdAt: 2 },
  ]
  const archived = new Set(['source'])
  const repairs = computePrunedLineageRepairs(sessions, archived)
  const byId = new Map(repairs.map((repair) => [repair.sessionId, repair]))
  assert.deepEqual(byId.get('replacement'), {
    sessionId: 'replacement',
    parentSessionId: null,
    forkAtSeq: null,
    forkCheckpointId: null,
  })
  assert.equal(byId.get('early').parentSessionId, 'replacement')
  assert.equal(byId.get('early').forkAtSeq, undefined, 'early branch keeps its own fork position')

  const nested = [
    { id: 'root', parentSessionId: null },
    { id: 'source', parentSessionId: 'root', forkAtSeq: 50, forkCheckpointId: 'cp-r', createdAt: 2 },
    { id: 'replacement', parentSessionId: 'source', forkAtSeq: 200, createdAt: 3 },
    { id: 'early', parentSessionId: 'source', forkAtSeq: 100, createdAt: 2 },
  ]
  const nestedRepairs = computePrunedLineageRepairs(nested, new Set(['source']))
  const nestedById = new Map(nestedRepairs.map((repair) => [repair.sessionId, repair]))
  assert.equal(nestedById.get('replacement').parentSessionId, 'root')
  assert.equal(nestedById.get('replacement').forkAtSeq, 50)
  assert.equal(nestedById.get('early').parentSessionId, 'replacement')

  const repaired = sessions.map((session) => {
    const patch = byId.get(session.id)
    return patch ? { ...session, ...patch } : session
  })
  assert.deepEqual(computePrunedLineageRepairs(repaired, archived), [], 'repair is idempotent')
})
