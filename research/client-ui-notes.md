# Timeback — Web client UI research (DSH 0.2.2-rc.5)

Target: Host+Web plugin `dsh-timeback` (exists at `/home/kali/timeback`). Read-only research;
all facts below were read from installed packages under
`/root/.npm/_npx/1e7f6d9597241db0/node_modules/@deepseek-ai/` unless marked otherwise.
Verified examples: `/home/kali/CTF-Detective/dsh-ctf-detective/bundle/client.js`,
`.../cordis.patch.yml`, `.../index.js`; template:
`.../dsh-agent-preset/skills/dsh-doc/templates/decoration/{package.json,client.js,cordis.patch.yml}`.

## 1. Plugin shape

### package.json (client-capable bundle)

From template `templates/decoration/package.json` + CTF bundle + `DshClientManifest`
(`dsh-package-manifest/lib/types/types.d.ts:82-99`):

```json
{
  "name": "dsh-timeback",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./index.js",
    "./client": "./client.js",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg"
  },
  "files": ["index.js", "client.js", "src", "cordis.patch.yml", "locale/*.json", "docs", "icon.svg"],
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "immediately": true,
      "inject": ["@deepseek-ai/dsh-client-ui-sidebar-right",
                 "@deepseek-ai/dsh-client-ui-conversation",
                 "@deepseek-ai/dsh-client-ui-session",
                 "@deepseek-ai/dsh-client-ui-workspace",
                 "@deepseek-ai/dsh-client-ui-layout"]
    }
  }
}
```

Exact field semantics (`dsh-package-manifest/lib/types/types.d.ts:82-99`):

- `platform` — "Client platform identifier; the Web consumer selects `web`."
- `inject` — "Informational package-name dependencies, **not Cordis service injection**."
  It orders activation (dynamic providers before consumers) in the `/plugins` boot graph
  (`dsh-client-modules/README.md`, §"Declaring a client plugin").
- `immediately` — "Boot phase-one registration barrier; absent means the shared application batch."
- `external` — "Exact module-table requests beyond the implicit client baseline…" (not needed here).

**Cordis activation order is separate:** the browser plugin object returned by `client.js`
must list its own `inject: ['slots','locale','sidebarRight','sidebarRightTabs','uiWorkspace',…]`.

### How client.js is loaded

`dsh-client-modules` scans enabled Loader rows and serves `<pkg>/client` under `/plugins`;
the page executes a build-free lazy-CJS bundle registered by
`window.__ModuleLoader__.load({ id, factory(require) { … return plugin } })`
(see CTF `bundle/client.js:1-20`; template `client.js`). `id` **must equal the package name**
(`dsh-client-modules/README.md`: "a plugin bundle is its package's client half").

Frozen baseline module table (from `dsh-web-frontend/dist/assets/index-Ciz7DZxv.js.map`,
source `packages/client/web/lib/index.js` → `getStaticModules()`; also `PLATFORM_MODULES`):
`react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `@deepseek-ai/cordis`, `zod`,
`@tanstack/react-virtual`, `@deepseek-ai/dsh-client-store`, `@deepseek-ai/dsh-client-ui-slots`,
`@deepseek-ai/dsh-client-ui-primitives`, `@deepseek-ai/dsh-client-ui-dockkit`.
In practice: `const React = require('react')`, `const h = React.createElement`.
Do **not** require primitives/slots packages: `references/practices.md` UI §forbids it ("They
change without notice… a throwing component blanks your slot entry").

### Patch rows (one row only)

`cordis.patch.yml` inserts the **Host** row; the browser half loads automatically from
`package.json.dsh.client` + the `./client` export (`dsh-client-modules` reconciles enabled rows).
CTF patch (`bundle/cordis.patch.yml:10-22`):

```yaml
- insert:
    - id: timeback
      name: 'dsh-timeback'
      config:
        capture: turn
```

Host `index.js` export form (`references/host-plugin.md`): `export const name`,
`export const inject = ['webServer', …]`, `export function apply(ctx, config)`, optional
`export const Config`. Rows also accept `inject`, `isolate`, `disabled`, `config`; `!!js`
expressions are allowed (`references/composition-reference.md:13`).

## 2. Slots

The authoritative machine-readable list is
`dsh-cordis-client-runner/src/client/slot-catalog.ts` (generated; served by
`cordis_inspect what:"client"`). It gives per-slot `kind`, `scope`, required
`registerOptions`, `ownerProps`, `standardProps`, `example`. `register(options, Component)`
runtime validation (from `dsh-web-frontend` map, `packages/client/ui-slots/lib/index.js`):

- `single`: only `name` (no `id`/`key`); occupied cells throw unless a different `priority`.
- `list`: `id` required; `order`, `label`, `locale`, `inject` optional.
- `keyed`: `key` required.
- `chain`: `select` required. `hoc`: `id`.
- Every registration is wrapped in `ctx.slots.inject(slotKey, () => ctx.slots.register(...))`;
  `SlotRegistry.inject(key, callback)` is declared in
  `dsh-client-ui-renderer/lib/types/client/registry.d.ts`.

Session-scope components receive standard props (catalog): `sessionId`, `useSession`,
`useProjection`, `useAccess`, `useSessions`, `useSessionStatus`, `useSessionRetainInfo`,
`useSessionAccess`, `useResource`, `useContextMenu`, `useWorkspaces`, `usePanelInfo`,
`useConversation`, `useChat`, `useInput`, `inputActions`, `useTrajectory`, plus `t` when the
registration passes `locale: NS`. `inject` factories receive `sessionId` and return an injected
face (canonical example: `dsh-client-ui-message-feedback/src/client/index.ts:98-113`).

### Right-hand side panel — register a tab type (not the `rightbar` seat)

`dsh-client-ui-sidebar-right/lib/types/client/contract/slots.d.ts:37-67`:
`rightbar.session` (root/session, single) is **occupied by the right sidebar itself**; do not
register there. Register a tab type + body:

```js
ctx.effect(() => ctx.sidebarRightTabs.register({
  id: 'dsh-timeback', kind: 'timeback', priority: 'extension',
  title: () => t('type.title'), keepMounted: true,
  guide: [{ id: 'timeback-tree', order: 70, title: () => t('guide.title'),
            description: () => t('guide.description'), icon: GuideIcon }],
}), 'timeback: tab type')

ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
  { name: 'sidebar.right.pane.tab', key: 'dsh-timeback', locale: 'timeback' },
  TimebackPanel,
)), 'timeback: tab body')
```

- `SidebarRightTabDefinition` = `{ id, kind, multiple?, keepMounted?, patterns?, priority?,
  canOpen?, title(address), guide? }` (`.../client/tab-registry.d.ts`). `id` must be unique and
  is the key for `sidebar.right.pane.tab` (and `.title`).
- `kind` is what `ctx.sidebarRight.openTab(kind, options?)` names
  (`.../client/service.d.ts:192-199`); options: `paneId?`, `preferNewPane?`, `revealIfOpened?`,
  `replaceTab?`, `params?`, `destination?: 'sidebar'|'float'`. Opening expands the column.
- Body props: standard session props plus the framework-injected `useTabInfo()` →
  `{ sidebar: { expanded, fullscreen }, panel: { id, isFloating }, tab: TabRecord &
  { visible, navigation, signal, actions } }` (`slots.d.ts:191-226`). `tab.actions` offers
  `openResource/openTab/close/bindCommands`.
- Resize/persist: layout stored in `localStorage` key `dsh.sidebar-right.v1.<sessionId>`;
  two horizontal panes max, divider 20–80%; no panel without a selected session
  (`dsh-client-ui-sidebar-right/README.md` §State/§Presentations).

### Title-bar / top-right button

Installed `dsh-client-ui-conversation/lib/types/client/contract/slots.d.ts`:

- `conversation.session.header.utilities` (:268) — `kind:'list'`, session scope, right-aligned
  utilities. **Best choice**, additive (`replaceRisk: none`; current occupants: schedule, forge,
  liveshare).
- `conversation.session.header.actions` (:262) — `kind:'list'`, title-adjacent actions.
- `conversation.session.header.corner` (:285) — `kind:'single'` and **occupied by
  sidebar-right's ExpandButton**; registering shadows shipped UI (catalog `replaceRisk:
  shadows-shipped-ui`). Do not use.
- `conversation.header.leading` (:274) — root scope, global nav before the title.
Owner props for the two list seats are `ConversationHeaderActionOwnerProps = { children?: never }`
(no owner data; read `sessionId`/hooks from standard props). Current timeback registration in
`/home/kali/timeback/client.js` (header button → `ctx.sidebarRight.openTab('timeback')`) is correct.

Left sidebar entry for a full-page tree (optional):
`sidebar.panellist` (`kind:'list'`, `{id, order?, label}`, `dsh-client-ui-sidebar/.../slots.d.ts:63`)
+ `main` (`kind:'keyed'`, `dsh-client-ui-layout/.../index.d.ts:54`) selected with
`ctx.layout.selectPanel(PANEL_ID)` (`.../client/service.d.ts:33`; CTF `client.js:2317`, `2288-2291`).

### Chat message-level action buttons

- `conversation.chat.assistant-actions` — `kind:'list'`, session scope, owner
  `AssistantActionOwnerProps = { messageId: MessageId }`; rendered inside the message's
  `MessageIconActions` row (`extraActions`), "between the built-in copy and branch controls"
  (`dsh-client-ui-chat/lib/types/client/chat/MessageIconActions.d.ts`;
  `src/client/chat/TurnTailNodeView.tsx:56,73`; contract `.../contract/slots.d.ts:455`).
  Additive (`replaceRisk: none`); this is the right seat for a per-message "checkpoint here"
  button. Registration must pass `id` and `locale`; use an `inject: (sessionId) => ({...})`
  face like message-feedback.
- `conversation.chat.turnTail` (:445) — list, per-completed-turn contributions.
- `conversation.chat.user.before` (:399) — chain, "message-source decoration" for user rows.
- `conversation.chat.node` (:381) — keyed by `ChatNodeKind`; reusing a kind **replaces** that
  renderer. Its owner props include `forkAt: (seq: number) => void` and `inspectCall`
  (`dsh-client-ui-chat/src/client/contract/slots.ts:238-247`) — the built-in branch button uses
  `forkAt(seq)` (`TurnTailNodeView.tsx:70`, `apply.ts:304`). Do not replace shipped node kinds
  just to add a button; `assistant-actions` gets only `messageId`, so map messageId→seq through
  `useConversation`/Chat snapshot if needed (unverified detail).
- `conversation.composer.dock` (`list`, session; template's slot) and
  `conversation.input.right` (`list`) are the composer-adjacent seats.

## 3. API IPC (client → Host)

### Option A — typed Typert Remote (recommended by first-party packages, not by this runtime)

Host: service extends `TypertRemoteService`, methods marked `@Remote` from
`@deepseek-ai/dsh-typert-protocol` (README §"Exposing a Host method"); generated artifacts are
exported as `./typert` and `./remote` (`TYPERT_REMOTE`), and the client calls
`ctx.remote.$mount(TYPERT_REMOTE)` from `@deepseek-ai/dsh-api-gateway/client`
(`dsh-api-gateway/README.md` §"Client service: ClientRemote"). Calls resolve to
`RemoteResult<T>` = `{ok:true,value}|{ok:false,error}`; streams return `RemoteStreamHandle`.
**Blocked for a hand-authored bundle:** the artifacts are generated by
`@deepseek-ai/dsh-typert-generator` ("Generated by … do not edit"), which is not installed in
this runtime, and `$mount` rejects Client fields without strict generated codecs. Marked
**not viable without adding the generator**.

### Option B — plain HTTP JSON route (verified in CTF + already in timeback)

Host (`/home/kali/timeback/index.js:296`; CTF `index.js:570`):

```js
ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: config.routePath, handler }),
  'timeback: browser routes')
```

`ctx.webServer.register(route: WebRoute)` — `WebRoute { kind:'exact'|'prefix', path, handler }`
(`dsh-host-webserver/lib/types/index.d.ts:36-61`); duplicate paths throw; prefix matches
`p` and `p/<anything>`. Handler is Node `(req, res)`.

Auth/trust (must copy; CTF `index.js:765-812`, timeback `index.js:98-120`):
`ctx.get('connection')?.requestRejection({ headers: req.headers })` → numeric 403 status;
`ctx.get('connection')?.admit({ headers: req.headers })` → `{ rejection }`/0 (401). Cookie is
sent automatically by same-origin `fetch(..., { credentials: 'same-origin' })`; there are no
Authorization headers (`dsh-client-connection/README.md` §Browser authentication).

Client: document-relative URL, because the GUI may be mounted under a path prefix
(CTF `client.js:22-26`, timeback `client.js:20`): `fetch('timeback/api/tree?session=…',
{ credentials:'same-origin' })`.

**Recommendation:** keep Option B for `listTree/checkpoint/rewind/status/subscribe`. It is
proven in two local bundles, needs no build step, and already matches timeback's Host routes
(`GET /timeback/api/{health,tree}`; `POST /timeback/api/action` with `{action:'status'|
'checkpoint'|'rewind'|'restore-files', sessionId, checkpointId, mode}`).

### Codegen-free typed host entry point (alternative)

`ctx.remote.commands.execute(agentId, line, submittedAttachments, signal?)` →
`RemoteResult<CommandExecution|undefined>`, `ctx.remote.commands.list(agentId)`
(`dsh-commands/lib/typert.remote-client.d.ts`). Host: `ctx.commands.register({ name,
description, handler })` (`dsh-commands/README.md` §Registering a command). Result shape is only
`{kind:'success'|'error', text?, sourceEventSeq?}` (`.../lib/types/types.d.ts:34-53`), so it
suits rewinds but not structured tree data; good for a `/timeback` slash command shared by UI
and agent (`references/user-actions.md` pattern).

## 4. Session navigation

- Open/switch session: `ctx.uiWorkspace.openSession(target: SessionId | SubagentAddress): void`
  — "Select a Session and show its Conversation as one UI navigation action"
  (`dsh-client-ui-workspace/lib/types/client/navigation.d.ts:22`;
  `SessionTarget` in `dsh-api-session-controller/lib/types/client/contract/sessions.d.ts:20`).
  CTF `client.js:2288-2290`; timeback `client.js:483-489`.
- Session list: `ctx.sessions.list` (`ObservableSnapshot<SessionListState>`, `ctx.sessions`
  declared in `dsh-api-session-controller/lib/types/client/index.d.ts:26-31`).
- **Fork at a message/turn:** `ctx.sessions.fork({ sessionId, atSeq?, increaseTitle?,
  onCreated?, allowMigration? }): Promise<SessionId>` (`atSeq` = "exact inclusive source event
  seq"; omission = latest completed-turn prefix) — contract file line 128. High-level wrapper:
  `ctx.uiWorkspace.forkSession(sessionId, onCreated?, options?)`. The UI's built-in branch button
  calls chat's `forkAt(seq)`; a plugin can do the same via `ctx.sessions.fork`.
- Scroll to a specific message: **no public API found** in 0.2.2-rc.5. Checked
  `.d.ts`/READMEs/sources for `scrollTo`, `reveal`, `focusSeq`, `jumpTo`: Chat's turn jump
  (`scrollToTurn`, `ChatNavigation.navigateToTurn`) is internal to ChatView's turn rail
  (`dsh-client-ui-chat/src/client/chat/use-chat-navigation.ts:92`,
  `use-chat-viewport.ts:767`); `conversation.view`'s `openView(view, focus)` one-shot
  `viewRequest` is only consumed by Trajectory (`TrajectoryView.tsx:201`), ChatView ignores it.
  Workaround (unverified): render your own marker element in the message (via
  `conversation.chat.assistant-actions`) and call `marker.scrollIntoView()` after
  `openSession`; it only scrolls your own DOM. Do not query other plugins' DOM.

## 5. Live updates

- Verified simplest: polling the JSON route (CTF `REFRESH_MS = 2500`, `client.js:27,282`;
  timeback `REFRESH_MS = 3000`, `setInterval`/`clearInterval` in an effect). Pause when
  `document.visibilityState !== 'visible'` to save work.
- Framework path: client resources — `ctx.resources.register({ protocol, async *open(address,
  { signal }) { yield frame; for await (const frame of follow()) yield frame } })`; components
  read the standard `useResource(address)` prop, which returns
  `{ status:'none'|'loading'|'live'|'failed', value, failure }`; `ctx.resources.pin(address,
  signal)` keeps streams open; `ctx.resources.source(address)` for non-React callers
  (`dsh-client-resources/README.md` §Read/Provide/Hold). Active in the web composition
  (`dsh-web-app/cordis.patch.yml`: row `resources`). This is the idiomatic upgrade if the Host
  can expose a `dsh-resource://timeback/...` address (needs a provider protocol name and a
  streaming endpoint; polling inside the generator is allowed).
- No SSE requirement, no `dsh-client-connection` raw RPC needed; `ctx.remote.$on` only receives
  Host-forwarded events chosen by the Host assembly, not plugin events.

**Recommendation:** keep 3 s polling now; move to a `timeback` resource protocol only if the
tree needs sub-second updates.

## 6. UI component constraints

- **React 18.3.1** (from the frozen table), `h = React.createElement`; no JSX, no TS, no build.
  `client.js` must stay plain ESM-free CJS-in-factory (CTF header comment: "the Host serves this
  file as-is, so it must stay build-free").
- **CSS:** inject one `<style>` owned by the plugin. Two accepted patterns: React element
  `h('style', { dangerouslySetInnerHTML: { __html: CSS } })` (CTF `client.js:1990`, `2162`), or
  `document.head.appendChild(style)` inside `ctx.effect` returning `tag.remove()` (timeback
  `client.js:150-167`). Never write outside your own elements; never touch `document.body`.
- **Locale:** `ctx.locale.register(NS, { zh: {...}, en: {...} })` — both `zh` and `en` required;
  optional `ja/es/fr/de/ru/pt`; translate with `ctx.locale.bind(NS)` (returns
  `t(key, params?)`) or the `t` prop when the registration passes `locale: NS`
  (`dsh-client-locale/README.md` §Registering a dictionary). Package display metadata goes in
  `locale/<lang>.json` `{ "meta": { title, description, detail } }`; `./locale/*.json` and
  `./icon` must be exported (`references/host-plugin.md`). Runtime keys and the `locale/*.json`
  metadata are separate files/mechanisms.
- **Icon:** `./icon` export, self-contained SVG, recommended `width/height="36" viewBox="0 0 36
  36"`, no scripts/styles/`<foreignObject>`, lettering as paths, transparent background, ≤256 KiB
  (`references/artwork.md` + manifest rules).
- **Theme:** only `--dsw-alias-*` tokens (with literal fallbacks so a renamed token degrades):
  e.g. `--dsw-alias-label-primary`, `--dsw-alias-label-secondary`,
  `--dsw-alias-bg-base`, `--dsw-alias-bg-layer-1`, `--dsw-alias-border-l2`,
  `--dsw-alias-brand-primary-new-colorprimary-new-color`, `--dsw-alias-interactive-bg-hover`.
  Light/dark is switched by `body[data-ds-dark-theme]`; third-party token overrides register via
  `ctx.theme` (`dsh-client-ui-theme/README.md:48`, `lib/types/client/index.d.ts`). Literal colors
  are for artwork only (`references/practices.md` UI).

### Adaptable skeleton (validated against template + CTF + timeback)

```js
window.__ModuleLoader__.load({
  id: 'dsh-timeback',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const ID = 'dsh-timeback', KIND = 'timeback', NS = 'timeback'
    const DICT = { zh: { 'panel.title': '时间回溯' }, en: { 'panel.title': 'Timeback' } }

    function Panel(props) {
      const t = props.t
      return h('div', { className: 'tb-panel' }, t('panel.title'), ' ', props.sessionId)
    }
    function HeaderButton(props) {
      if (!props.sessionId) return null
      return h('button', { type: 'button', onClick: () => props.open() }, '⏱')
    }

    return {
      inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs', 'uiWorkspace', 'uiSession'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, DICT), 'timeback: locales')
        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: ID, kind: KIND, priority: 'extension', keepMounted: true,
          title: () => t('type.title'),
        }), 'timeback: tab type')
        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
          { name: 'sidebar.right.pane.tab', key: ID, locale: NS }, Panel,
        )), 'timeback: tab body')
        ctx.effect(() => ctx.slots.inject('conversation.session.header.utilities',
          () => ctx.slots.register({
            name: 'conversation.session.header.utilities', id: ID, order: 32, locale: NS,
            inject: () => ({ open: () => ctx.sidebarRight.openTab(KIND) }),
          }, HeaderButton)), 'timeback: header button')
      },
    }
  },
})
```

## Notes on the current `/home/kali/timeback/client.js` (reviewed)

Matches the contracts above: right-sidebar tab type + `sidebar.right.pane.tab` body keyed by the
type id; header button in `conversation.session.header.utilities`; `locale: NS` on both
registrations; `ctx.effect` for locales/styles/registrations; same-origin document-relative
fetch to `timeback/api/*`; 3 s polling with cleanup; `zh`+`en` dictionaries.
Opportunities: (a) add a per-message "checkpoint here" button through
`conversation.chat.assistant-actions` (owner `{messageId}`), (b) guard polling on
`document.visibilityState`, (c) consider `ctx.sessions.fork` + `ctx.uiWorkspace.openSession`
for branch creation to avoid an extra HTTP action (keep HTTP for file restore), (d) keep the
header button out of `conversation.session.header.corner`.
