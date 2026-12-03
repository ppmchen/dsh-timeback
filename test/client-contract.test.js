/**
 * Client-half wiring contract: load `client.js` the way the Web module loader
 * does, run its plugin against a fake client context, and verify the slots,
 * tab type, guide entry and locale dictionaries it registers.
 *
 * No DOM and no React rendering: this catches registration/API mistakes that
 * would stop the browser half from loading, not visual problems.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const source = readFileSync(path.join(here, '..', 'client.js'), 'utf8')

/** Load the browser module through its module-loader protocol. */
function loadClient() {
  let captured
  const sandbox = {
    console,
    window: {
      __ModuleLoader__: {
        load(spec) {
          captured = spec
        },
      },
    },
    require(name) {
      if (name === 'react') return fakeReact()
      throw new Error(`unexpected client module ${name}`)
    },
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.ok(captured, 'client.js must register through window.__ModuleLoader__.load')
  return captured
}

/** Minimal React namespace for module load and registration (never rendered). */
function fakeReact() {
  class Component {
    constructor(props) {
      this.props = props
      this.state = {}
    }
  }
  return {
    Component,
    createElement: (..._args) => ({}),
    useState: (value) => [value, () => {}],
    useRef: (value) => ({ current: value }),
    useEffect: () => {},
  }
}

/** Build a fake client plugin context capturing registrations. */
function fakeClientContext() {
  const slots = []
  const tabs = []
  const dictionaries = []
  const menus = []
  const notifications = []
  const ctx = {
    effect(fn) {
      const dispose = fn()
      return () => {
        if (typeof dispose === 'function') dispose()
      }
    },
    locale: {
      bind: (_namespace) => (key) => key,
      register(namespace, dictionary) {
        dictionaries.push({ namespace, dictionary })
        return () => {}
      },
    },
    slots: {
      inject(_owner, factory) {
        return factory()
      },
      register(options, component) {
        slots.push({ options, component })
        return () => {}
      },
    },
    sidebarRightTabs: {
      register(definition) {
        tabs.push(definition)
        return () => {}
      },
    },
    sidebarRight: { openTab() {} },
    uiWorkspace: { openSession() {} },
    contextMenus: {
      register(contribution) {
        menus.push(contribution)
        return () => {}
      },
      notify(text, success) {
        notifications.push({ text, success })
      },
    },
  }
  return { ctx, slots, tabs, dictionaries, menus, notifications }
}

test('client module registers its id, tab type and entry points', () => {
  const spec = loadClient()
  assert.equal(spec.id, 'dsh-timeback')
  assert.equal(typeof spec.factory, 'function')
  const plugin = spec.factory((name) => {
    if (name === 'react') return fakeReact()
    throw new Error(`unexpected client module ${name}`)
  })
  assert.equal(typeof plugin.apply, 'function')
  assert.deepEqual([...plugin.inject].sort(), [
    'contextMenus',
    'locale',
    'sessions',
    'sidebarRight',
    'sidebarRightTabs',
    'slots',
    'uiSession',
    'uiWorkspace',
  ])

  const { ctx, slots, tabs, dictionaries, menus } = fakeClientContext()
  plugin.apply(ctx)

  assert.equal(tabs.length, 2)
  const tab = tabs[0]
  assert.equal(tab.id, 'dsh-timeback')
  assert.equal(tab.kind, 'timeback')
  assert.equal(tab.priority, 'extension')
  assert.equal(tab.keepMounted, true)
  assert.equal(tab.guide.length, 1)
  assert.equal(tab.guide[0].id, 'timeback-tree')
  assert.equal(typeof tab.guide[0].icon, 'function')

  const boardTab = tabs[1]
  assert.equal(boardTab.id, 'dsh-timeback-board')
  assert.equal(boardTab.kind, 'timeback-board')
  assert.equal(boardTab.keepMounted, true)
  assert.equal(boardTab.guide.length, 1)
  assert.equal(boardTab.guide[0].id, 'timeback-board')

  const paneSlots = slots.filter((entry) => entry.options.name === 'sidebar.right.pane.tab')
  assert.deepEqual(paneSlots.map((entry) => entry.options.key).sort(), ['dsh-timeback', 'dsh-timeback-board'])
  const byName = new Map(paneSlots.map((entry) => [entry.options.key, entry]))

  const composer = slots.find((entry) => entry.options.name === 'conversation.composer.dock')
  assert.ok(composer, 'the composer dock entry opens the panel')
  assert.equal(composer.options.id, 'dsh-timeback')

  const header = slots.find((entry) => entry.options.name === 'conversation.session.header.utilities')
  assert.ok(header, 'the conversation header button opens the panel')
  assert.equal(header.options.id, 'dsh-timeback')

  for (const entry of [byName.get('dsh-timeback').component, byName.get('dsh-timeback-board').component, composer.component, header.component]) {
    assert.equal(typeof entry, 'function')
  }

  const heroOption = slots.find((entry) => entry.options.name === 'conversation.hero.options')
  assert.ok(heroOption, 'the New Session row offers the workspace recording checkbox')
  assert.equal(heroOption.options.id, 'timeback-recording')

  const menuIcon = slots.find((entry) => entry.options.name === 'contextMenu.icon')
  assert.ok(menuIcon, 'the workspace menu action has an icon')
  assert.equal(menuIcon.options.key, 'timeback.workspace')

  assert.equal(menus.length, 1)
  assert.equal(menus[0].id, 'timeback.workspace')
  assert.equal(menus[0].target, 'workspace')
  assert.equal(typeof menus[0].resolve, 'function')

  assert.equal(dictionaries.length, 1)
  const { dictionary } = dictionaries[0]
  assert.ok(dictionary.zh && dictionary.en)
  for (const key of ['panel.recordThis', 'panel.recordOff', 'panel.enabledWorkspaces', 'pill.open', 'panel.rewind', 'hero.record', 'menu.enable']) {
    assert.ok(dictionary.zh[key], `zh.${key}`)
    assert.ok(dictionary.en[key], `en.${key}`)
  }
})
