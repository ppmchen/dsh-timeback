/**
 * Prune (delete after node): fork a truncated branch at a checkpoint, then
 * archive the discarded session(s). DSH logs are append-only, so the operation
 * is truncation-by-branch plus archival.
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
let archived
let forkCalls
let session
let sessions
let forkChildId = 'session-prune-child'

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
    setHeader(name, value) {
      this.headers[name] = value
    },
    end(body) {
      this.body = body ?? ''
    },
  }
}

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

async function runTurn(turn, fileName, content) {
  const seq = turn * 100
  for (const handler of handlers.get('session/event') ?? []) handler(session, { type: 'turn/start', seq, data: { turn } })
  for (const handler of handlers.get('session/event') ?? []) {
    handler(session, {
      type: 'user/message',
      seq: seq + 1,
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: `turn ${turn}` }] },
    })
  }
  for (const handler of handlers.get('tools/pre-execute') ?? []) await handler({ agent: { session } }, async () => undefined)
  if (fileName) await fs.writeFile(path.join(workspaceDir, fileName), content)
  for (const handler of handlers.get('agent/turn-stopping') ?? []) await handler({ agent: { session }, turn })
  for (const handler of handlers.get('session/event') ?? []) handler(session, { type: 'turn/end', seq: seq + 2, data: { turn } })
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

async function checkpointsOf(sessionId) {
  const registry = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  return registry.sessions[sessionId]?.checkpoints ?? []
}

function childSession() {
  return { id: 'session-optin-child', header: { cwd: workspaceDir, origin: undefined, delegationDepth: 0 }, seq: 0 }
}

function makeChild(id) {
  return { id, header: { cwd: workspaceDir, origin: undefined, delegationDepth: 0 }, seq: 0 }
}

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'timeback-prune-'))
  workspaceDir = path.join(root, 'ws')
  dataDir = path.join(root, 'data')
  await fs.mkdir(workspaceDir, { recursive: true })
  await fs.writeFile(path.join(workspaceDir, 'a.txt'), 'v1\n')

  handlers = new Map()
  routes = []
  archived = new Set()
  forkCalls = 0
  session = { id: 'session-prune', header: { cwd: workspaceDir, origin: undefined, delegationDepth: 0 }, seq: 0 }
  const child = makeChild('session-prune-child')
  sessions = new Map([
    ['session-prune', session],
    ['session-prune-child', child],
  ])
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
      if (name === 'workspaceRegistry') {
        return {
          get archivedSessionIds() {
            return [...archived]
          },
          async archiveSession(sessionId) {
            archived.add(String(sessionId))
          },
        }
      }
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
        forkCalls += 1
        return { sessionId: forkChildId }
      },
      async list() {
        return {
          items: [
            { sessionId: 'session-prune', running: false, cwd: workspaceDir },
            { sessionId: 'session-prune-child', running: false, cwd: workspaceDir },
          ],
        }
      },
    },
  }
  apply(ctx, { dataDir, timeoutMs: 20_000 })
  await new Promise((resolve) => setTimeout(resolve, 100))
})

after(async () => {
  await fs.rm(root, { recursive: true, force: true })
})

test('prune truncates via a branch and archives the discarded session', async () => {
  const enabled = await call('POST', '/timeback/api/action', { action: 'set-workspace', sessionId: 'session-prune', enabled: true })
  assert.equal(enabled.status, 200)
  await fs.writeFile(path.join(workspaceDir, '.gitignore'), 'generated/\n')
  await runTurn(1, 'a.txt', 'v2\n')
  const afterTurn = await waitFor(async () => {
    const checkpoints = await checkpointsOf('session-prune')
    return checkpoints.find((checkpoint) => checkpoint.phase === 'after' && checkpoint.turn === 1)
  })
  // A later ignored file is not part of the git snapshot, but delete-after must
  // still move it out so a fresh Session cannot read/reuse it.
  await fs.mkdir(path.join(workspaceDir, 'generated'), { recursive: true })
  const ignoredAfterCut = path.join(workspaceDir, 'generated', 'later.log')
  await fs.writeFile(ignoredAfterCut, 'later\n')
  await fs.utimes(ignoredAfterCut, new Date(), new Date(afterTurn.createdAt + 5_000))
  // A second turn gives the first checkpoint something to delete.
  await runTurn(2, 'a.txt', 'v3\n')
  await waitFor(async () => {
    const checkpoints = await checkpointsOf('session-prune')
    return checkpoints.find((checkpoint) => checkpoint.phase === 'after' && checkpoint.turn === 2)
  })

  const pruned = await call('POST', '/timeback/api/action', {
    action: 'prune',
    sessionId: 'session-prune',
    checkpointId: afterTurn.id,
    mode: 'branch-and-files',
  })
  assert.equal(pruned.status, 200, JSON.stringify(pruned.body))
  assert.equal(pruned.body.ok, true)
  assert.equal(pruned.body.childSessionId, 'session-prune-child')
  assert.deepEqual(pruned.body.archived, ['session-prune'])
  assert.equal(forkCalls, 1)

  const registry = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  const child = registry.sessions['session-prune-child']
  // The replacement takes the source's root position; it is not left as a child
  // of the archived source (otherwise the whole tree would be filtered out).
  assert.equal(child.parentSessionId, null)
  assert.equal(child.forkAtSeq, null)
  assert.equal(child.pruneSourceSessionId, 'session-prune')
  assert.equal(child.pruneCutSeq, afterTurn.seq)
  // The kept part of the original history travels into the replacement branch;
  // only the discarded turn 2 disappears.
  const childTurns = child.checkpoints.map((checkpoint) => `${checkpoint.turn}:${checkpoint.phase}`)
  assert.ok(childTurns.includes('1:before'), childTurns.join(','))
  assert.ok(childTurns.includes('1:inherited'), 'the cut point is still marked as the branch start')
  assert.equal(child.checkpoints.some((checkpoint) => checkpoint.turn === 2), false)
  assert.equal(pruned.body.ignoredCleanup.moved, 1, JSON.stringify(pruned.body.ignoredCleanup))
  await assert.rejects(fs.stat(ignoredAfterCut), { code: 'ENOENT' })
  assert.ok(pruned.body.ignoredCleanup.trashDir, 'ignored file is recoverable from the trash area')
  assert.equal(await fs.readFile(path.join(workspaceDir, 'a.txt'), 'utf8'), 'v2\n', 'tracked files are restored to the cut checkpoint')

  // The archived parent must not leak into the truncated branch's payload: the
  // replacement is rendered as a plain root (no "branch · seq" chip).
  const childTreeEarly = await call('GET', '/timeback/api/tree?session=session-prune-child')
  assert.equal(childTreeEarly.body.sessions[0].parentSessionId, null)

  const archivedTree = await call('GET', '/timeback/api/tree?session=session-prune')
  assert.equal(archivedTree.status, 400)
  assert.equal(archivedTree.body.code, 'timeback/session-archived')

  const childTree = await call('GET', '/timeback/api/tree?session=session-prune-child')
  assert.equal(childTree.status, 200)
  assert.deepEqual(childTree.body.sessions.map((entry) => entry.sessionId), ['session-prune-child'])
  assert.equal(childTree.body.rootSessionId, 'session-prune-child')
})

test('prune refuses a node with nothing after it', async () => {
  const checkpoints = await checkpointsOf('session-prune')
  const lastTurn = checkpoints
    .filter((checkpoint) => checkpoint.phase === 'after')
    .sort((left, right) => (right.turn ?? 0) - (left.turn ?? 0))[0]
  const refused = await call('POST', '/timeback/api/action', {
    action: 'prune',
    sessionId: 'session-prune',
    checkpointId: lastTurn.id,
    mode: 'branch-only',
  })
  assert.equal(refused.status, 400)
  assert.equal(refused.body.code, 'timeback/nothing-to-prune')
})

test('prune with the branch it already created does not fork again', async () => {
  const afterTurn = await waitFor(async () => {
    const checkpoints = await checkpointsOf('session-prune')
    return checkpoints.find((checkpoint) => checkpoint.phase === 'after' && checkpoint.turn === 1)
  })
  const again = await call('POST', '/timeback/api/action', {
    action: 'prune',
    sessionId: 'session-prune',
    checkpointId: afterTurn.id,
    mode: 'branch-only',
    childSessionId: 'session-prune-child',
  })
  assert.equal(again.status, 200, JSON.stringify(again.body))
  assert.equal(again.body.childSessionId, 'session-prune-child')
  assert.equal(forkCalls, 1, 'the existing truncated branch is reused, no second fork')
})


test('reusing a branch-only child still restores files and copies kept history', async () => {
  const reuseDir = path.join(root, 'reuse-ws')
  await fs.mkdir(reuseDir, { recursive: true })
  await fs.writeFile(path.join(reuseDir, 'reuse.txt'), 'v1\n')
  const reuse = { id: 'session-reuse', header: { cwd: reuseDir, origin: undefined, delegationDepth: 0 }, seq: 0 }
  sessions.set('session-reuse', reuse)
  const enabled = await call('POST', '/timeback/api/action', { action: 'set-workspace', cwd: reuseDir, enabled: true })
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body))
  const runReuseTurn = async (turn, content) => {
    const seq = turn * 100
    for (const handler of handlers.get('session/event') ?? []) handler(reuse, { type: 'turn/start', seq, data: { turn } })
    for (const handler of handlers.get('session/event') ?? []) {
      handler(reuse, {
        type: 'user/message',
        seq: seq + 1,
        data: { source: { kind: 'user' }, content: [{ type: 'text', text: `turn ${turn}` }] },
      })
    }
    for (const handler of handlers.get('tools/pre-execute') ?? []) await handler({ agent: { session: reuse } }, async () => undefined)
    await fs.writeFile(path.join(reuseDir, 'reuse.txt'), content)
    for (const handler of handlers.get('agent/turn-stopping') ?? []) await handler({ agent: { session: reuse }, turn })
    for (const handler of handlers.get('session/event') ?? []) handler(reuse, { type: 'turn/end', seq: seq + 2, data: { turn } })
  }
  await runReuseTurn(1, 'v2\n')
  const afterTurn = await waitFor(async () => {
    const checkpoints = await checkpointsOf('session-reuse')
    return checkpoints.find((checkpoint) => checkpoint.phase === 'after' && checkpoint.turn === 1)
  })
  forkChildId = 'session-reuse-child'
  sessions.set('session-reuse-child', makeChild('session-reuse-child'))
  const forked = await call('POST', '/timeback/api/action', {
    action: 'rewind',
    sessionId: 'session-reuse',
    checkpointId: afterTurn.id,
    mode: 'branch-only',
  })
  assert.equal(forked.status, 200, JSON.stringify(forked.body))
  assert.equal(forked.body.childSessionId, 'session-reuse-child')
  assert.equal(await fs.readFile(path.join(reuseDir, 'reuse.txt'), 'utf8'), 'v2\n', 'branch-only leaves files alone')
  const beforePruneForks = forkCalls
  // Tree records from before the cut must exist even though the child came from
  // a branch-only rewind.
  const childBeforePrune = (await checkpointsOf('session-reuse-child')).map((entry) => entry.phase)
  assert.equal(childBeforePrune.includes('before'), false)

  await runReuseTurn(2, 'v3\n')
  const pruned = await call('POST', '/timeback/api/action', {
    action: 'prune',
    sessionId: 'session-reuse',
    checkpointId: afterTurn.id,
    mode: 'branch-and-files',
    childSessionId: 'session-reuse-child',
  })
  assert.equal(pruned.status, 200, JSON.stringify(pruned.body))
  assert.equal(forkCalls, beforePruneForks, 'existing truncated branch is reused, not forked again')
  assert.equal(await fs.readFile(path.join(reuseDir, 'reuse.txt'), 'utf8'), 'v2\n', 'reusing a child still restores files')
  const child = (await checkpointsOf('session-reuse-child')).map((entry) => `${entry.turn}:${entry.phase}`)
  assert.ok(child.includes('1:before'), child.join(','))
  assert.ok(child.includes('1:inherited'), child.join(','))
  assert.equal(child.some((entry) => entry.startsWith('2:')), false, 'discarded turn stays out')
  forkChildId = 'session-prune-child'
})
