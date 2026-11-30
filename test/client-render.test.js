/**
 * Render-level regression test for the browser half.
 *
 * This executes the real component functions with a minimal hook runtime and
 * walks the returned element tree. It does not emulate the DOM and is not a
 * visual test: its only job is to catch render-time crashes (undefined names,
 * bad data shapes) that would blank the slot entry in a browser.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = readFileSync(path.join(here, '..', 'client.js'), 'utf8')

/** Minimal hook runtime; records setters so a test can move past loading. */
function hookRuntime() {
  let hookIndex = 0
  const hooks = []
  const setters = new Map()
  class Component {
    constructor(props) {
      this.props = props
      this.state = {}
    }
  }
  const React = {
    Component,
    createElement(type, props, ...children) {
      return { type, props: { ...(props || {}), children: children.length <= 1 ? children[0] : children } }
    },
    useState(initial) {
      const index = hookIndex++
      if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial
      const setter = (value) => {
        hooks[index] = typeof value === 'function' ? value(hooks[index]) : value
      }
      setters.set(index, setter)
      return [hooks[index], setter]
    },
    useRef(initial) {
      const index = hookIndex++
      if (!(index in hooks)) hooks[index] = { current: initial }
      return hooks[index]
    },
    useEffect() {
      hookIndex += 1
    },
  }
  return {
    React,
    start() {
      hookIndex = 0
      return setters
    },
    get hookCount() {
      return hookIndex
    },
  }
}

/** Collect every element rendered into the tree (not just text). */
function elementsOf(node, out = []) {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) elementsOf(child, out)
    return out
  }
  if (typeof node === 'function') return out
  out.push(node)
  elementsOf(node.props?.children, out)
  return out
}

/** Collect every string rendered into the element tree. */
function textOf(node, out = []) {
  if (node === null || node === undefined || typeof node === 'boolean') return out
  if (Array.isArray(node)) {
    for (const child of node) textOf(child, out)
    return out
  }
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return out
  }
  if (typeof node === 'function' || typeof node !== 'object') return out
  textOf(node.props?.children, out)
  return out
}

/** Load the browser module once and expose its slot registrations. */
function loadPanel() {
  let spec
  const runtime = hookRuntime()
  const opened = []
  const requests = []
  let reloads = 0
  const storage = new Map()
  const windowListeners = new Map()
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    async fetch(url, options) {
      requests.push({ url, options })
      return {
        ok: true,
        status: 200,
        async json() {
          return { ok: true, childSessionId: 'child-session', restore: { restored: 1, deleted: 0, skipped: 0, failed: [] } }
        },
      }
    },
    window: {
      __ModuleLoader__: { load(value) { spec = value } },
      __TIMEBACK_TEST__: {},
      location: {
        reload() {
          reloads += 1
        },
      },
      confirm: () => true,
      addEventListener(type, handler) {
        if (!windowListeners.has(type)) windowListeners.set(type, [])
        windowListeners.get(type).push(handler)
      },
      removeEventListener(type, handler) {
        const list = windowListeners.get(type) ?? []
        windowListeners.set(type, list.filter((entry) => entry !== handler))
      },
      requestAnimationFrame() {
        // Frame callbacks are not pumped in this headless test; pending drag
        // positions settle through the pointerup path instead.
        return 1
      },
      cancelAnimationFrame() {},
      setTimeout(callback) {
        callback()
        return 1
      },
      localStorage: {
        getItem(key) {
          return storage.has(key) ? storage.get(key) : null
        },
        setItem(key, value) {
          storage.set(key, String(value))
        },
        removeItem(key) {
          storage.delete(key)
        },
      },
    },
    require(name) {
      if (name === 'react') return runtime.React
      throw new Error(`unexpected module ${name}`)
    },
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  const plugin = spec.factory((name) => {
    if (name === 'react') return runtime.React
    throw new Error(`unexpected module ${name}`)
  })
  const slots = []
  plugin.apply({
    effect(fn) {
      fn()
      return () => {}
    },
    locale: { bind: () => (key) => key, register: () => () => {} },
    slots: {
      inject: (_owner, factory) => factory(),
      register(options, component) {
        slots.push({ options, component })
        return () => {}
      },
    },
    sidebarRightTabs: { register: () => () => {} },
    sidebarRight: { openTab() {} },
    uiWorkspace: {
      openSession(sessionId) {
        opened.push(sessionId)
      },
    },
    contextMenus: { register: () => () => {}, notify() {} },
  })
  const panelSlot = slots.find((entry) => entry.options.name === 'sidebar.right.pane.tab')
  return {
    runtime,
    Boundary: panelSlot.component,
    opened,
    requests,
    storage,
    windowListeners,
    reloads: () => reloads,
    testApi: sandbox.window.__TIMEBACK_TEST__,
  }
}

/** Render a function component through the hook runtime. */
function renderComponent(runtime, component, props) {
  const setters = runtime.start()
  const tree = component(props)
  return { tree, setters }
}

const t = (key) => key

const baseSession = (overrides = {}) => ({
  sessionId: 'session-x',
  title: 'demo',
  cwd: '/home/kali/project',
  parentSessionId: null,
  forkAtSeq: null,
  depth: 0,
  isCurrent: true,
  createdAt: 1,
  running: false,
  checkpointCount: 0,
  recording: false,
  status: { error: null },
  checkpoints: [],
  ...overrides,
})

const fixture = (overrides = {}) => ({
  ok: true,
  git: true,
  dataDir: '/tmp',
  currentSessionId: 'session-x',
  rootSessionId: 'session-x',
  workspace: {
    cwd: '/home/kali/project',
    exists: true,
    root: null,
    mode: 'workspace',
    enabled: false,
    enabledWorkspaces: [],
  },
  sessions: [baseSession()],
  limits: { restoreDeletesExtra: true, exclude: [], maxFiles: 20000 },
  ...overrides,
})

test('panel renders the loading state, empty checkpoints, and a populated tree', () => {
  const { runtime, Boundary } = loadPanel()
  // The slot entry is the error boundary; its healthy render hands props to
  // the actual panel component, which is what this test renders.
  const healthyBoundary = new Boundary({ sessionId: 'session-x', t })
  healthyBoundary.state = { error: null }
  const panelElement = healthyBoundary.render()
  const Panel = panelElement.type

  // 1. Loading state (no data).
  const loading = renderComponent(runtime, Panel, { sessionId: 'session-x', t })
  assert.ok(textOf(loading.tree).includes('panel.loading'))

  // 2. Loaded, workspace off, no checkpoints: this used to throw
  //    "data is not defined" and blank the whole slot.
  const empty = renderComponent(runtime, Panel, { sessionId: 'session-x', t })
  empty.setters.get(0)({ loading: false, data: fixture(), error: null })
  const emptyTree = renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree
  const emptyText = textOf(emptyTree).join(' ')
  assert.ok(emptyText.includes('panel.emptyNotRecording'), emptyText.slice(0, 300))
  assert.ok(emptyText.includes('panel.recordThis'))

  // 3. Loaded, populated tree with before/after/manual checkpoints.
  const populated = fixture({
    workspace: { ...fixture().workspace, enabled: true, root: '/home/kali/project' },
    sessions: [
      baseSession({
        recording: true,
        checkpointCount: 3,
        checkpoints: [
          { id: 'cp-1', turn: 1, phase: 'before', seq: 0, createdAt: 1, label: null, prompt: null, hasSnapshot: true, snapshotCwd: '/home/kali/project', files: null, error: null },
          {
            id: 'cp-2',
            turn: 1,
            phase: 'after',
            seq: 9,
            createdAt: 2,
            label: null,
            prompt: 'fix login',
            hasSnapshot: true,
            snapshotCwd: '/home/kali/project',
            files: { total: 3, added: 1, modified: 1, deleted: 1, truncated: false },
            error: null,
          },
          { id: 'cp-3', turn: 2, phase: 'manual', seq: 19, createdAt: 3, label: 'good', prompt: null, hasSnapshot: true, snapshotCwd: '/home/kali/project', files: null, error: null },
        ],
      }),
    ],
  })
  const loaded = renderComponent(runtime, Panel, { sessionId: 'session-x', t })
  loaded.setters.get(0)({ loading: false, data: populated, error: null })
  const loadedText = textOf(renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree).join(' ')
  assert.ok(loadedText.includes('T1'), loadedText.slice(0, 300))
  assert.ok(loadedText.includes('T2'))
  assert.ok(loadedText.includes('panel.rewind'))
  assert.ok(!loadedText.includes('Panel render failed'))

  // 4. Hook order stays stable across renders (React would throw otherwise).
  assert.equal(runtime.hookCount, 30)
})

test('branch structure renders as a node-link tree with lanes and fork edges', () => {
  const { runtime, Boundary } = loadPanel()
  const boundary = new Boundary({ sessionId: 'session-y', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type

  const turn = (id, turnNumber, seq) => ({
    id,
    turn: turnNumber,
    phase: 'after',
    seq,
    createdAt: seq,
    label: null,
    prompt: `turn ${turnNumber}`,
    hasSnapshot: true,
    snapshotCwd: '/home/kali/project',
    files: { total: 1, added: 1, modified: 0, deleted: 0, truncated: false },
    error: null,
  })
  const root = baseSession({
    sessionId: 'session-x',
    title: 'main',
    isCurrent: false,
    recording: true,
    checkpoints: [turn('cp-1', 1, 9), turn('cp-2', 2, 19)],
  })
  const branch = baseSession({
    sessionId: 'session-y',
    title: 'branch',
    isCurrent: true,
    parentSessionId: 'session-x',
    forkAtSeq: 9,
    recording: true,
    checkpoints: [
      {
        id: 'cp-inherited',
        turn: 1,
        phase: 'inherited',
        seq: 9,
        createdAt: 9,
        label: null,
        prompt: null,
        hasSnapshot: true,
        snapshotCwd: '/home/kali/project',
        files: null,
        error: null,
      },
      turn('cp-3', 2, 29),
      turn('cp-4', 3, 39),
    ],
  })
  const data = fixture({
    currentSessionId: 'session-y',
    rootSessionId: 'session-x',
    workspace: { ...fixture().workspace, enabled: true, root: '/home/kali/project' },
    sessions: [root, branch],
  })

  const first = renderComponent(runtime, Panel, { sessionId: 'session-y', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-y', t }).tree
  const elements = elementsOf(tree)

  const cards = elements.filter((el) => typeof el.props?.className === 'string' && /^tb-card(\s|$)/.test(el.props.className))
  assert.ok(cards.length >= 4, `expected several cards, got ${cards.length}`)
  const cardText = cards.map((card) => textOf(card).join(' ')).join(' | ')
  for (const label of ['T1', 'T2', 'T3']) {
    assert.ok(cardText.includes(label), `expected a ${label} card, got ${cardText}`)
  }
  assert.equal(cards.length, 5, 'root 3 cards + branch start + 2 turn cards')

  assert.ok(cardText.includes('main') && cardText.includes('branch'), 'branch names render inside the cards')
  const floatingLabels = elements.filter((el) => el.props?.className?.startsWith('tb-lane-label'))
  assert.equal(floatingLabels.length, 0, 'no detached floating lanes labels remain')

  const forkEdges = elements.filter((el) => el.type === 'path' && typeof el.props?.d === 'string' && el.props.d.includes('C'))
  assert.ok(forkEdges.length >= 1, 'connectors are drawn as curves')
  const forkLink = elements.filter((el) => typeof el.props?.className === 'string' && el.props.className.includes('tb-link') && el.props.className.includes('fork'))
  assert.ok(forkLink.length >= 1, 'the fork edge is distinguished from the chain')
  const currentLinks = elements.filter((el) => typeof el.props?.className === 'string' && el.props.className.includes('tb-link') && el.props.className.includes('current'))
  assert.ok(currentLinks.length >= 1, 'the current branch path is highlighted')

  const onPathCards = cards.filter((card) => card.props.className.includes('onpath'))
  assert.ok(onPathCards.length >= 2, 'cards on the current root→Session path are highlighted')

  // The current branch's latest node is selected and shows rewind actions.
  const text = textOf(tree).join(' ')
  assert.ok(text.includes('panel.rewind'))
  assert.ok(text.includes('detail.title') || text.includes('panel.rewind'))
})

test('cards support double-click jump and a quick branch action', async () => {
  const { runtime, Boundary, opened, requests } = loadPanel()
  const boundary = new Boundary({ sessionId: 'session-y', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type

  const turn = (id, turnNumber, seq) => ({
    id,
    turn: turnNumber,
    phase: 'after',
    seq,
    createdAt: seq,
    label: null,
    prompt: `turn ${turnNumber}`,
    hasSnapshot: true,
    snapshotCwd: '/home/kali/project',
    files: null,
    error: null,
  })
  const data = fixture({
    currentSessionId: 'session-y',
    rootSessionId: 'session-x',
    workspace: { ...fixture().workspace, enabled: true, root: '/home/kali/project' },
    sessions: [
      baseSession({ sessionId: 'session-x', title: 'main', isCurrent: false, recording: true, checkpoints: [turn('cp-1', 1, 9), turn('cp-2', 2, 19)] }),
      baseSession({
        sessionId: 'session-y',
        title: 'branch',
        isCurrent: true,
        parentSessionId: 'session-x',
        forkAtSeq: 9,
        recording: true,
        checkpoints: [turn('cp-3', 2, 29)],
      }),
    ],
  })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-y', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-y', t }).tree
  const elements = elementsOf(tree)
  const cards = elements.filter((el) => typeof el.props?.className === 'string' && /^tb-card(\s|$)/.test(el.props.className))
  assert.ok(cards.length >= 3)
  const cardText = cards.map((card) => textOf(card).join(' ')).join(' | ')
  assert.ok(cardText.includes('tree.branch'), 'cards expose a quick branch action')

  // Double-click a card opens the conversation it belongs to.
  const rootCard = cards.find((card) => textOf(card).join(' ').includes('T1'))
  assert.ok(rootCard, 'found the root T1 card')
  rootCard.props.onDoubleClick({ stopPropagation() {} })
  assert.deepEqual(opened, ['session-x'])

  // The quick branch action calls the Host rewind route in branch-only mode.
  const branchButton = elements.find((el) => el.type === 'button' && el.props?.className === 'tb-card-action')
  assert.ok(branchButton, 'quick branch button rendered')
  branchButton.props.onClick({
    stopPropagation() {},
  })
  await new Promise((resolve) => setTimeout(resolve, 0))
  const actionRequest = requests.find((entry) => String(entry.url).includes('/api/action'))
  assert.ok(actionRequest, 'branch action posts to the Host route')
  const body = JSON.parse(actionRequest.options.body)
  assert.equal(body.action, 'rewind')
  assert.equal(body.mode, 'branch-only')
  assert.equal(body.sessionId, 'session-x')
  assert.equal(typeof body.checkpointId, 'string')

  // Cards also expose the destructive "delete after" action.
  assert.ok(cardText.includes('tree.prune'), 'cards expose the delete-after action')
  const pruneButton = elements.find((el) => el.type === 'button' && typeof el.props?.className === 'string' && el.props.className.includes('tb-card-action danger'))
  assert.ok(pruneButton, 'delete-after button rendered')
  requests.length = 0
  pruneButton.props.onClick({ stopPropagation() {} })
  await new Promise((resolve) => setTimeout(resolve, 0))
  const pruneRequest = requests.find((entry) => String(entry.url).includes('/api/action'))
  assert.ok(pruneRequest, 'delete-after posts to the Host route')
  const pruneBody = JSON.parse(pruneRequest.options.body)
  assert.equal(pruneBody.action, 'prune')
  assert.equal(pruneBody.mode, 'branch-and-files')
  assert.equal(pruneBody.sessionId, 'session-x')
  assert.equal(typeof pruneBody.checkpointId, 'string')
})

test('dragging a card updates its position and remembers it', () => {
  const { runtime, Boundary, storage, windowListeners } = loadPanel()
  const boundary = new Boundary({ sessionId: 'session-x', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type
  const data = fixture({
    workspace: { ...fixture().workspace, enabled: true, root: '/home/kali/project' },
    sessions: [
      baseSession({
        recording: true,
        checkpoints: [
          {
            id: 'cp-1',
            turn: 1,
            phase: 'after',
            seq: 9,
            createdAt: 9,
            label: null,
            prompt: 'drag me',
            hasSnapshot: true,
            snapshotCwd: '/home/kali/project',
            files: null,
            error: null,
          },
        ],
      }),
    ],
  })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-x', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree
  const cards = elementsOf(tree).filter((el) => typeof el.props?.className === 'string' && /^tb-card(\s|$)/.test(el.props.className))
  assert.ok(cards.length >= 1)
  const card = cards[0]
  card.props.onPointerDown({
    button: 0,
    clientX: 100,
    clientY: 100,
    target: { closest: () => null },
    preventDefault() {},
    stopPropagation() {},
  })
  for (const handler of windowListeners.get('pointermove') ?? []) handler({ clientX: 160, clientY: 140 })
  for (const handler of windowListeners.get('pointerup') ?? []) handler({})
  const saved = [...storage.entries()].find(([key]) => key.startsWith('dsh-timeback:card-positions:'))
  assert.ok(saved, 'dragged positions are persisted in localStorage')
  const parsed = JSON.parse(saved[1])
  const moved = Object.values(parsed)[0]
  assert.ok(moved, 'the dragged card has a saved position')
  assert.ok(moved.x > card.props.style.left, 'the card moved right')
  assert.ok(moved.y > card.props.style.top, 'the card moved down')
})

test('a server/client version mismatch offers a reload', () => {
  const { runtime, Boundary, reloads } = loadPanel()
  const boundary = new Boundary({ sessionId: 'session-x', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type
  const data = fixture({ serverVersion: '9.9.9', workspace: { ...fixture().workspace, enabled: true } })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-x', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree
  const text = textOf(tree).join(' ')
  assert.ok(text.includes('panel.staleBuild'), 'stale bundle banner is visible')
  const reloadButton = elementsOf(tree).find(
    (el) => el.type === 'button' && el.props?.className === 'tb-btn danger' && textOf(el).join(' ').includes('panel.reloadPage'),
  )
  assert.ok(reloadButton, 'reload button rendered')
  reloadButton.props.onClick({})
  assert.equal(reloads(), 1)
})

test('edge auto-pan is symmetric on all four sides', () => {
  const { testApi } = loadPanel()
  assert.equal(typeof testApi.edgePanVector, 'function', 'pan helper is exposed to the contract test')
  const bounds = { left: 0, top: 0, right: 400, bottom: 300 }
  const band = 44
  const center = testApi.edgePanVector({ x: 200, y: 150 }, bounds, band)
  assert.ok(center.x === 0 && center.y === 0, 'centre produces no pan')

  const top = testApi.edgePanVector({ x: 200, y: 10 }, bounds, band)
  const bottom = testApi.edgePanVector({ x: 200, y: 290 }, bounds, band)
  assert.ok(top.y > 0, 'top edge pans upward')
  assert.ok(bottom.y < 0, 'bottom edge pans downward')
  assert.ok(Math.abs(Math.abs(top.y) - Math.abs(bottom.y)) < 1e-9, 'top and bottom are symmetric')

  const left = testApi.edgePanVector({ x: 10, y: 150 }, bounds, band)
  const right = testApi.edgePanVector({ x: 390, y: 150 }, bounds, band)
  assert.ok(left.x > 0, 'left edge pans left')
  assert.ok(right.x < 0, 'right edge pans right')
  assert.ok(Math.abs(Math.abs(left.x) - Math.abs(right.x)) < 1e-9, 'left and right are symmetric')

  // Outside the viewport the intensity saturates at exactly the same magnitude.
  for (const outside of [
    { x: 200, y: -80 },
    { x: 200, y: 380 },
    { x: -80, y: 150 },
    { x: 480, y: 150 },
  ]) {
    const vector = testApi.edgePanVector(outside, bounds, band)
    assert.ok(Math.abs(Math.abs(vector.x) + Math.abs(vector.y) - 1) < 1e-9, 'saturates at 1')
  }
  const deepTop = testApi.edgePanVector({ x: 200, y: 0 }, bounds, band)
  assert.ok(deepTop.y > top.y, 'deeper inside the band pans faster')
})

test('the error boundary turns a render crash into a visible message', () => {
  const { Boundary } = loadPanel()
  const instance = new Boundary({ sessionId: 'session-x', t })
  instance.state = { error: new Error('boom') }
  const text = textOf(instance.render()).join(' ')
  assert.ok(text.includes('Panel render failed'))
  assert.ok(text.includes('boom'))
})
