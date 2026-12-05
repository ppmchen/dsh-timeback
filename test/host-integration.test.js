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
let sessionsMap
let lastForkRequest

/** Build a fake Session object with the fields timeback reads. */
function makeSession(id, cwd) {
  return {
    id,
    header: { cwd, origin: undefined, delegationDepth: 0 },
    seq: 0,
  }
}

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
  sessionsMap = new Map([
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
        return { get: (id) => sessionsMap.get(String(id)) }
      }
      if (name === 'workingDirectory') return null
      if (name === 'sessionTitle') {
        // Some DSH integrations implement rename synchronously (returns void);
        // timeback must not assume it is a Promise.
        return { get: () => 'session title', rename: () => undefined }
      }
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
        lastForkRequest = request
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
  for (const handler of handlers.get('session/event') ?? []) {
    handler(session, {
      type: 'user/message',
      seq: 1,
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'fix the login flow' }] },
    })
  }
  // Real turns mutate files only after tools/pre-execute gates on the baseline
  // snapshot; emulate that gate so the before checkpoint cannot race the writes.
  for (const handler of handlers.get('tools/pre-execute') ?? []) {
    await handler({ agent: { session } }, async () => undefined)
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

test('notes boards are isolated per workspace directory', async () => {
  const route = routes.find((entry) => entry.kind === 'prefix' && entry.path === '/timeback')
  const otherDir = path.join(root, 'board-other-ws')
  await fs.mkdir(otherDir, { recursive: true })
  const saved = await (async () => {
    const res = response()
    await route.handler(
      request('POST', '/timeback/api/action', { action: 'note-save', cwd: otherDir, title: 'Only other ws', body: '# Other' }),
      res,
    )
    return JSON.parse(res.body)
  })()
  assert.equal(saved.ok, true, JSON.stringify(saved))
  assert.deepEqual(saved.board.entries.map((entry) => entry.title), ['Only other ws'])

  const current = await (async () => {
    const res = response()
    await route.handler(request('GET', '/timeback/api/notes?session=session-test'), res)
    return JSON.parse(res.body)
  })()
  assert.equal(current.board.entries.some((entry) => entry.title === 'Only other ws'), false, 'other workspace board is not mixed in')

  const other = await (async () => {
    const res = response()
    await route.handler(request('GET', `/timeback/api/notes?cwd=${encodeURIComponent(otherDir)}`), res)
    return JSON.parse(res.body)
  })()
  assert.deepEqual(other.board.entries.map((entry) => entry.title), ['Only other ws'])
})

test('the model tools are registered and timeback_tree returns checkpoints', async () => {
  assert.deepEqual([...tools.keys()].sort(), ['timeback_checkpoint', 'timeback_note', 'timeback_rewind', 'timeback_tree', 'timeback_workspace'])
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
  assert.equal(lastForkRequest, undefined, 'files-only must not fork a conversation branch')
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
  const result = await tools.get('timeback_rewind').execute({ checkpointId: after.id, name: 'Named branch' }, { agent: { session } })
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.equal(lastForkRequest.atSeq, after.seq, 'the child Session is forked exactly at the selected checkpoint boundary')
  assert.equal(result.childSessionId, 'session-child')
  assert.equal(await fs.readFile(path.join(workspaceDir, 'src', 'app.js'), 'utf8'), 'v2\n')
  assert.equal(await fs.readFile(path.join(workspaceDir, 'src', 'new.js'), 'utf8'), 'new\n')
  await assert.rejects(fs.stat(path.join(workspaceDir, 'README.md')), { code: 'ENOENT' })

  const updated = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  const child = updated.sessions['session-child']
  assert.equal(child.parentSessionId, 'session-test')
  assert.equal(child.forkAtSeq, 9)
  assert.equal(child.title, 'Named branch', 'a synchronous sessionTitle.rename must not fail the rewind')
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

test('the Markdown notes board is captured by checkpoints and restored by rewind', async () => {
  const route = routes.find((entry) => entry.kind === 'prefix' && entry.path === '/timeback')

  // A note written by the session tool (agent source)…
  const firstNote = await tools.get('timeback_note').execute(
    { action: 'create', title: 'Board A', body: '# Board A\n\nbefore the checkpoint' },
    { agent: { session } },
  )
  assert.equal(firstNote.ok, true, JSON.stringify(firstNote))
  assert.equal(firstNote.entry.source, 'agent')

  // …then a manual checkpoint captures that board version.
  const created = await tools.get('timeback_checkpoint').execute({ label: 'board-checkpoint' }, { agent: { session } })
  assert.ok(created.checkpoint, JSON.stringify(created))
  const checkpointId = created.checkpoint.id

  // Notes created after the checkpoint, plus a card note on the checkpoint.
  const secondNote = await (async () => {
    const res = response()
    await route.handler(request('POST', '/timeback/api/action', { action: 'note-save', sessionId: 'session-test', title: 'Board B', body: '# Board B\n\nafter' }), res)
    return JSON.parse(res.body)
  })()
  assert.equal(secondNote.ok, true, JSON.stringify(secondNote))
  assert.equal(secondNote.board.entries.length, 2)

  const cardNote = await (async () => {
    const res = response()
    await route.handler(
      request('POST', '/timeback/api/action', {
        action: 'card-note',
        sessionId: 'session-test',
        checkpointId,
        note: '**card note** from the panel',
      }),
      res,
    )
    return JSON.parse(res.body)
  })()
  assert.equal(cardNote.ok, true, JSON.stringify(cardNote))
  assert.equal(cardNote.checkpoint.note, '**card note** from the panel')

  // The GET route exposes the board for the panel.
  const notesRes = response()
  await route.handler(request('GET', '/timeback/api/notes?session=session-test'), notesRes)
  assert.equal(JSON.parse(notesRes.body).board.entries.length, 2)

  // Rewinding restores the board to the checkpoint version: Board B is gone.
  const rewound = await tools.get('timeback_rewind').execute({ checkpointId, mode: 'branch-only' }, { agent: { session } })
  assert.equal(rewound.ok, true, JSON.stringify(rewound))
  assert.ok(rewound.board?.restoredFrom >= 0, JSON.stringify(rewound.board))
  const afterRewind = await (async () => {
    const res = response()
    await route.handler(request('POST', '/timeback/api/action', { action: 'notes-list', sessionId: 'session-test' }), res)
    return JSON.parse(res.body)
  })()
  assert.deepEqual(afterRewind.board.entries.map((entry) => entry.title), ['Board A'])

  // Card notes survive the rewind (they belong to the checkpoint card).
  const tree = await tools.get('timeback_tree').execute({}, { agent: { session } })
  const stored = tree.sessions.flatMap((entry) => entry.checkpoints).find((checkpoint) => checkpoint.id === checkpointId)
  assert.equal(stored.note, '**card note** from the panel')

  // Sticky-note canvas layout + drawings save through the action route too.
  const canvasSaved = await (async () => {
    const res = response()
    await route.handler(
      request('POST', '/timeback/api/action', {
        action: 'board-canvas',
        sessionId: 'session-test',
        canvas: {
          notes: { [afterRewind.board.entries[0].id]: { x: 40, y: 60, z: 1, color: '#f0c36b' } },
          background: [{ color: '#e6b84c', width: 2, points: [[0, 0], [20, 20]] }],
          drawings: {},
        },
      }),
      res,
    )
    return JSON.parse(res.body)
  })()
  assert.equal(canvasSaved.ok, true, JSON.stringify(canvasSaved))
  assert.equal(canvasSaved.board.canvas.background.length, 1)
  assert.equal(canvasSaved.board.canvas.notes[afterRewind.board.entries[0].id].x, 40)

  // Delete the remaining board note through the route.
  const removed = await (async () => {
    const res = response()
    await route.handler(
      request('POST', '/timeback/api/action', { action: 'note-delete', sessionId: 'session-test', id: afterRewind.board.entries[0].id }),
      res,
    )
    return JSON.parse(res.body)
  })()
  assert.equal(removed.board.entries.length, 0)
})

test('workspace constraints are stored, listed in the tree and injected once per turn', async () => {
  const route = routes.find((entry) => entry.kind === 'prefix' && entry.path === '/timeback')
  const addRes = response()
  await route.handler(
    request('POST', '/timeback/api/action', {
      action: 'constraint-add',
      sessionId: 'session-test',
      text: '所有实验必须打印日志',
    }),
    addRes,
  )
  const added = JSON.parse(addRes.body)
  assert.equal(addRes.statusCode, 200, JSON.stringify(added))
  assert.equal(added.ok, true)
  assert.equal(added.constraints.length, 1)

  const treeRes = response()
  await route.handler(request('GET', '/timeback/api/tree?session=session-test'), treeRes)
  const sessionRes = response()
  await route.handler(
    request('POST', '/timeback/api/action', {
      action: 'constraint-add',
      scope: 'session',
      sessionId: 'session-test',
      text: '本会话不要重构目录结构',
    }),
    sessionRes,
  )
  const sessionAdded = JSON.parse(sessionRes.body)
  assert.equal(sessionRes.statusCode, 200, JSON.stringify(sessionAdded))
  assert.equal(sessionAdded.sessionConstraints.length, 1)

  const treeRes2 = response()
  await route.handler(request('GET', '/timeback/api/tree?session=session-test'), treeRes2)
  const tree = JSON.parse(treeRes2.body)
  assert.equal(tree.constraints.length, 1)
  assert.equal(tree.constraints[0].text, '所有实验必须打印日志')
  assert.equal(tree.sessionConstraints.length, 1)
  assert.equal(tree.sessionConstraints[0].text, '本会话不要重构目录结构')

  const preStep = (handlers.get('agent/pre-step') ?? [])[0]
  assert.equal(typeof preStep, 'function', 'workspace constraint injection listener registered')
  const agent = { session }
  const step = async () => ({ kind: 'enter', messages: [] })
  const first = await preStep({ agent, turn: 101, step: 1, signal: { throwIfAborted() {} } }, step)
  assert.equal(first.kind, 'enter')
  assert.equal(first.messages.length, 1)
  assert.equal(first.messages[0].source.kind, 'timeback-constraints')
  assert.ok(first.messages[0].content[0].text.includes('所有实验必须打印日志'))
  assert.ok(first.messages[0].content[0].text.includes('本会话不要重构目录结构'))
  assert.ok(first.messages[0].content[0].text.includes('工作区约束'))
  assert.ok(first.messages[0].content[0].text.includes('本会话约束'))
  assert.ok(first.messages[0].content[0].text.includes('必须遵守'))

  const sameTurn = await preStep({ agent, turn: 101, step: 2, signal: { throwIfAborted() {} } }, step)
  assert.equal(sameTurn.messages.length, 0, 'constraints do not repeat within a turn')

  const nextTurn = await preStep({ agent, turn: 102, step: 1, signal: { throwIfAborted() {} } }, step)
  assert.equal(nextTurn.messages.length, 1, 'constraints enter the next turn')

  const deleteRes = response()
  await route.handler(
    request('POST', '/timeback/api/action', { action: 'constraint-delete', sessionId: 'session-test', id: added.constraints[0].id }),
    deleteRes,
  )
  assert.equal(JSON.parse(deleteRes.body).constraints.length, 0)
  const deleteSessionRes = response()
  await route.handler(
    request('POST', '/timeback/api/action', {
      action: 'constraint-delete',
      scope: 'session',
      sessionId: 'session-test',
      id: sessionAdded.sessionConstraints[0].id,
    }),
    deleteSessionRes,
  )
  assert.equal(JSON.parse(deleteSessionRes.body).sessionConstraints.length, 0)
})


test('rewinding one branch restores only that session and keeps other branch files', async () => {
  const branchDir = path.join(root, 'branch-ws')
  await fs.mkdir(branchDir, { recursive: true })
  await fs.writeFile(path.join(branchDir, 'base.txt'), 'base\n')
  const main = makeSession('session-main2', branchDir)
  const other = makeSession('session-other2', branchDir)
  sessionsMap.set('session-main2', main)
  sessionsMap.set('session-other2', other)

  const fire = async (target, type, payload) => {
    for (const handler of handlers.get(type) ?? []) await handler(target, payload)
  }
  const gate = async (target) => {
    for (const handler of handlers.get('tools/pre-execute') ?? []) await handler({ agent: { session: target } }, async () => undefined)
  }
  await fire(main, 'session/event', { type: 'turn/start', seq: 0, data: { turn: 1 } })
  await fire(main, 'session/event', {
    type: 'user/message',
    seq: 1,
    data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'main branch turn' }] },
  })
  await gate(main)
  await fs.writeFile(path.join(branchDir, 'main-only.txt'), 'main change\n')
  await fs.writeFile(path.join(branchDir, 'main-delete.txt'), 'delete me\n')
  await fire(main, 'agent/turn-stopping', { agent: { session: main }, turn: 1 })
  await fire(main, 'session/event', { type: 'turn/end', seq: 9, data: { turn: 1 } })

  const mainRecord = await waitFor(async () => {
    const state = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
    const entry = state.sessions['session-main2']
    return entry?.checkpoints?.some((checkpoint) => checkpoint.phase === 'after') ? entry : undefined
  })
  const target = mainRecord.checkpoints.find((checkpoint) => checkpoint.phase === 'before')

  await fire(other, 'session/event', { type: 'turn/start', seq: 0, data: { turn: 1 } })
  await gate(other)
  await fs.writeFile(path.join(branchDir, 'other-only.txt'), 'other change\n')
  await fs.writeFile(path.join(branchDir, 'main-only.txt'), 'other branch overwrote it\n')
  await fire(other, 'agent/turn-stopping', { agent: { session: other }, turn: 1 })
  await fire(other, 'session/event', { type: 'turn/end', seq: 9, data: { turn: 1 } })

  const route = routes.find((entry) => entry.kind === 'prefix' && entry.path === '/timeback')
  const res = response()
  await route.handler(
    request('POST', '/timeback/api/action', {
      action: 'restore-files',
      sessionId: 'session-main2',
      checkpointId: target.id,
      mode: 'files-only',
    }),
    res,
  )
  const body = JSON.parse(res.body)
  assert.equal(res.statusCode, 200, JSON.stringify(body))
  assert.equal(body.restore.scoped, true)
  assert.ok(body.restore.protectedPaths.includes('main-only.txt'))
  assert.equal(await fs.readFile(path.join(branchDir, 'main-only.txt'), 'utf8'), 'other branch overwrote it\n')
  assert.equal(await fs.readFile(path.join(branchDir, 'other-only.txt'), 'utf8'), 'other change\n')
  await assert.rejects(fs.stat(path.join(branchDir, 'main-delete.txt')), { code: 'ENOENT' })
  assert.equal(await fs.readFile(path.join(branchDir, 'base.txt'), 'utf8'), 'base\n')

  // The safety snapshot's undo is also path-scoped: it restores what the
  // rewind removed without overwriting the other branch's file.
  const afterUndoRecord = JSON.parse(await fs.readFile(path.join(dataDir, 'index.json'), 'utf8'))
  const safety = afterUndoRecord.sessions['session-main2'].checkpoints.find((checkpoint) => checkpoint.phase === 'safety')
  assert.ok(safety?.undo, 'safety checkpoint records its affected paths')
  const undoRes = response()
  await route.handler(
    request('POST', '/timeback/api/action', {
      action: 'restore-files',
      sessionId: 'session-main2',
      checkpointId: safety.id,
      mode: 'files-only',
    }),
    undoRes,
  )
  const undoBody = JSON.parse(undoRes.body)
  assert.equal(undoRes.statusCode, 200, JSON.stringify(undoBody))
  assert.equal(await fs.readFile(path.join(branchDir, 'main-delete.txt'), 'utf8'), 'delete me\n')
  assert.equal(await fs.readFile(path.join(branchDir, 'main-only.txt'), 'utf8'), 'other branch overwrote it\n')
})

test('board canvas accepts a payload larger than the old 2 MiB limit', async () => {
  const route = routes.find((entry) => entry.kind === 'prefix' && entry.path === '/timeback')
  const src = `data:image/png;base64,${'A'.repeat(2_200_000)}`
  const res = response()
  await route.handler(
    request('POST', '/timeback/api/action', {
      action: 'board-canvas',
      sessionId: 'session-test',
      canvas: {
        windows: [{ id: 'big-image', kind: 'image', title: 'big', src, x: 0, y: 0, width: 360, height: 260 }],
      },
    }),
    res,
  )
  const body = JSON.parse(res.body)
  assert.equal(res.statusCode, 200, JSON.stringify(body).slice(0, 500))
  assert.equal(body.board.canvas.windows.some((window) => window.id === 'big-image'), true)
})
