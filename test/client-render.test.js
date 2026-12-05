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
  let effects = []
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
    useEffect(effect) {
      hookIndex += 1
      effects.push(typeof effect === 'function' ? effect : () => {})
    },
    useLayoutEffect() {
      hookIndex += 1
    },
    useCallback(fn) {
      hookIndex += 1
      return fn
    },
    useMemo(fn) {
      hookIndex += 1
      return fn()
    },
  }
  return {
    React,
    start() {
      hookIndex = 0
      effects = []
      return setters
    },
    runEffects() {
      const queued = effects
      effects = []
      for (const effect of queued) effect()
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
function loadPanel(options = {}) {
  let spec
  const runtime = hookRuntime()
  const opened = []
  const requests = []
  const prompts = []
  let reloads = 0
  let refreshes = 0
  const storage = new Map()
  const windowListeners = new Map()
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    setTimeout(callback) {
      callback()
      return 1
    },
    clearTimeout() {},
    setInterval() {
      return 1
    },
    clearInterval() {},
    AbortController: class {
      constructor() {
        this.signal = { aborted: false, addEventListener() {}, removeEventListener() {}, throwIfAborted() {} }
      }
      abort() {
        this.signal.aborted = true
      }
    },
    async fetch(url, options) {
      requests.push({ url, options })
      let extra = {}
      try {
        const body = JSON.parse(options?.body || 'null')
        if (body?.action === 'note-save') {
          extra = { entry: { id: 'nt-new', title: body.title, body: body.body, source: 'user', updatedAt: Date.now() } }
        }
      } catch {
        // Not every request carries JSON.
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return { ok: true, childSessionId: 'child-session', restore: { restored: 1, deleted: 0, skipped: 0, failed: [] }, ...extra }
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
      confirm: options.noConfirm ? undefined : () => true,
      prompt: () => '测试分支名',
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
      setInterval() {
        return 1
      },
      clearInterval() {},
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
    ...(options.desktop ? { dshDesktop: { protocolVersion: 1 } } : {}),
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
    sessions: {
      async using(_target, _options, operation) {
        const binding = {
          session: {
            async loadThrough() {},
            async prompt(content, mode) {
              prompts.push({ content, mode })
              return { ok: true, value: { accepted: true } }
            },
          },
          eventSource: { snapshot: { entries: [] } },
        }
        const reference = { ready: Promise.resolve(binding), binding, release() {} }
        return operation(reference)
      },
      async refresh() {
        refreshes += 1
      },
    },
  })
  const paneSlots = slots.filter((entry) => entry.options.name === 'sidebar.right.pane.tab')
  const panelSlot = paneSlots.find((entry) => entry.options.key === 'dsh-timeback') ?? paneSlots[0]
  const boardSlot = paneSlots.find((entry) => entry.options.key === 'dsh-timeback-board') ?? paneSlots[1]
  return {
    runtime,
    Boundary: panelSlot.component,
    BoardBoundary: boardSlot?.component,
    opened,
    requests,
    prompts,
    storage,
    windowListeners,
    reloads: () => reloads,
    refreshes: () => refreshes,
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
  const { runtime, Boundary, testApi } = loadPanel()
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
  assert.ok(emptyText.includes('panel.workspaceSectionTitle'), 'workspace section summary is visible')
  assert.ok(!emptyText.includes('panel.recordThis'), 'workspace selector stays collapsed by default')
  const summary = elementsOf(emptyTree).find((el) => String(el.props?.className || '') === 'tb-ws-summary')
  assert.ok(summary, 'workspace summary toggle rendered')
  summary.props.onClick()
  const expandedTree = renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree
  assert.ok(textOf(expandedTree).join(' ').includes('panel.recordThisHint'), 'expanded workspace section shows its hint')
  assert.ok(elementsOf(expandedTree).some((el) => el.type === testApi.WorkspacePathSelector), 'folder selector appears after expanding')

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
  assert.equal(runtime.hookCount, 51)
})

test('branch structure renders as a node-link tree with lanes and fork edges', () => {
  const { runtime, Boundary, testApi } = loadPanel()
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


test('manual checkpoints between turns keep chronological card order', () => {
  const { runtime, Boundary, testApi } = loadPanel()
  const boundary = new Boundary({ sessionId: 'session-manual', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type
  const turn = (id, turnNumber, seq, createdAt) => ({
    id,
    turn: turnNumber,
    phase: 'after',
    seq,
    createdAt,
    label: null,
    prompt: `turn ${turnNumber}`,
    hasSnapshot: true,
    snapshotCwd: '/home/kali/project',
    files: { total: 1, added: 1, modified: 0, deleted: 0, truncated: false },
    error: null,
  })
  const manual = {
    id: 'cp-manual',
    turn: null,
    phase: 'manual',
    seq: 14,
    createdAt: 15,
    label: 'manual point',
    prompt: null,
    hasSnapshot: true,
    snapshotCwd: '/home/kali/project',
    files: null,
    error: null,
  }
  const session = baseSession({
    sessionId: 'session-manual',
    recording: true,
    checkpoints: [turn('cp-1', 1, 9, 10), manual, turn('cp-2', 2, 19, 20)],
  })
  const data = fixture({
    currentSessionId: 'session-manual',
    workspace: { ...fixture().workspace, enabled: true },
    sessions: [session],
  })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-manual', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-manual', t }).tree
  const cards = elementsOf(tree).filter((el) => typeof el.props?.className === 'string' && /^tb-card(\s|$)/.test(el.props.className))
  const cardAt = (label) => cards.find((card) => textOf(card).join(' ').includes(label))
  const firstTurn = cardAt('T1')
  const manualCard = cardAt('手动')
  const secondTurn = cardAt('T2')
  assert.ok(firstTurn && manualCard && secondTurn, 'all three cards render')
  assert.ok(firstTurn.props.style.left < manualCard.props.style.left, 'manual checkpoint follows the first turn')
  assert.ok(manualCard.props.style.left < secondTurn.props.style.left, 'the next turn follows the manual checkpoint')

  // The list view uses the same chronological rule for turn-less manuals.
  const rows = testApi.turnRows([turn('cp-1', 1, 9, 10), manual, turn('cp-2', 2, 19, 20)], t)
  assert.deepEqual(rows.rows.map((row) => row.key), ['cp-2', 'cp-manual', 'cp-1'])
})

test('cards support double-click jump and a quick branch action', async () => {
  const { runtime, Boundary, opened, requests, refreshes } = loadPanel()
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
  assert.equal(requests.filter((entry) => String(entry.url).includes('/api/action')).length, 0, 'no action before the branch name is confirmed')
  const promptTree = renderComponent(runtime, Panel, { sessionId: 'session-y', t }).tree
  assert.ok(textOf(promptTree).join(' ').includes('panel.confirmBranchOnly'), 'branch warning is shown in the same dialog as the name input')
  const nameInput = elementsOf(promptTree).find((el) => el.type === 'input' && String(el.props?.value || '').includes('branch'))
  assert.ok(nameInput, 'in-app branch name prompt rendered')
  nameInput.props.onChange({ target: { value: '测试分支名' } })
  const confirmButton = elementsOf(renderComponent(runtime, Panel, { sessionId: 'session-y', t }).tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').includes('panel.createBranch'),
  )
  assert.ok(confirmButton, 'branch name confirm button rendered')
  await confirmButton.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const actionRequest = requests.find((entry) => String(entry.url).includes('/api/action'))
  assert.ok(actionRequest, 'branch action posts to the Host route')
  const body = JSON.parse(actionRequest.options.body)
  assert.equal(body.action, 'rewind')
  assert.equal(body.mode, 'branch-only')
  assert.equal(body.sessionId, 'session-x')
  assert.equal(typeof body.checkpointId, 'string')
  assert.equal(body.name, '测试分支名')
  assert.ok(opened.includes('child-session'), 'the panel switches to the rewound branch after creating it')
  assert.ok(refreshes() > 0, 'the client Session catalog is refreshed before opening the new branch')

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
  assert.ok(saved[0].includes(':ws:'), 'layout storage is workspace-scoped so pruning cannot drop it')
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


test('Markdown helpers render headings, lists, code and strip to one line', () => {
  const { testApi } = loadPanel()
  const nodes = testApi.renderMarkdown('# Title\n\n- one\n- **two**\n\n```js\nconst a = 1\n```\n\n> quote', 'k')
  const types = nodes.map((node) => node.type)
  assert.ok(types.includes('h1'))
  assert.ok(types.includes('ul'))
  assert.ok(types.includes('pre'))
  assert.ok(types.includes('blockquote'))
  const flat = JSON.stringify(nodes)
  assert.ok(flat.includes('two'))
  assert.ok(flat.includes('const a = 1'))
  assert.equal(testApi.stripMarkdown('## Heading\n\n- **bold** item\n\n```\ncode\n```'), 'Heading bold item')
})

test('the global board page lists notes and creates a note', async () => {
  const { runtime, BoardBoundary, requests, testApi, storage } = loadPanel()
  // Simulate an old 680x520 saved dialog size from a previous version.
  storage.set('dsh-timeback:board-dialog-size', JSON.stringify({ width: 680, height: 520 }))
  assert.equal(typeof BoardBoundary, 'function', 'board tab body is registered')
  const boundary = new BoardBoundary({ t })
  boundary.state = { error: null }
  const Board = boundary.render().type

  const first = renderComponent(runtime, Board, { t })
  const firstText = textOf(first.tree).join(' ')
  assert.ok(firstText.includes('board.title'))
  assert.ok(firstText.includes('board.stickyHint'))
  assert.ok(firstText.includes('panel.loading'))

  const entry = { id: 'nt-1', title: 'Plan', body: '## Hello\n\n- **bold** item', source: 'agent', updatedAt: 123 }
  const linkedEntry = { id: 'nt-2', title: 'Linked', body: 'linked body', source: 'user', updatedAt: 124 }
  first.setters.get(0)({
    loading: false,
    board: {
      version: 3,
      entries: [entry, linkedEntry],
      canvas: {
        notes: {
          'nt-1': { x: 12, y: 34, z: 1, color: '#f0c36b' },
          'nt-2': { x: 320, y: 80, z: 2, color: '#7ad3ff' },
        },
        background: [{ kind: 'rect', color: '#ffffff', width: 2, points: [[1, 1], [40, 30]] }],
        drawings: {},
        edges: [{ id: 'eg-1', from: { noteId: 'nt-1', anchor: 'right' }, to: { noteId: 'nt-2', anchor: 'left' }, color: '#7aa2ff' }],
      },
    },
    error: null,
  })
  // The effect that copies board.canvas into local state is not pumped by the
  // hook runtime, so set the canvas state (hook index 4) directly.
  first.setters.get(5)({
    notes: {
      'nt-1': { x: 12, y: 34, z: 1, color: '#f0c36b' },
      'nt-2': { x: 320, y: 80, z: 2, color: '#7ad3ff' },
    },
    background: [{ kind: 'rect', color: '#ffffff', width: 2, points: [[1, 1], [40, 30]] }],
    drawings: {},
    edges: [{ id: 'eg-1', from: { noteId: 'nt-1', anchor: 'right' }, to: { noteId: 'nt-2', anchor: 'left' }, color: '#7aa2ff' }],
  })
  const loaded = renderComponent(runtime, Board, { t }).tree
  const loadedText = textOf(loaded).join(' ')
  assert.ok(loadedText.includes('Plan'))
  assert.ok(loadedText.includes('Hello'))
  assert.ok(loadedText.includes('bold'))
  assert.ok(loadedText.includes('board.sourceAgent'))
  // The sticky canvas and the Markdown reader below it both render.
  const sticky = elementsOf(loaded).find((el) => String(el.props?.className || '').includes('tb-sticky'))
  assert.ok(sticky, 'a sticky note card is rendered')
  assert.ok(String(sticky.props.className).includes('link'), 'agent-created notes become hyperlink stickies')
  assert.ok(elementsOf(loaded).some((el) => String(el.props?.className || '').includes('tb-board-canvas')), 'grid canvas rendered')
  assert.ok(elementsOf(loaded).some((el) => String(el.props?.className || '').includes('tb-board-md-pane')), 'Markdown pane rendered below the canvas')
  assert.ok(elementsOf(loaded).some((el) => el.type === 'rect'), 'shape strokes render as SVG shapes')
  assert.ok(loadedText.includes('board.drawOnStickyOn'), 'sticky drawing toggle is in the toolbar')
  assert.ok(loadedText.includes('board.toolLink'), 'path/link tool is in the toolbar')
  assert.ok(elementsOf(loaded).some((el) => String(el.props?.className || '').includes('tb-board-edge-path')), 'connector edges render as SVG paths')
  const anchors = elementsOf(loaded).filter((el) => String(el.props?.className || '').includes('tb-anchor'))
  assert.equal(anchors.length, 8, 'four anchor points per sticky')
  assert.ok(loadedText.includes('board.center'), 'auto-fit button is in the toolbar')
  assert.ok(loadedText.includes('100%'), 'zoom level is shown')
  const zoomButtons = elementsOf(loaded).filter((el) => el.type === 'button' && ['board.zoomIn', 'board.zoomOut', 'board.zoomReset'].includes(String(el.props?.title || '')))
  assert.equal(zoomButtons.length, 3, 'zoom in/out/reset buttons rendered')
  const stage = elementsOf(loaded).find((el) => String(el.props?.className || '').includes('tb-board-stage'))
  assert.ok(stage, 'scaled stage rendered')
  assert.equal(stage.props.style?.transform, 'scale(1)', 'stage transform carries the zoom')
  assert.equal(sticky.props.style?.left, 12, 'saved sticky position is used')
  assert.equal(sticky.props.style?.width, 232, 'sticky default width is applied')
  assert.equal(sticky.props.style?.height, 176, 'sticky default height is applied')
  assert.ok(elementsOf(loaded).some((el) => String(el.props?.className || '').includes('tb-sticky-resize')), 'sticky has a resize handle')
  const stickyMd = elementsOf(loaded).find((el) => String(el.props?.className || '') === 'tb-sticky-md')
  assert.ok(stickyMd, 'sticky body renders Markdown preview')
  assert.ok(elementsOf(stickyMd).some((el) => el.type === 'h2'), 'sticky markdown heading rendered')
  assert.ok(elementsOf(stickyMd).some((el) => el.type === 'strong'), 'sticky markdown bold rendered')
  assert.ok(loadedText.includes('board.commonShapes'), 'grouped shape dropdown is in the toolbar')
  assert.ok(loadedText.includes('board.brushSize'), 'brush size control is in the toolbar')
  const shapeButton = elementsOf(loaded).find((el) => el.type === 'button' && textOf(el).join(' ').includes('board.commonShapes'))
  assert.ok(shapeButton, 'shape dropdown button rendered')
  shapeButton.props.onClick({})
  const shapeMenuTree = renderComponent(runtime, Board, { t }).tree
  const shapeMenuText = textOf(shapeMenuTree).join(' ')
  assert.ok(shapeMenuText.includes('board.shapeRect') && shapeMenuText.includes('board.shapeTriangle'), 'shape menu lists common shapes')
  assert.equal(testApi.boardEdgePath([0, 0], [100, 50]), testApi.boardEdgePath([100, 50], [0, 0]), 'edge path is direction independent')

  // Dedicated colour panel: native picker, RGB sliders, common and recent colours.
  const colorButton = elementsOf(shapeMenuTree).find((el) => String(el.props?.className || '') === 'tb-color-btn')
  assert.ok(colorButton, 'colour button rendered')
  colorButton.props.onClick({})
  const colorTree = renderComponent(runtime, Board, { t }).tree
  const colorText = textOf(colorTree).join(' ')
  assert.ok(colorText.includes('board.commonColors') && colorText.includes('board.rgb') && colorText.includes('board.eyedropper'), 'colour panel controls render')
  assert.ok(elementsOf(colorTree).some((el) => el.props?.type === 'color'), 'native RGB colour input rendered')
  assert.ok(elementsOf(colorTree).filter((el) => el.props?.type === 'range').length >= 3, 'R/G/B sliders rendered')
  assert.ok(elementsOf(colorTree).filter((el) => String(el.props?.className || '') === '' && el.type === 'button' && /^#[0-9a-f]{6}$/i.test(String(el.props?.title || ''))).length >= 10, 'common colour swatches rendered')
  // Adjusting RGB changes the ink but must NOT populate the recent list.
  const eyedropper = elementsOf(colorTree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('board.eyedropper'))
  assert.ok(eyedropper, 'eyedropper button rendered')
  eyedropper.props.onClick({})
  const afterEyedropper = renderComponent(runtime, Board, { t }).tree
  assert.ok(textOf(afterEyedropper).join(' ').includes('board.eyedropperUnsupported'), 'unsupported eyedropper explains itself')
  const rgbSlider = elementsOf(colorTree).find((el) => el.props?.type === 'range' && String(el.props?.['aria-label'] || '').includes('board.rgb'))
  assert.ok(rgbSlider, 'RGB slider rendered')
  rgbSlider.props.onChange({ target: { value: '17' } })
  const afterSlider = textOf(renderComponent(runtime, Board, { t }).tree).join(' ')
  assert.ok(!afterSlider.includes('board.recentColors'), 'RGB adjustment alone does not add a recent colour')

  // New sticky -> save posts to note-save with the Markdown body.
  // The agent hyperlink sticky opens the Markdown reader overlay.
  const linkSticky = elementsOf(loaded).find((el) => String(el.props?.className || '').includes('tb-sticky-linkline'))
  assert.ok(linkSticky, 'agent sticky exposes an open-md link')
  linkSticky.props.onClick({ stopPropagation() {} })
  const readerTree = renderComponent(runtime, Board, { t }).tree
  const readerText = textOf(readerTree).join(' ')
  assert.ok(readerText.includes('board.close'), 'reader overlay renders with a close button')
  assert.ok(readerText.includes('Hello'), 'reader overlay renders the Markdown body')
  const closeReader = elementsOf(readerTree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('board.close'))
  assert.ok(closeReader, 'reader close button rendered')
  closeReader.props.onClick({})

  const newButton = elementsOf(renderComponent(runtime, Board, { t }).tree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('board.newSticky'))
  assert.ok(newButton, 'new note button rendered')
  newButton.props.onClick({})
  const editing = renderComponent(runtime, Board, { t }).tree
  const dialog = elementsOf(editing).find((el) => String(el.props?.className || '').includes('tb-board-dialog'))
  assert.ok(dialog, 'note dialog rendered')
  assert.ok(Number.isFinite(dialog.props.style?.width), 'dialog has a bounded width instead of stretching')
  assert.ok(dialog.props.style.width > 680, 'old 680px default migrates to the larger responsive dialog')
  assert.ok(Number.isFinite(dialog.props.style?.height), 'dialog has a bounded height')
  const overlay = elementsOf(editing).find((el) => String(el.props?.className || '').includes('tb-overlay'))
  assert.ok(String(overlay?.props?.className || '').includes('center'), 'dialog overlay centers the panel')
  const handles = elementsOf(editing).filter((el) => String(el.props?.className || '').includes('tb-resize-handle'))
  assert.equal(handles.length, 3, 'right, bottom and corner resize handles are rendered')
  assert.equal(typeof handles[0].props.onPointerDown, 'function')
  const editor = elementsOf(editing).find((el) => el.type === testApi.MarkdownEditor)
  assert.ok(editor, 'Markdown editor rendered in the new-sticky dialog')
  const colorButtons = elementsOf(editing).filter((el) => String(el.props?.className || '').includes('tb-sticky-color-btn'))
  assert.equal(colorButtons.length, 6, 'sticky colour choices rendered in the note dialog')
  const defaultColor = colorButtons.find((el) => String(el.props?.className || '').includes(' on'))
  assert.equal(defaultColor?.props?.title, '#ffffff', 'new stickies default to white')
  const blueColor = colorButtons.find((el) => el.props?.title === '#7ad3ff')
  assert.ok(blueColor, 'colour swatch rendered')
  blueColor.props.onClick()
  const afterColor = renderComponent(runtime, Board, { t }).tree
  const previewChip = elementsOf(afterColor).find((el) => String(el.props?.className || '') === 'tb-sticky-color-preview')
  assert.equal(previewChip?.props?.style?.background, '#7ad3ff', 'dialog preview shows the selected sticky colour')
  const customColorInput = elementsOf(afterColor).find((el) => String(el.props?.className || '') === 'tb-sticky-color-input')
  assert.equal(customColorInput?.props?.style?.width, 30, 'custom sticky colour picker has a fixed visible width')
  const editorAfterColor = elementsOf(afterColor).find((el) => el.type === testApi.MarkdownEditor)
  editorAfterColor.props.onChange('# Fresh note')
  const saveButton = elementsOf(renderComponent(runtime, Board, { t }).tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').includes('board.save'),
  )
  assert.ok(saveButton, 'save button rendered')
  await saveButton.props.onClick({})
  await new Promise((resolve) => setImmediate(resolve))
  const posted = requests.find((entry) => {
    try {
      return JSON.parse(entry.options.body).action === 'note-save'
    } catch {
      return false
    }
  })
  assert.ok(posted, 'note-save request was sent')
  const saveBody = JSON.parse(posted.options.body)
  assert.equal(saveBody.action, 'note-save')
  assert.equal(saveBody.body, '# Fresh note')
  const layoutSave = requests.map((entry) => {
    try {
      return JSON.parse(entry.options.body)
    } catch {
      return null
    }
  }).find((body) => body?.action === 'board-canvas')
  assert.ok(layoutSave, 'new sticky layout saved')
  assert.equal(layoutSave.canvas.notes['nt-new']?.color, '#7ad3ff', 'chosen colour becomes the sticky background')

  assert.equal(runtime.hookCount, 45)
})

test('cards show a Markdown note and the editor saves it', async () => {
  const { runtime, Boundary, requests, testApi } = loadPanel()
  const boundary = new Boundary({ sessionId: 'session-note', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type

  const checkpoint = {
    id: 'cp-note',
    turn: 1,
    phase: 'after',
    seq: 9,
    createdAt: 2,
    label: null,
    prompt: 'fix login',
    note: '**root cause** found',
    hasSnapshot: true,
    snapshotCwd: '/home/kali/project',
    files: null,
    error: null,
  }
  const data = fixture({
    workspace: { ...fixture().workspace, enabled: true },
    sessions: [baseSession({ sessionId: 'session-note', recording: true, checkpoints: [checkpoint] })],
  })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-note', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-note', t }).tree
  const flat = textOf(tree).join(' ')
  assert.ok(flat.includes('root cause found'), 'the note preview is rendered on the card')
  const noteButton = elementsOf(tree).find((el) => el.type === 'button' && String(el.props?.className || '').includes('tb-card-editnote'))
  assert.ok(noteButton, 'the card has a note button')
  noteButton.props.onClick({ stopPropagation() {} })
  const editing = renderComponent(runtime, Panel, { sessionId: 'session-note', t }).tree
  const noteEditor = elementsOf(editing).find((el) => el.type === testApi.MarkdownEditor)
  assert.ok(noteEditor, 'the Markdown note editor is open')
  assert.equal(noteEditor.props.value, '**root cause** found')
  noteEditor.props.onChange('updated note')
  const saveButton = elementsOf(renderComponent(runtime, Panel, { sessionId: 'session-note', t }).tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').includes('note.save'),
  )
  assert.ok(saveButton, 'save button rendered')
  await saveButton.props.onClick({})
  await new Promise((resolve) => setImmediate(resolve))
  const posted = requests.filter((entry) => String(entry.url).includes('timeback/api/action')).at(-1)
  assert.ok(posted, 'card-note request was sent')
  const cardBody = JSON.parse(posted.options.body)
  assert.equal(cardBody.action, 'card-note')
  assert.equal(cardBody.checkpointId, 'cp-note')
  assert.equal(cardBody.note, 'updated note')
})


test('Markdown editor is WYSIWYG with a formatting toolbar, colour and preview', () => {
  const { runtime, testApi } = loadPanel()
  let captured = '# 标题\n\n- **你好**\n\n<span style="color:#ff6600">彩色</span>'
  const render = () => renderComponent(runtime, testApi.MarkdownEditor, { value: captured, onChange: (next) => { captured = next }, t })
  let tree = render().tree
  const buttonTitles = elementsOf(tree).filter((el) => el.type === 'button').map((el) => String(el.props?.title || ''))
  for (const key of ['md.bold', 'md.italic', 'md.strike', 'md.inlineCode', 'md.codeBlock', 'md.bullet', 'md.numbered', 'md.task', 'md.quote', 'md.link', 'md.hr']) {
    assert.ok(buttonTitles.includes(key), `${key} toolbar button rendered`)
  }
  const modeText = textOf(tree).join(' ')
  for (const key of ['md.rich', 'md.source', 'md.preview']) assert.ok(modeText.includes(key), `${key} mode tab rendered`)
  assert.ok(modeText.includes('md.color'), 'text-colour label rendered')
  const colorSwatches = elementsOf(tree).filter((el) => String(el.props?.className || '') === 'tb-md-color')
  assert.equal(colorSwatches.length, 8, 'all eight text-colour swatches visible')
  const customColor = elementsOf(tree).find((el) => String(el.props?.className || '') === 'tb-md-color-custom')
  assert.ok(customColor, 'custom colour group pinned to the right side of the colour row')
  const colorInput = elementsOf(tree).find((el) => el.props?.type === 'color')
  assert.ok(colorInput, 'custom colour picker rendered')
  assert.equal(colorInput.props.style?.width, 30, 'custom colour picker has an explicit visible width')

  // WYSIWYG is the default: one editable document, no separate textarea/block preview.
  const rich = elementsOf(tree).find((el) => el.props?.contentEditable === true)
  assert.ok(rich, 'contenteditable rich document rendered')
  assert.ok(String(rich.props.className || '').includes('tb-md-rich'))
  assert.ok(!elementsOf(tree).some((el) => el.type === 'textarea'), 'no raw textarea in rich mode')
  assert.ok(!modeText.includes('L1'), 'no block line labels')

  // Source tab keeps the Markdown editing helpers.
  const sourceTab = elementsOf(tree).find((el) => el.type === 'button' && textOf(el).join(' ').trim() === 'md.source')
  assert.ok(sourceTab, 'source tab rendered')
  sourceTab.props.onClick({})
  tree = render().tree
  const area = elementsOf(tree).find((el) => el.type === 'textarea')
  assert.ok(area, 'source textarea rendered in source mode')
  assert.equal(area.props.value, captured)
  const bold = elementsOf(tree).find((el) => el.type === 'button' && String(el.props?.title || '') === 'md.bold')
  bold.props.onClick({})
  assert.ok(captured.endsWith('****'), 'source-mode bold inserts the Markdown marker pair')

  // The link toolbar opens an in-app link bar (desktop webviews have no window.prompt).
  const richTab = elementsOf(tree).find((el) => el.type === 'button' && textOf(el).join(' ').trim() === 'md.rich')
  richTab.props.onClick({})
  tree = render().tree
  const linkButton = elementsOf(tree).find((el) => el.type === 'button' && String(el.props?.title || '') === 'md.link')
  assert.ok(linkButton, 'link toolbar button rendered')
  linkButton.props.onClick()
  tree = render().tree
  const linkInput = elementsOf(tree).find((el) => el.type === 'input' && String(el.props?.className || '') === 'tb-md-link-input')
  assert.ok(linkInput, 'in-app link input rendered instead of window.prompt')
  linkInput.props.onChange({ target: { value: 'https://example.com' } })
  const linkConfirm = elementsOf(render().tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').trim() === 'panel.confirm',
  )
  linkConfirm.props.onClick()
  assert.ok(!elementsOf(render().tree).some((el) => String(el.props?.className || '') === 'tb-md-link-input'), 'link bar closes after confirming')

  // Preview is one continuous document (no per-block borders/line labels) and
  // renders the colour span.
  const previewTab = elementsOf(tree).find((el) => el.type === 'button' && textOf(el).join(' ').trim() === 'md.preview')
  previewTab.props.onClick({})
  tree = render().tree
  const previewText = textOf(tree).join(' ')
  assert.ok(previewText.includes('标题') && previewText.includes('你好') && previewText.includes('彩色'), 'preview renders the document')
  assert.ok(!previewText.includes('L1'), 'continuous preview has no line labels')
  assert.ok(elementsOf(tree).some((el) => el.props?.style?.color === '#ff6600'), 'coloured Markdown text is rendered')
  assert.equal(runtime.hookCount, 9)
})

test('Markdown <-> editor HTML conversions keep formatting and colours', () => {
  const { testApi } = loadPanel()
  const html = testApi.markdownToEditorHtml('# 标题\n\n**你好**\n\n- 一\n- 二\n\n<span style="color:#ff6600">彩色</span>')
  assert.ok(html.includes('<h1>标题</h1>'), 'heading converted')
  assert.ok(html.includes('<strong>你好</strong>'), 'bold converted')
  assert.ok(html.includes('<ul><li>一</li><li>二</li></ul>'), 'list converted')
  assert.ok(html.includes('<span style="color:#ff6600">彩色</span>'), 'colour span preserved')

  const text = (value) => ({ nodeType: 3, nodeValue: value, childNodes: [] })
  const element = (tag, attrs = {}, children = []) => ({
    nodeType: 1,
    tagName: tag,
    nodeName: tag,
    childNodes: children,
    style: attrs.style || {},
    getAttribute: (name) => (name in attrs ? attrs[name] : null),
  })
  const root = element('DIV', {}, [
    element('P', {}, [text('你好 '), element('STRONG', {}, [text('世界')]), element('SPAN', { style: { color: '#ff6600' } }, [text('彩色')])]),
    element('UL', {}, [element('LI', {}, [text('一')]), element('LI', {}, [text('二')])]),
  ])
  const markdown = testApi.domToMarkdown(root)
  assert.ok(markdown.includes('**世界**'), 'bold serialized back to Markdown')
  assert.ok(markdown.includes('<span style="color:#ff6600">彩色</span>'), 'colour serialized back to Markdown')

  // Browsers sometimes emit rgb()/rgba() from execCommand/foreColor; normalize it.
  const rgbRoot = element('DIV', {}, [element('P', {}, [element('SPAN', { style: { color: 'rgb(255, 0, 0)' } }, [text('红色')])])])
  assert.ok(testApi.domToMarkdown(rgbRoot).includes('<span style="color:#ff0000">红色</span>'), 'rgb() colour serialized to hex')
  const rgbHtml = testApi.markdownToEditorHtml('<span style="color: rgb(0, 128, 255)">蓝色</span>')
  assert.ok(rgbHtml.includes('color:#0080ff'), 'rgb() in stored Markdown becomes a safe hex span')
  const rgbNodes = testApi.renderMarkdown('<span style="color: rgb(255, 0, 0)">红色</span>', 'rgb')
  const coloredSpan = JSON.stringify(rgbNodes)
  assert.ok(coloredSpan.includes('"#ff0000"'), 'stored rgb colour renders as a coloured span')
  assert.ok(markdown.includes('- 一') && markdown.includes('- 二'), 'list serialized back to Markdown')
  assert.equal(testApi.domToMarkdown(element('DIV', {}, [element('P', {}, [text('你好')])])), '你好', 'a single typed line serializes exactly once')
})


test('workspace path selector lists folders/files and saves the checked subset', async () => {
  const { runtime, testApi, requests } = loadPanel()
  const workspace = { cwd: '/home/kali/project', mode: 'workspace', enabled: true, exists: true, excludePaths: [] }
  const first = renderComponent(runtime, testApi.WorkspacePathSelector, { sessionId: 'session-sel', workspace, t })
  first.setters.get(0)({
    loading: false,
    entries: [
      { path: 'src', type: 'dir' },
      { path: 'src/a.js', type: 'file' },
      { path: 'README.md', type: 'file' },
    ],
    excludePaths: [],
    error: '',
    saving: false,
  })
  const tree = renderComponent(runtime, testApi.WorkspacePathSelector, { sessionId: 'session-sel', workspace, t }).tree
  const text = textOf(tree).join(' ')
  assert.ok(text.includes('panel.recordThis'), 'select-all master label rendered')
  assert.ok(text.includes('src') && text.includes('README.md'), 'top-level folders and files are listed')
  assert.ok(!text.includes('src/a.js'), 'folders start collapsed instead of auto-expanding')
  const caret = elementsOf(tree).find((el) => String(el.props?.className || '') === 'tb-ws-caret')
  assert.ok(caret, 'folder expand/collapse caret rendered')
  assert.equal(caret.props['aria-expanded'], false)
  let checkboxes = elementsOf(tree).filter((el) => el.type === 'input' && el.props?.type === 'checkbox')
  assert.equal(checkboxes.length, 3, 'master checkbox plus visible top-level entries')
  assert.equal(checkboxes[0].props.checked, true, 'select all starts checked')
  assert.deepEqual(checkboxes.slice(1).map((el) => el.props.checked), [true, true])

  caret.props.onClick()
  const expandedTree = renderComponent(runtime, testApi.WorkspacePathSelector, { sessionId: 'session-sel', workspace, t }).tree
  const expandedText = textOf(expandedTree).join(' ')
  assert.ok(expandedText.includes('src/a.js'), 'clicking the caret expands the folder')
  const expandedCaret = elementsOf(expandedTree).find((el) => String(el.props?.className || '') === 'tb-ws-caret')
  assert.equal(expandedCaret.props['aria-expanded'], true)
  const checkboxesExpanded = elementsOf(expandedTree).filter((el) => el.type === 'input' && el.props?.type === 'checkbox')
  assert.equal(checkboxesExpanded.length, 4, 'child file becomes visible when expanded')

  // Unchecking a file stores it as an excluded path.
  await checkboxesExpanded[3].props.onChange({ target: { checked: false } })
  await new Promise((resolve) => setImmediate(resolve))
  const save = requests.find((entry) => JSON.parse(entry.options.body).action === 'set-workspace-paths')
  assert.ok(save, 'selection saved through the action route')
  assert.deepEqual(JSON.parse(save.options.body).excludePaths, ['README.md'])
  assert.equal(runtime.hookCount, 5)
})

test('workspace path selector enables recording from the select-all master', async () => {
  const { runtime, testApi, requests } = loadPanel()
  const workspace = { cwd: '/home/kali/project', mode: 'workspace', enabled: false, exists: true, excludePaths: [] }
  const tree = renderComponent(runtime, testApi.WorkspacePathSelector, { sessionId: 'session-sel', workspace, t }).tree
  const master = elementsOf(tree).find((el) => el.type === 'input' && el.props?.type === 'checkbox')
  assert.ok(master, 'master checkbox rendered while recording is off')
  await master.props.onChange({ target: { checked: true } })
  await new Promise((resolve) => setImmediate(resolve))
  const actions = requests.map((entry) => JSON.parse(entry.options.body).action)
  assert.ok(actions.includes('set-workspace'), 'master enables workspace recording')
  assert.ok(actions.includes('set-workspace-paths'), 'master selects all paths')
})

test('the error boundary turns a render crash into a visible message', () => {
  const { Boundary } = loadPanel()
  const instance = new Boundary({ sessionId: 'session-x', t })
  instance.state = { error: new Error('boom') }
  const text = textOf(instance.render()).join(' ')
  assert.ok(text.includes('Panel render failed'))
  assert.ok(text.includes('boom'))
})

test('dragging cards together files them into a folder and layout collapses them', () => {
  const { runtime, testApi } = loadPanel()
  const card = (key, sessionId = 'session-x') => ({ key, kind: 'turn', sessionId, x: 10, y: 20 })
  const folderCard = (id, members, sessionId = 'session-x') => ({
    key: `folder:${sessionId}:${id}`,
    kind: 'folder',
    folderId: id,
    members,
    sessionId,
    x: 10,
    y: 20,
  })

  let folders = testApi.mergeCardFolder([], card('session-x:turn:1'), card('session-x:turn:2'))
  assert.equal(folders.length, 1)
  assert.equal(folders[0].members.join(','), 'session-x:turn:2,session-x:turn:1')

  // Dropping another card onto the folder grows it.
  folders = testApi.mergeCardFolder(folders, card('session-x:turn:3'), folderCard(folders[0].id, folders[0].members))
  assert.equal(folders.length, 1)
  assert.equal(folders[0].members.length, 3)

  // Two folders merge; cross-session drops are a no-op.
  const other = testApi.mergeCardFolder([], card('a:turn:1'), card('a:turn:2'))
  const merged = testApi.mergeCardFolder([...folders, ...other], folderCard(folders[0].id, folders[0].members), folderCard(other[0].id, other[0].members))
  assert.equal(merged.length, 1)
  assert.equal(merged[0].members.length, 5)
  const before = testApi.mergeCardFolder([], card('a:turn:1'), card('a:turn:2'))
  assert.equal(testApi.mergeCardFolder(before, card('a:turn:3'), card('b:turn:9', 'session-b')), before)

  const session = baseSession({
    sessionId: 'session-x',
    recording: true,
    checkpoints: [
      { id: 'cp-1', turn: 1, phase: 'after', seq: 9, createdAt: 1, hasSnapshot: true, prompt: 'one', files: null, error: null },
      { id: 'cp-2', turn: 2, phase: 'after', seq: 19, createdAt: 2, hasSnapshot: true, prompt: 'two', files: null, error: null },
      { id: 'cp-3', turn: 3, phase: 'after', seq: 29, createdAt: 3, hasSnapshot: true, prompt: 'three', files: null, error: null },
    ],
  })
  const layout = testApi.layoutTree([session], 'session-x', {}, [
    { id: 'fold-1', name: '登录重构', members: ['session-x:turn:1', 'session-x:turn:2'], x: 40, y: 50 },
  ])
  const folder = layout.cards.find((item) => item.kind === 'folder')
  assert.ok(folder, 'folder card replaces its members')
  assert.equal(folder.folderName, '登录重构')
  assert.equal(folder.label, '登录重构')
  assert.equal(folder.members.length, 2)
  assert.equal(folder.x, 40)
  assert.equal(layout.cards.some((item) => item.key === 'session-x:turn:1'), false)
  assert.equal(layout.cards.some((item) => item.key === 'session-x:turn:3'), true)

  let unpacked = null
  const tree = renderComponent(runtime, testApi.CanvasFolderCard, {
    card: folder,
    t,
    onUnpackFolder: (folderId) => {
      unpacked = folderId
    },
  }).tree
  const unpackButton = elementsOf(tree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('tree.unpack'))
  assert.ok(unpackButton, 'folder card exposes an unpack action')
  unpackButton.props.onClick({ stopPropagation() {} })
  assert.equal(unpacked, 'fold-1')

  // Expanded folders list full member names (no truncation) and each row can be
  // dragged out; a folder with fewer than two members dissolves.
  const longPrompt = '这是一个很长很长的对话名称，用来确认卡片夹展开后不会省略关键信息'
  const expandedFolder = {
    ...folder,
    members: [
      { ...folder.members[0], label: 'T1', prompt: longPrompt },
      { ...folder.members[1], label: 'T2', prompt: 'second prompt' },
      { key: 'session-x:turn:9', kind: 'turn', label: 'T9', prompt: 'ninth', sessionId: 'session-x', x: 0, y: 0, checkpoints: [] },
    ],
  }
  let dragged = null
  const expandedTree = renderComponent(runtime, testApi.CanvasFolderCard, {
    card: expandedFolder,
    t,
    expanded: true,
    onToggleFolder: () => {},
    onMemberDragStart: (event, folderCard, member) => {
      dragged = { folderId: folderCard.folderId, memberKey: member.key }
    },
  }).tree
  const expandedText = textOf(expandedTree).join(' ')
  assert.ok(expandedText.includes(longPrompt), 'full member name is shown in the expanded folder')
  const rows = elementsOf(expandedTree).filter((el) => String(el.props?.className || '') === 'tb-folder-row')
  assert.equal(rows.length, 3, 'all members listed when expanded')
  rows[0].props.onPointerDown({ button: 0, preventDefault() {}, stopPropagation() {} })
  assert.equal(dragged?.memberKey, folder.members[0].key, 'dragging a row starts a member detach gesture')

  let renameStarted = null
  const renamedTree = renderComponent(runtime, testApi.CanvasFolderCard, {
    card: folder,
    t,
    onRenameStart: (folderId) => {
      renameStarted = folderId
    },
  }).tree
  assert.ok(textOf(renamedTree).join(' ').includes('登录重构'), 'custom folder name is displayed')
  const renameButton = elementsOf(renamedTree).find((el) => String(el.props?.className || '') === 'tb-folder-rename')
  assert.ok(renameButton, 'rename button rendered')
  renameButton.props.onClick({ stopPropagation() {} })
  assert.equal(renameStarted, 'fold-1')
  let committed = ''
  const renamingTree = renderComponent(runtime, testApi.CanvasFolderCard, {
    card: folder,
    t,
    renaming: true,
    renameDraft: '临时名',
    onRenameChange: () => {},
    onRenameCommit: () => {
      committed = 'yes'
    },
    onRenameCancel: () => {},
  }).tree
  const nameInput = elementsOf(renamingTree).find((el) => el.type === 'input' && String(el.props?.className || '') === 'tb-folder-name-input')
  assert.ok(nameInput, 'inline rename input rendered')
  nameInput.props.onKeyDown({ key: 'Enter', stopPropagation() {} })
  assert.equal(committed, 'yes')

  const mergedNames = testApi.mergeCardFolder(
    [],
    { key: 'c', kind: 'turn', sessionId: 's', x: 1, y: 2 },
    { key: 'd', kind: 'turn', sessionId: 's', x: 3, y: 4 },
  )
  assert.equal(mergedNames[0].name, '卡片夹', 'new folders get a default name')
  assert.equal(testApi.renameCardFolder([{ id: 'n1', members: ['a', 'b'] }], 'n1', '新名字')[0].name, '新名字')
  assert.equal(testApi.renameCardFolder([{ id: 'n1', name: '旧名', members: ['a', 'b'] }], 'n1', '   ')[0].name, '卡片夹')
  const many = [
    { id: 'f1', members: ['a', 'b', 'c'] },
    { id: 'f2', members: ['x', 'y'] },
  ]
  const removedOne = testApi.removeFolderMember(many, 'f1', 'b')
  assert.equal(removedOne.find((entry) => entry.id === 'f1').members.length, 2)
  const dissolved = testApi.removeFolderMember(many, 'f2', 'y')
  assert.equal(dissolved.some((entry) => entry.id === 'f2'), false)
  assert.equal(testApi.removeFolderMember(many, 'missing', 'a'), many)
})

test('dragging over a card shows the folder slot and dims the target', () => {
  const { runtime, testApi } = loadPanel()
  const card = (key, x) => ({
    key,
    kind: 'turn',
    label: key,
    sessionId: 'session-x',
    sessionTitle: 'main',
    lane: 0,
    color: '#4d7cfe',
    x,
    y: 20,
    prompt: `prompt ${key}`,
    note: null,
    checkpoints: [],
    onPath: true,
    createdAt: 1,
  })
  const layout = { cards: [card('a', 10), card('b', 300)], links: [], width: 700, height: 300, lanes: [], byId: new Map(), currentKey: 'a', truncated: false }
  const noop = () => {}
  const tree = renderComponent(runtime, testApi.TreeCanvas, {
    layout,
    t,
    selectedKey: null,
    onSelect: noop,
    onOpen: noop,
    onBranch: noop,
    onNote: noop,
    onDragStart: noop,
    onUnpackFolder: noop,
    dropTargetKey: 'a',
    folding: { sourceKey: 'b', targetKey: 'a' },
    doodleMode: true,
    doodles: [{ color: '#ff5f56', width: 3, points: [[10, 10], [40, 30]] }],
    onToggleDoodle: noop,
    onClearDoodles: noop,
    onDoodlePointerDown: noop,
    onResetLayout: noop,
    autoPan: true,
    panSpeed: 'normal',
    onToggleAutoPan: noop,
    onCyclePanSpeed: noop,
    expanded: false,
    onToggleExpand: noop,
    suppressClickRef: { current: false },
    viewportRef: { current: null },
    worldRef: { current: null },
    onPointerDown: noop,
    onZoomIn: noop,
    onZoomOut: noop,
    onFit: noop,
    zoom: 1,
  }).tree
  const slot = elementsOf(tree).find((el) => String(el.props?.className || '') === 'tb-folder-slot')
  assert.ok(slot, 'drop slot appears under the hovered card')
  assert.equal(slot.props.style?.width, 256, 'slot has the folder footprint')
  const cards = elementsOf(tree).filter((el) => typeof el.props?.className === 'string' && /^tb-card(\s|$)/.test(el.props.className))
  const target = cards.find((el) => el.props['data-card-key'] === 'a')
  const source = cards.find((el) => el.props['data-card-key'] === 'b')
  assert.ok(String(target.props.className).includes('tb-drop-target'), 'hovered card is dimmed/scaled')
  assert.ok(String(target.props.className).includes('tb-folding'), 'target participates in the fold animation')
  assert.ok(String(source.props.className).includes('tb-folding'), 'dragged card shrinks while folding')
  const doodleLayer = elementsOf(tree).find((el) => String(el.props?.className || '').includes('tb-tree-doodles'))
  assert.ok(doodleLayer, 'tree doodle layer rendered')
  const doodleLine = elementsOf(doodleLayer).find((el) => el.type === 'path' && typeof el.props?.d === 'string' && el.props.d.startsWith('M '))
  assert.ok(doodleLine, 'saved doodle stroke rendered as a smooth path')
  assert.equal(doodleLine.props.stroke, '#ff5f56')
  assert.ok(textOf(tree).join(' ').includes('tree.doodleOn'), 'doodle toolbar toggle rendered')
})

test('sticky editors auto-save when clicking outside and scope requests by session', async () => {
  const { runtime, BoardBoundary, requests, testApi } = loadPanel()
  const boundary = new BoardBoundary({ sessionId: 'session-board', t })
  boundary.state = { error: null }
  const Board = boundary.render().type
  const first = renderComponent(runtime, Board, { t, sessionId: 'session-board' })
  first.setters.get(0)({
    loading: false,
    board: { version: 1, entries: [], canvas: { notes: {}, background: [], drawings: {}, edges: [] } },
    error: null,
  })
  const tree = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const newButton = elementsOf(tree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('board.newSticky'))
  newButton.props.onClick({})
  const editing = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const markdownEditor = elementsOf(editing).find((el) => el.type === testApi.MarkdownEditor)
  markdownEditor.props.onChange('# auto saved')
  const overlay = elementsOf(renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree).find((el) => String(el.props?.className || '').includes('tb-overlay'))
  assert.ok(overlay?.props?.onClick, 'dialog overlay has an outside-click handler')
  await overlay.props.onClick({ stopPropagation() {} })
  await new Promise((resolve) => setImmediate(resolve))
  const saved = requests.map((entry) => {
    try {
      return JSON.parse(entry.options.body)
    } catch {
      return null
    }
  }).find((body) => body?.action === 'note-save')
  assert.ok(saved, 'outside click saves the draft')
  assert.equal(saved.body, '# auto saved')
  assert.equal(saved.sessionId, 'session-board', 'the save is scoped to the workspace')
})

test('canvas cards expose a direct rewind action', () => {
  const { runtime, testApi } = loadPanel()
  const checkpoint = { id: 'cp-1', turn: 1, phase: 'after', seq: 9, createdAt: 1, hasSnapshot: true, prompt: 'one', files: null, error: null }
  const card = {
    key: 'session-x:turn:1',
    kind: 'turn',
    label: 'T1',
    sessionId: 'session-x',
    sessionTitle: 'main',
    lane: 0,
    color: '#4d7cfe',
    x: 10,
    y: 20,
    turn: 1,
    prompt: 'one',
    note: null,
    checkpoints: [checkpoint],
    onPath: true,
    createdAt: 1,
  }
  const layout = { cards: [card], links: [], width: 500, height: 300, lanes: [], byId: new Map([['session-x', { title: 'main' }]]), currentKey: card.key, truncated: false }
  const noop = () => {}
  let rewound = null
  const tree = renderComponent(runtime, testApi.TreeCanvas, {
    layout,
    t,
    selectedKey: card.key,
    onSelect: noop,
    onOpen: noop,
    onBranch: noop,
    onPrune: noop,
    onNote: noop,
    onDragStart: noop,
    onUnpackFolder: noop,
    onRewind: (targetCard, targetCheckpoint) => {
      rewound = { card: targetCard.key, checkpoint: targetCheckpoint.id }
    },
    dropTargetKey: null,
    folding: null,
    expandedFolderId: null,
    onToggleFolder: noop,
    onMemberDragStart: noop,
    onResetLayout: noop,
    autoPan: true,
    panSpeed: 'normal',
    onToggleAutoPan: noop,
    onCyclePanSpeed: noop,
    expanded: false,
    onToggleExpand: noop,
    suppressClickRef: { current: false },
    viewportRef: { current: null },
    worldRef: { current: null },
    onPointerDown: noop,
    onZoomIn: noop,
    onZoomOut: noop,
    onFit: noop,
    zoom: 1,
  }).tree
  const button = elementsOf(tree).find((el) => String(el.props?.className || '') === 'tb-card-rewind')
  assert.ok(button, 'rewind button rendered on the card')
  button.props.onClick({ stopPropagation() {} })
  assert.deepEqual(rewound, { card: card.key, checkpoint: checkpoint.id })
})

test('branch colours are stable and new cards follow a dragged tail', () => {
  const { testApi } = loadPanel()
  assert.equal(testApi.stableSessionColor('session-a'), testApi.stableSessionColor('session-a'))
  assert.notEqual(testApi.stableSessionColor('session-a'), testApi.stableSessionColor('session-b'))
  const turn = (id, number) => ({ id, turn: number, phase: 'after', seq: number * 10, createdAt: number, hasSnapshot: true, prompt: `t${number}`, files: null, error: null })
  const session = baseSession({ sessionId: 'session-tail', recording: true, checkpoints: [turn('cp-1', 1), turn('cp-2', 2)] })
  const layout = testApi.layoutTree([session], 'session-tail', { 'session-tail:turn:1': { x: 900, y: 40 } })
  const first = layout.cards.find((card) => card.key === 'session-tail:turn:1')
  const second = layout.cards.find((card) => card.key === 'session-tail:turn:2')
  assert.equal(first.x, 900)
  assert.ok(second.x > 900, 'new turn card is placed after the dragged tail card')
})

test('the board creates full Markdown document pages with expanded preview', async () => {
  const { runtime, BoardBoundary, requests, testApi } = loadPanel()
  const boundary = new BoardBoundary({ sessionId: 'session-board', t })
  boundary.state = { error: null }
  const Board = boundary.render().type
  const first = renderComponent(runtime, Board, { t, sessionId: 'session-board' })
  first.setters.get(0)({
    loading: false,
    board: { version: 1, entries: [], canvas: { notes: {}, background: [], drawings: {}, edges: [] } },
    error: null,
  })
  const tree = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const newDoc = elementsOf(tree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('board.newDoc'))
  assert.ok(newDoc, 'new full-MD button rendered')
  newDoc.props.onClick()
  const editing = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const editor = elementsOf(editing).find((el) => el.type === testApi.MarkdownEditor)
  editor.props.onChange('# Full document\n\nbody')
  const titleInput = elementsOf(editing).find((el) => el.type === 'input' && el.props?.placeholder === 'board.titlePlaceholder')
  assert.ok(titleInput, 'document title input rendered')
  titleInput.props.onChange({ target: { value: 'Design doc' } })
  const save = elementsOf(renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('board.save'))
  await save.props.onClick({})
  await new Promise((resolve) => setImmediate(resolve))
  const bodies = requests.map((entry) => {
    try {
      return JSON.parse(entry.options.body)
    } catch {
      return null
    }
  })
  const saved = bodies.find((body) => body?.action === 'note-save')
  assert.equal(saved.kind, 'doc', 'note-save carries the document kind')
  const layout = bodies.find((body) => body?.action === 'board-canvas')
  assert.equal(layout.canvas.notes['nt-new'].kind, 'doc')
  assert.equal(layout.canvas.notes['nt-new'].width, 560)
  assert.equal(layout.canvas.notes['nt-new'].height, 420)

  // Render the saved document: expanded Markdown preview + resizable page.
  const withDoc = renderComponent(runtime, Board, { t, sessionId: 'session-board' })
  withDoc.setters.get(0)({
    loading: false,
    board: {
      version: 2,
      entries: [{ id: 'nt-doc', title: 'Design doc', body: '# Full document\n\nbody', source: 'user', kind: 'doc', updatedAt: 2 }],
      canvas: { notes: { 'nt-doc': { x: 30, y: 40, width: 700, height: 500, z: 1, kind: 'doc', color: '#ffffff' } }, background: [], drawings: {}, edges: [] },
    },
    error: null,
  })
  withDoc.setters.get(5)({ notes: { 'nt-doc': { x: 30, y: 40, width: 700, height: 500, z: 1, kind: 'doc', color: '#ffffff' } }, background: [], drawings: {}, edges: [] })
  const docTree = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const docCard = elementsOf(docTree).find((el) => el.props?.['data-note-id'] === 'nt-doc')
  assert.ok(docCard, 'document card rendered on the board')
  assert.equal(docCard.props.style.width, 700)
  assert.equal(docCard.props.style.height, 500)
  assert.ok(elementsOf(docCard).some((el) => String(el.props?.className || '') === 'tb-doc-body'), 'document body uses the expanded preview')
  assert.ok(textOf(docCard).join(' ').includes('Full document'), 'document Markdown preview rendered')

  // Documents created by the agent/tool only exist as entries (no stored
  // canvas layout): they must still get the expanded document window size.
  const toolDoc = renderComponent(runtime, Board, { t, sessionId: 'session-board' })
  toolDoc.setters.get(0)({
    loading: false,
    board: {
      version: 3,
      entries: [{ id: 'nt-tool-doc', title: 'Tool doc', body: '# Tool', source: 'agent', kind: 'doc', updatedAt: 3 }],
      canvas: { notes: {}, background: [], drawings: {}, edges: [], texts: [], windows: [] },
    },
    error: null,
  })
  toolDoc.setters.get(5)({ notes: {}, background: [], drawings: {}, edges: [], texts: [], windows: [] })
  const toolTree = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const toolCard = elementsOf(toolTree).find((el) => el.props?.['data-note-id'] === 'nt-tool-doc')
  assert.ok(toolCard, 'tool-created document card rendered')
  assert.equal(toolCard.props.style.width, 560)
  assert.equal(toolCard.props.style.height, 420)
  assert.ok(elementsOf(toolCard).some((el) => String(el.props?.className || '') === 'tb-doc-body'), 'tool-created document uses expanded preview')
})

test('clicking a card shows its turn conversation and can continue the tail session', async () => {
  const { runtime, Boundary, testApi, prompts } = loadPanel()
  const boundary = new Boundary({ sessionId: 'session-chat', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type
  const turn = {
    id: 'cp-chat',
    turn: 1,
    phase: 'after',
    seq: 20,
    createdAt: 20,
    label: null,
    prompt: '第一轮提问',
    hasSnapshot: true,
    snapshotCwd: '/home/kali/project',
    files: null,
    error: null,
  }
  const data = fixture({
    currentSessionId: 'session-chat',
    workspace: { ...fixture().workspace, enabled: true },
    sessions: [baseSession({ sessionId: 'session-chat', title: 'chat', isCurrent: true, recording: true, checkpoints: [turn] })],
  })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-chat', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-chat', t }).tree
  const card = elementsOf(tree).find((el) => el.props?.['data-card-key'])
  assert.ok(card, 'card rendered')
  card.props.onClick({ stopPropagation() {} })
  await new Promise((resolve) => setImmediate(resolve))
  const chatTree = renderComponent(runtime, Panel, { sessionId: 'session-chat', t }).tree
  const dialog = elementsOf(chatTree).find((el) => String(el.props?.className || '').includes('tb-chat-dialog'))
  assert.ok(dialog, 'conversation drawer opens')
  assert.ok(textOf(chatTree).join(' ').includes('第一轮提问'), 'the card prompt is shown when the event window is empty')
  assert.ok(textOf(chatTree).join(' ').includes('chat.tailHint'), 'tail node explains it will continue the session')
  const textarea = elementsOf(dialog).find((el) => el.type === 'textarea')
  textarea.props.onChange({ target: { value: '继续这个会话' } })
  const send = elementsOf(renderComponent(runtime, Panel, { sessionId: 'session-chat', t }).tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').includes('chat.send'),
  )
  await send.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(prompts.length, 1)
  assert.equal(prompts[0].content[0].text, '继续这个会话')
  assert.equal(prompts[0].mode, 'queue')

  // The helper filters one turn of durable events.
  const events = [
    { type: 'turn/start', seq: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 2, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'hello' }] } },
    { type: 'assistant/message', seq: 3, data: { message: { content: [{ type: 'text', text: 'hi' }] } } },
    { type: 'turn/start', seq: 4, data: { turn: 2 } },
  ]
  assert.deepEqual(JSON.parse(JSON.stringify(testApi.turnConversation(events, 1))), [
    { role: 'user', text: 'hello', seq: 2 },
    { role: 'assistant', text: 'hi', seq: 3 },
  ])
})

test('sending from a non-tail card creates a branch named after the message', async () => {
  const { runtime, Boundary, testApi, prompts, requests, opened } = loadPanel()
  const boundary = new Boundary({ sessionId: 'session-branch-chat', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type
  const turn = (id, number, prompt) => ({
    id,
    turn: number,
    phase: 'after',
    seq: number * 10,
    createdAt: number * 10,
    label: null,
    prompt,
    hasSnapshot: true,
    snapshotCwd: '/home/kali/project',
    files: null,
    error: null,
  })
  const data = fixture({
    currentSessionId: 'session-branch-chat',
    workspace: { ...fixture().workspace, enabled: true },
    sessions: [
      baseSession({
        sessionId: 'session-branch-chat',
        title: 'branch chat',
        isCurrent: true,
        recording: true,
        checkpoints: [turn('cp-b1', 1, '旧的一轮'), turn('cp-b2', 2, '最新一轮')],
      }),
    ],
  })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-branch-chat', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-branch-chat', t }).tree
  const firstCard = elementsOf(tree).find((el) => el.props?.['data-card-key'] && textOf(el).join(' ').includes('T1'))
  assert.ok(firstCard, 'first turn card rendered')
  firstCard.props.onClick({ stopPropagation() {} })
  await new Promise((resolve) => setImmediate(resolve))
  const dialog = elementsOf(renderComponent(runtime, Panel, { sessionId: 'session-branch-chat', t }).tree).find(
    (el) => String(el.props?.className || '').includes('tb-chat-dialog'),
  )
  assert.ok(dialog, 'conversation drawer opens')
  assert.ok(textOf(dialog).join(' ').includes('chat.branchHint'), 'non-tail card explains branching')
  const textarea = elementsOf(dialog).find((el) => el.type === 'textarea')
  textarea.props.onChange({ target: { value: '从这里开新分支' } })
  const send = elementsOf(renderComponent(runtime, Panel, { sessionId: 'session-branch-chat', t }).tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').includes('chat.send'),
  )
  await send.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  const action = requests
    .filter((entry) => String(entry.url).includes('/api/action'))
    .map((entry) => JSON.parse(entry.options.body))
    .find((body) => body.action === 'rewind')
  assert.ok(action, 'branch request posted')
  assert.equal(action.mode, 'branch-only')
  assert.equal(action.name, '从这里开新分支')
  assert.equal(prompts.length, 1)
  assert.equal(prompts[0].content[0].text, '从这里开新分支')
  assert.deepEqual(opened, ['child-session'])
  assert.ok(testApi.turnConversation)
})

test('the board adds free text with font colour and size', async () => {
  const { runtime, BoardBoundary, requests } = loadPanel()
  const boundary = new BoardBoundary({ sessionId: 'session-board', t })
  boundary.state = { error: null }
  const Board = boundary.render().type
  const first = renderComponent(runtime, Board, { t, sessionId: 'session-board' })
  first.setters.get(0)({
    loading: false,
    board: { version: 1, entries: [], canvas: { notes: {}, background: [], drawings: {}, edges: [], texts: [] } },
    error: null,
  })
  const tree = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const addText = elementsOf(tree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('board.addText'))
  assert.ok(addText, 'add-text toolbar button rendered')
  addText.props.onClick()
  const editing = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const textarea = elementsOf(editing).find((el) => el.type === 'textarea' && String(el.props?.className || '') === 'tb-text-input')
  assert.ok(textarea, 'text dialog opened')
  textarea.props.onChange({ target: { value: '自由文本\n第二行' } })
  const redSwatch = elementsOf(editing).find((el) => el.type === 'button' && String(el.props?.className || '').includes('tb-text-swatch') && el.props?.style?.background === '#ff5f56')
  assert.ok(redSwatch, 'font colour swatch rendered')
  redSwatch.props.onClick()
  const sizeRange = elementsOf(editing)
    .filter((el) => el.type === 'input' && el.props?.type === 'range')
    .find((el) => Number(el.props?.max) === 72)
  assert.ok(sizeRange, 'font size control rendered')
  sizeRange.props.onChange({ target: { value: '32' } })
  const save = elementsOf(renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').includes('board.save'),
  )
  await save.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  const bodies = requests.map((entry) => {
    try {
      return JSON.parse(entry.options.body)
    } catch {
      return null
    }
  })
  const layout = bodies.find((body) => body?.action === 'board-canvas')
  assert.ok(layout, 'text saved through the board canvas')
  const item = layout.canvas.texts[0]
  assert.equal(item.text, '自由文本\n第二行')
  assert.equal(item.color, '#ff5f56')
  assert.equal(item.fontSize, 32)
  assert.equal(item.width, 320)

  const withText = renderComponent(runtime, Board, { t, sessionId: 'session-board' })
  withText.setters.get(0)({
    loading: false,
    board: { version: 2, entries: [], canvas: layout.canvas, error: null },
    error: null,
  })
  withText.setters.get(5)({ ...layout.canvas })
  const rendered = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const textElement = elementsOf(rendered).find((el) => String(el.props?.className || '').includes('tb-board-text'))
  assert.ok(textElement, 'text element rendered on the canvas')
  assert.equal(textElement.props.style.color, '#ff5f56')
  assert.equal(textElement.props.style.fontSize, 32)
  textElement.props.onDoubleClick({ stopPropagation() {} })
  const reopened = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  assert.ok(
    elementsOf(reopened).some((el) => el.type === 'textarea' && String(el.props?.className || '') === 'tb-text-input'),
    'double-click reopens the text editor',
  )
})

test('the board creates a table window and renders table/image windows', async () => {
  const { runtime, BoardBoundary, requests, testApi } = loadPanel()
  const parsed = JSON.parse(JSON.stringify(testApi.parseTableText('a\tb\n"c,d"\te')))
  assert.deepEqual(parsed, [['a', 'b'], ['c,d', 'e']])
  assert.deepEqual(JSON.parse(JSON.stringify(testApi.parseTableText('| a | b |\n| --- | --- |\n| 1 | 2 |'))), [['a', 'b'], ['1', '2']])
  assert.equal(testApi.tableRowsToText([['a', 'b'], ['c']]), 'a\tb\nc')
  assert.deepEqual(JSON.parse(JSON.stringify(testApi.parseTableText('\t\t\n\t\t\n\t\t'))), [['', '', ''], ['', '', ''], ['', '', '']])

  const boundary = new BoardBoundary({ sessionId: 'session-board', t })
  boundary.state = { error: null }
  const Board = boundary.render().type
  const first = renderComponent(runtime, Board, { t, sessionId: 'session-board' })
  first.setters.get(0)({
    loading: false,
    board: { version: 1, entries: [], canvas: { notes: {}, background: [], drawings: {}, edges: [], texts: [], windows: [] } },
    error: null,
  })
  const tree = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const insert = elementsOf(tree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('board.insert'))
  assert.ok(insert, 'insert menu button rendered')
  insert.props.onClick()
  const menuTree = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const tableButton = elementsOf(menuTree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('board.table'))
  assert.ok(tableButton, 'table menu item rendered')
  tableButton.props.onClick()
  const editorTree = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const editorTextarea = elementsOf(editorTree).find((el) => el.type === 'textarea' && String(el.props?.className || '') === 'tb-text-input')
  assert.ok(editorTextarea, 'table editor opened')
  editorTextarea.props.onChange({ target: { value: '名称\t数量\n苹果\t3\n香蕉\t5' } })
  const save = elementsOf(renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').includes('board.save'),
  )
  await save.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  const bodies = requests.map((entry) => {
    try {
      return JSON.parse(entry.options.body)
    } catch {
      return null
    }
  })
  const layout = bodies.find((body) => body?.action === 'board-canvas')
  assert.ok(layout, 'table saved through board canvas')
  const win = layout.canvas.windows[0]
  assert.equal(win.kind, 'table')
  assert.deepEqual(win.rows, [['名称', '数量'], ['苹果', '3'], ['香蕉', '5']])

  const canvas = {
    ...layout.canvas,
    windows: [
      win,
      { id: 'win-img', kind: 'image', title: '图', x: 10, y: 10, width: 320, height: 220, src: 'data:image/png;base64,AAAA', alt: 'x' },
    ],
  }
  const withWindows = renderComponent(runtime, Board, { t, sessionId: 'session-board' })
  withWindows.setters.get(0)({ loading: false, board: { version: 2, entries: [], canvas }, error: null })
  withWindows.setters.get(5)({ ...canvas })
  const rendered = renderComponent(runtime, Board, { t, sessionId: 'session-board' }).tree
  const windows = elementsOf(rendered).filter((el) => el.props?.['data-window-id'])
  assert.equal(windows.length, 2)
  assert.ok(elementsOf(rendered).some((el) => el.type === 'td' && textOf(el).join('').includes('苹果')), 'table cells render')
  const image = elementsOf(rendered).find((el) => el.type === 'img')
  assert.ok(image, 'image window renders an <img>')
  assert.equal(image.props.src, 'data:image/png;base64,AAAA')
})

test('freehand strokes are rendered as smooth cubic paths', () => {
  const { testApi } = loadPanel()
  const d = testApi.smoothStrokePath([[0, 0], [10, 10], [20, 0], [30, 10]])
  assert.ok(d.startsWith('M 0 0'), 'path starts at the first point')
  assert.ok(d.includes(' C '), 'middle segments are cubic Bezier curves')
  assert.ok(d.endsWith('30 10'), 'path ends at the last point')
  assert.equal(testApi.smoothStrokePath([]), '')
})

test('panel and board effects execute without out-of-scope references', () => {
  const panelApi = loadPanel()
  const runtime = panelApi.runtime
  const boundary = new panelApi.Boundary({ sessionId: 'session-x', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type
  const data = fixture({ currentSessionId: 'session-x', workspace: { ...fixture().workspace, enabled: true } })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-x', t })
  first.setters.get(0)({ loading: false, data, error: null })
  renderComponent(runtime, Panel, { sessionId: 'session-x', t })
  assert.doesNotThrow(() => runtime.runEffects(), 'timeback panel effects must not reference out-of-scope state')

  const boardApi = loadPanel()
  const boardRuntime = boardApi.runtime
  const boardBoundary = new boardApi.BoardBoundary({ sessionId: 'session-x', t })
  boardBoundary.state = { error: null }
  const Board = boardBoundary.render().type
  const boardFirst = renderComponent(boardRuntime, Board, { t, sessionId: 'session-x' })
  boardFirst.setters.get(0)({
    loading: false,
    board: { version: 1, entries: [], canvas: { notes: {}, background: [], drawings: {}, edges: [], texts: [], windows: [] } },
    error: null,
  })
  renderComponent(boardRuntime, Board, { t, sessionId: 'session-x' })
  assert.doesNotThrow(() => boardRuntime.runEffects(), 'board effects must not reference out-of-scope state')
})

test('the constraints section lists workspace and session constraints and adds both', async () => {
  const { runtime, Boundary, requests } = loadPanel()
  const boundary = new Boundary({ sessionId: 'session-x', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type
  const data = fixture({
    currentSessionId: 'session-x',
    workspace: { ...fixture().workspace, enabled: true },
    constraints: [{ id: 'wc-1', text: '所有实验必须打印日志', createdAt: 1, updatedAt: 2 }],
    sessionConstraints: [{ id: 'ws-1', text: '本会话不要改入口文件', createdAt: 1, updatedAt: 2 }],
  })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-x', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree
  assert.ok(textOf(tree).join(' ').includes('所有实验必须打印日志'), 'existing constraint rendered')
  assert.ok(textOf(tree).join(' ').includes('panel.constraintsTitle'), 'constraints section rendered')
  assert.ok(textOf(tree).join(' ').includes('本会话不要改入口文件'), 'session constraint rendered')
  const add = elementsOf(tree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('panel.addWorkspaceConstraint'))
  assert.ok(add, 'add constraint button rendered')
  add.props.onClick()
  const editing = renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree
  const textarea = elementsOf(editing).find((el) => el.type === 'textarea' && String(el.props?.className || '') === 'tb-text-input')
  assert.ok(textarea, 'constraint editor opened')
  textarea.props.onChange({ target: { value: '不要修改 secret.txt' } })
  const save = elementsOf(renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').includes('panel.save'),
  )
  assert.ok(save, 'save constraint button rendered')
  await save.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  const bodies = requests.map((entry) => {
    try {
      return JSON.parse(entry.options.body)
    } catch {
      return null
    }
  })
  const action = bodies.find((body) => body?.action === 'constraint-add')
  assert.ok(action, 'constraint-add posted to the Host')
  assert.equal(action.text, '不要修改 secret.txt')
  assert.equal(action.scope, 'workspace')

  const addSession = elementsOf(renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').includes('panel.addSessionConstraint'),
  )
  assert.ok(addSession, 'add session constraint button rendered')
  addSession.props.onClick()
  const sessionEditing = renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree
  const sessionTextarea = elementsOf(sessionEditing).find((el) => el.type === 'textarea' && String(el.props?.className || '') === 'tb-text-input')
  assert.ok(sessionTextarea, 'session constraint editor opened')
  sessionTextarea.props.onChange({ target: { value: '仅本会话打印详细日志' } })
  const sessionSave = elementsOf(renderComponent(runtime, Panel, { sessionId: 'session-x', t }).tree).find(
    (el) => el.type === 'button' && textOf(el).join(' ').includes('panel.save'),
  )
  await sessionSave.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  const sessionAction = requests
    .map((entry) => {
      try { return JSON.parse(entry.options.body) } catch { return null }
    })
    .filter(Boolean)
    .filter((body) => body.action === 'constraint-add')
    .at(-1)
  assert.equal(sessionAction.scope, 'session', 'session constraint uses session scope')
  assert.equal(sessionAction.text, '仅本会话打印详细日志')
})

test('new cards follow a dragged folder card at the session tail', () => {
  const { testApi } = loadPanel()
  const turn = (id, number) => ({ id, turn: number, phase: 'after', seq: number * 10, createdAt: number, hasSnapshot: true, prompt: `t${number}`, files: null, error: null })
  const session = baseSession({ sessionId: 'session-folder-tail', recording: true, checkpoints: [turn('cp-1', 1), turn('cp-2', 2), turn('cp-3', 3)] })
  const folders = [{ id: 'fold-1', members: ['session-folder-tail:turn:1', 'session-folder-tail:turn:2'], x: 40, y: 50 }]
  const overrides = { 'folder:session-folder-tail:fold-1': { x: 900, y: 40 } }
  const layout = testApi.layoutTree([session], 'session-folder-tail', overrides, folders)
  const folder = layout.cards.find((card) => card.kind === 'folder')
  const third = layout.cards.find((card) => card.key === 'session-folder-tail:turn:3')
  assert.ok(folder, 'folder card rendered')
  assert.equal(folder.x, 900)
  assert.ok(third.x > 900, 'the new turn card follows the dragged folder position')
})

test('a newly generated turn follows a dragged ordinary tail card through the panel', () => {
  const { runtime, Boundary, windowListeners } = loadPanel()
  const boundary = new Boundary({ sessionId: 'session-tail-normal', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type
  const turn = (id, number) => ({
    id,
    turn: number,
    phase: 'after',
    seq: number * 10,
    createdAt: number * 10,
    label: null,
    prompt: `t${number}`,
    hasSnapshot: true,
    snapshotCwd: '/home/kali/project',
    files: null,
    error: null,
  })
  const session = (checkpoints) => baseSession({ sessionId: 'session-tail-normal', title: 'tail', isCurrent: true, recording: true, checkpoints })
  const data = fixture({
    currentSessionId: 'session-tail-normal',
    workspace: { ...fixture().workspace, enabled: true },
    sessions: [session([turn('cp-1', 1), turn('cp-2', 2)])],
  })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-tail-normal', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-tail-normal', t }).tree
  const cards = elementsOf(tree).filter((el) => el.props?.['data-card-key'])
  const tail = cards.find((card) => textOf(card).join(' ').includes('T2'))
  assert.ok(tail, 'T2 tail card rendered')
  tail.props.onPointerDown({
    button: 0,
    clientX: 100,
    clientY: 100,
    target: { closest: () => null },
    preventDefault() {},
    stopPropagation() {},
  })
  for (const handler of windowListeners.get('pointermove') ?? []) handler({ clientX: 900, clientY: 500 })
  for (const handler of windowListeners.get('pointerup') ?? []) handler({})
  const afterDrag = renderComponent(runtime, Panel, { sessionId: 'session-tail-normal', t }).tree
  const draggedTail = elementsOf(afterDrag).find((el) => el.props?.['data-card-key'] && textOf(el).join(' ').includes('T2'))
  assert.ok(draggedTail.props.style.left > 500, 'T2 was dragged right')
  assert.ok(draggedTail.props.style.top > 100, 'T2 was dragged down')

  const grown = fixture({
    currentSessionId: 'session-tail-normal',
    workspace: { ...fixture().workspace, enabled: true },
    sessions: [session([turn('cp-1', 1), turn('cp-2', 2), turn('cp-3', 3)])],
  })
  first.setters.get(0)({ loading: false, data: grown, error: null })
  const afterTurn = renderComponent(runtime, Panel, { sessionId: 'session-tail-normal', t }).tree
  const third = elementsOf(afterTurn).find((el) => el.props?.['data-card-key'] && textOf(el).join(' ').includes('T3'))
  assert.ok(third, 'new T3 card rendered')
  assert.ok(
    third.props.style.left > draggedTail.props.style.left,
    `T3 (${third.props.style.left}) must be right of dragged T2 (${draggedTail.props.style.left})`,
  )
  assert.equal(
    third.props.style.top,
    draggedTail.props.style.top,
    'T3 follows the dragged tail vertically as well',
  )
})


test('Desktop panel actions use the in-app confirm instead of native confirm', async () => {
  const { runtime, Boundary, testApi, requests } = loadPanel({ desktop: true })
  const boundary = new Boundary({ sessionId: 'session-confirm', t })
  boundary.state = { error: null }
  const Panel = boundary.render().type
  const data = fixture({
    currentSessionId: 'session-confirm',
    workspace: { ...fixture().workspace, enabled: true },
    sessions: [baseSession({ sessionId: 'session-confirm', title: 'confirm', isCurrent: true, recording: true, checkpoints: [] })],
  })
  const first = renderComponent(runtime, Panel, { sessionId: 'session-confirm', t })
  first.setters.get(0)({ loading: false, data, error: null })
  const tree = renderComponent(runtime, Panel, { sessionId: 'session-confirm', t }).tree
  const checkpoint = elementsOf(tree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('panel.checkpoint'))
  assert.ok(checkpoint, 'checkpoint button rendered')
  checkpoint.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  const dialogTree = renderComponent(runtime, Panel, { sessionId: 'session-confirm', t }).tree
  assert.ok(
    elementsOf(dialogTree).some((el) => String(el.props?.className || '').includes('tb-confirm-dialog')),
    'in-app confirm fallback rendered',
  )
  const confirm = elementsOf(dialogTree).find((el) => el.type === 'button' && textOf(el).join(' ').includes('panel.confirm'))
  assert.ok(confirm, 'in-app confirm button rendered')
  await confirm.props.onClick()
  await new Promise((resolve) => setImmediate(resolve))
  assert.ok(
    requests.some((entry) => {
      try {
        return JSON.parse(entry.options.body).action === 'checkpoint'
      } catch {
        return false
      }
    }),
    'confirming sends the Host action',
  )
  assert.ok(testApi)
})
