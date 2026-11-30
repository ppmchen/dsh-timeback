# DSH 0.2.2-rc.5 — Session / storage / subprocess / plugin APIs for "timeback"

Scope: read-only research against the installed packages under
`/root/.npm/_npx/1e7f6d9597241db0/node_modules/@deepseek-ai` (each `0.2.2-rc.5`), the
composed web profile (`/root/.dsh/profiles/web`, bundles: `dsh-base`, `dsh-web-app`,
`@local/dsh-ctf-detective`), and the working reference bundle
`/home/kali/CTF-Detective/dsh-ctf-detective/bundle`. Everything below was read from
`README.md`, `lib/types/*.d.ts`, or `src/*.ts` in those packages. Items not verified are
marked **UNVERIFIED**.

Package shorthand: `S` = `@deepseek-ai/dsh-session`, `A` = `dsh-agent`,
`ASC` = `dsh-api-session-controller`, `SQ` = `dsh-session-query`,
`SP` = `dsh-session-projection`, `SD` = `dsh-storage-domain`, `SJ` = `dsh-storage-json`,
`SUB` = `dsh-subprocess`, `T` = `dsh-tools`, `AW` = `dsh-atomic-write`,
`SR` = `dsh-session-reference`, `ST` = `dsh-session-title`,
`SPC` = `dsh-session-projection-cache`.

---

## 1. Session model and fork

### 1.1 `ctx.sessions` (`SessionStore extends Service`)

`S/lib/types/index.d.ts` (`Context.sessions` merge at L26–29):

| Member | Signature | File:line |
|---|---|---|
| create | `create(id?: SessionId, options?: CreateSessionOptions): Session` | index.d.ts:438 |
| prepare | `prepare(id?: SessionId, options?: PrepareSessionOptions): Session` (not entered; read-only) | :458 |
| enter | `enter(session: Session): () => void` (returns detach disposer) | :482 |
| announce | `announce(session: Session): void` | :494 |
| flush | `flush(session: Session): Promise<boolean>` | :510 |
| get | `get(id: SessionId): Session \| undefined` | :518 |
| list | `list(): Session[]` (live sessions, creation order) | :523 |
| fork | `fork(source: SessionForkSource, boundary?: SessionSeq, childSessionId?: SessionId): Session` | :540 |
| registerMessageProjection | `registerMessageProjection(p: SessionMessageProjection): () => Promise<void>` | :415 |

There is **no** `dispose`/`close`/`whenIdle` on `SessionStore`: a session created with
`create()` is owned by the calling fiber and removed when that fiber unloads (README.md
L34); `AgentHandle.dispose()` (A) removes an agent's session. There is no `whenIdle` on the
store — idleness is `agent.whenIdle()` on `A/lib/types/runtime-types.d.ts:192`.

Fork semantics (`S/README.md` L82–84, `S/lib/types/index.d.ts` L524–540,
`S/src/fork.ts` L18–30):
- `SessionForkSource = Session | SessionId` (index.d.ts:381).
- `boundary` is an **inclusive source event seq**; omitted = source's current last event;
  empty source + omitted boundary = empty child.
- `buildForkSeed(events, boundary)` = `events.slice(0, boundary+1)` + one
  `session/end-seed {inherited:true}` marker + `openTurnClosers(prefix,{kind:'forked'})`.
  The open step/turn at the cut are closed with `step/end`, `turn/end` reason
  `{kind:'forked'}` and synthetic `TOOL_NOT_STARTED` / `TOOL_OUTCOME_UNKNOWN` tool results
  for an open step; already-closed steps/turns are untouched.
- `inheritedEventCount` counts only copied source events (not closers); child's
  `isOwnSeq(seq)` / `ownEvents()` use that cut. `SessionHeader.isSeeded` is the logical
  "has fork history" flag; the numeric cut is `Session.inheritedEventCount`
  (`S/lib/types/index.d.ts:160`, `types.d.ts:76–84`).
- Errors: `SessionForkError` with codes `SESSION_NOT_FOUND | SESSION_NOT_LIVE |
  SESSION_ALREADY_EXISTS | INVALID_BOUNDARY` (index.d.ts:389–394). Source must be **live**
  in the store ("Live-source Store API" limitation, README.md L206).
- **Critical**: a session published outside the agent lifecycle persists nothing.
  `S/lib/types/index.d.ts` L397–401: "Persistence is intentionally not implemented here —
  the agent lifecycle attaches a session-log writer to each published session's write
  handle; a session published outside that lifecycle persists nothing." So
  `ctx.sessions.fork()` yields a live but **unpersisted, agentless** child that the Web UI
  will not list and `session/prompt` cannot resume (see 1.4). Do not use it for UI branches.

### 1.2 `SessionId`, ids, header, events

- `type SessionId = Branded<'SessionId'>`; brand constructor `SessionId(id: string)`
  (`S/lib/types/types.d.ts:6–12`). No UUID generator is exported; store's id policy mints
  `session-${++counter}` (`S/src/index.ts:1241`). The web controller mints
  `` `session-${randomUUID()}` `` (`ASC/src/commands.ts:275`) — that is the format seen in
  the profile (`~/.dsh/sessions/<id>/...`, base bundle sets
  `root: !!js dshHomePath('sessions')`, `dsh-base/cordis.patch.yml:140`).
- `SessionHeader` (types.d.ts:59–100): `version` (`SESSION_FORMAT_VERSION = 4`),
  `id`, `createdAt`, `cwd?`, `parentSession?`, `isSeeded`, `origin?: 'subagent'`,
  `delegationDepth?`, `agentPreset?`. Header is **outside** the event log and is the
  durable lineup metadata. `parentSession` doc (L71–76): "Direct creator of a subagent
  Session. Ordinary forks omit this field; historical ordinary forks may retain their
  source id here. Presence alone does not classify a Session as a subagent; use `origin`."
  Store only validates it is a string (`S/src/index.ts:123`), so a plugin-created branch
  **may** legitimately record `parentSession` (see 1.3).
- `CreateSessionOptions` (types.d.ts:106–128): `{ seed?: readonly SessionEvent[];
  inheritedEventCount?: SessionLogOffset; meta?: { cwd?, parentSession?, createdAt?,
  isSeeded?, origin?, delegationDepth?, agentPreset? } }`.
- `Session` (`S/lib/types/index.d.ts:142–379`): `id` (getter), `header`, `seq`
  (`SessionLogOffset`, next seq = log length), `inheritedEventCount`, `firstLiveSeq`,
  `surface`, `append`, `deriveMessages()`, `requestHeader()`, `requestContext()`,
  `toolHistory()`, `deriveEventMessage(event)`, `isOwnSeq`, `currentBatchPublication`.
  Sync log readers `eventAt(seq)`, `snapshotEvents(from?,to?)`, `ownEvents()` exist but are
  **deprecated for new production calls** (L214–239; policy note at
  `docs/subsystems/session.md`). Use `ctx.sessionQuery` (1.5) instead.
- `append` overloads (L259, L302):
  `append<T extends SessionEventType>(type: T, data: SessionEventMap[T], ...opts: T extends
  SurfaceEventType ? [opts: SurfaceIntent<T>] : []): SessionEvent<T>` and
  `append(inputs: readonly SessionEventInput[]): readonly SessionEvent[]`.
  `SurfaceIntent` = `{ surfaceOp: 'append' | {op:'replace',startSeq,endSeq},
  sourceEventSeqs? }` (types.d.ts:466–483). Data must be lossless JSON (validated).
- `SessionEventMap` (types.d.ts:261–441) has **no generic custom-event escape hatch**, and
  `Session.append` cannot set the envelope's `ignorable?: true` (types.d.ts:501–524).
  `appendPluginRecord()` (index.d.ts:124) is explicitly restricted to in-repo
  `packages/experimental/` and "Plugins outside this repository must not call it either"
  (README.md L72). `dsh-doc/references/practices.md` states the consequence directly: do
  not append a new event type; a reader refuses to reopen a session with an unknown
  non-ignorable event. **=> timeback must NOT write its tree into the session log as a
  custom event.**

### 1.3 Session → Agent, and the supported branch path

`ctx.agents` = `AgentRegistry extends Service` (`A/lib/types/index.d.ts`):
- `create(options: CreateAgentOptions): Promise<AgentHandle>` (L~305)
- `resume(options: ResumeAgentOptions): Promise<AgentHandle>` (L~320)
- `get(id: SessionId): Agent | undefined`, `list(): Agent[]`, `setFactory`,
  `turnBoundaryOf(session)`, `withInitiator`/`withoutInitiator`.
- `CreateAgentOptions` (L50–108): `sessionId`, `meta` (same fields as session meta),
  `inheritedEventCount`, `seed: readonly SessionEvent[]`, `agentOptions`,
  `setup?: AgentSetup`; `AgentHandle = { agent: Agent; dispose(): Promise<void> }` (L150).
- `Agent` live face (`A/lib/types/runtime-types.d.ts:165–200`): `options`, `session:
  Session`, `model`, `inbox`, `status: 'idle'|'running'`, `ctx: Context`, `cancel`,
  `whenIdle()`, `runMaintenance`, followup/steer/inject.

The **supported way** to create a branch that the UI/agent can continue is what the Web
controller itself does in `ASC/src/commands.ts:230–321` (`SessionCommandController.fork`,
exposed as Remote `session/fork` and Host method `ctx.sessionController.fork`):

```js
// ASC/src/commands.ts:237-289 (abridged, exact API shape)
const observed = await this.ctx.sessionQuery.observeSession(request.sessionId) // cold-safe
const boundary = request.atSeq ?? latestCompletedPrefixBoundary(observed.events)
const seed = buildForkSeed(observed.events, boundary)          // S/fork
const childId = SessionId(`session-${randomUUID()}`)
const composition = await this.agents.composeAgent(this.agents.presetForObservation(observed))
const { provider, model } = this.ctx.agentDefaultModel.currentSelection()
await this.ctx.agents.create({
  sessionId: childId,
  seed,
  inheritedEventCount: SessionLogOffset(boundary + 1),
  meta: { ...(observed.header.cwd ? { cwd: observed.header.cwd } : {}),
          isSeeded: true,
          ...(composition.agentPreset ? { agentPreset: composition.agentPreset } : {}) },
  agentOptions: { provider, model },
  setup: composition.setup,
})
if (workspace) await workspace.attachSession(childId)
return { sessionId: childId }
```

Notes:
- `SessionForkRequest = { sessionId: SessionId; atSeq?: number; allowMigration?: boolean }`
  (`ASC/lib/types/types.d.ts:301–307`); `atSeq` inclusive, omitted = latest completed turn;
  returns `{ sessionId }` (L309). `session/fork` is Remote-registered under the `session`
  namespace (`ASC/lib/typert.remote-client.d.ts`, method `fork`).
- Request validation errors: `session/not-found`, `session/fork-unavailable`,
  `session/workspace-attach-failed`, `gateway/bad-request`.
- The child is a full live Agent, written by `dsh-session-persistence-jsonl`, listed by
  `session/list`, promptable via `session/prompt` and visible in the sidebar.
- Controller forks deliberately **omit `parentSession`** (README L69: "independent Session
  without `parentSession`"), so the built-in lineage trace will not see them.
- To get a built-in parent link, call `ctx.agents.create` yourself with
  `meta.parentSession = sourceId` (allowed, see 1.2) and the same seed/inheritedEventCount.
  **UNVERIFIED**: no shipped caller does this for an ordinary fork; the header contract
  tolerates it, and `sessionQuery.traceSession`/`list` read `header.parentSession`, but
  sidebar indentation only applies to `origin:'subagent'` rows (ASC README L69).
- Host-side direct Remote-service calls are a proven pattern: CTF bundle
  `src/iteration.js:1027-1047` does
  `ctx.get('sessionController').create({ workspaceId?|cwd, agentPreset })` then
  `.prompt({requestId, sessionId, mode:'queue', content:[{type:'text',text}]}, signal)`;
  it also injects `sessionController` in its plugin `inject` list (`index.js:23`).
- Forking a **live** session at seq N is therefore supported through
  `ctx.sessionController.fork({sessionId, atSeq:N})` (or the UI's Remote `session/fork`);
  forking a **cold** session works too because `observeSession` prepares from persistence.

### 1.4 Can the UI open/continue the new session?

Yes for `ctx.sessionController.fork` / `ctx.agents.create` children: they are persisted by
the agent factory and appear in `session/list`; the UI opens them like any session and
`session/prompt` resolves the live Agent (`ASC/src/agent.ts:151 resolveAgent` → `liveAgent`
(`:276`) → `resume` (`:284`) which calls `ctx.agents.resume({resumeSessionId})` (`:313`)).
No for `ctx.sessions.fork` children: unpersisted (see 1.1), `session/list` comes from
`ctx.sessionQuery.listSessions` over live+persisted, `list()` of `ctx.sessions` is
in-process only and never reaches the Client. A live-but-agentless session with no stored
log would fail `resume` with `session/not-found` (**UNVERIFIED** exact error, inferred from
`resume` requiring persistence).

### 1.5 Reading a session's events/seq (read-only, live-preferred)

`ctx.sessionQuery` = `SessionQueryEngine extends Service` (`SQ/lib/types/index.d.ts`):

| Method | Signature | line |
|---|---|---|
| observeSession | `observeSession(sessionId, options?): Promise<SessionObservation>` | :47 |
| inspectSession | `inspectSession<T>(sessionId, read: (s: Session)=>T, signal?)` | :59 |
| listSessions | `listSessions(signal?): Promise<SessionRecord[]>` | :76 |
| readSession | `readSession(sessionId): Promise<SessionLogSnapshot>` | :83 |
| listEvents | `listEvents(sessionId): Promise<SessionEventRecord[]>` | :120 |
| traceSession | `traceSession(sessionId, signal?): Promise<SessionLineageTrace>` | :144 |
| readTitle | `readTitle(sessionId, signal?): Promise<SessionTitleSnapshot \| undefined>` | :97 |

`SessionObservation` (`SQ/lib/types/observation.d.ts`): `{ source:'live'|'prepared',
header: SessionHeader, inheritedEventCount, events: readonly SessionEvent[], cursor:
SessionSeqCursor, revision?, projections?, retain(): SessionObservation }` and
`Disposable` — use `using obs = await ctx.sessionQuery.observeSession(id)`.
`SessionLogSnapshot = { session: SessionHeader; inheritedEventCount; events: SessionEvent[] }`
(`types.d.ts:36`). This is the correct branch-capture path: observe events, pick an
inclusive `atSeq` (event seq), then fork.

### 1.6 Persistence seam (restore)

`ctx.sessionPersistence` = `SessionPersistence extends Service`
(`dsh-session-persistence/lib/types/index.d.ts`): `create(header, options?): Promise<
SessionHandle>` (:119), `open(id, access, options?): Promise<SessionHandle>` (:133),
`flush(): Promise<void>` (:145), `stat(id)` (:160), `list()` (:166).
`SessionHandle` (`handle.d.ts`): `id`, `header`, `inheritedEventCount`, `access`,
`read(offset?, length?, options?)`, `append(events, options?)`, `flush()`, `close()`.
Restoring into a live agent is done by `ctx.agents.resume({resumeSessionId})` — the factory
reads persistence, repairs an interrupted tail, enters/announces the Session and starts a
fresh loop (`A/lib/types/index.d.ts` L110–140; ASC calls it at `src/agent.ts:313`).
Plugins should not hand-roll restore.

---

## 2. Session list / tree metadata

- **List**: Host `ctx.sessionController.list(_request, signal): Promise<SessionListValue>`
  (`ASC/lib/types/index.d.ts:85`; value `{items: readonly SessionSummary[]}`, types.d.ts:253).
  `SessionSummary` (types.d.ts:138–151): `agentAvailable`, `formatStatus?`, `sessionId`,
  `updatedAt`, `running`, `blank`, `parentSessionId?`, `origin?`, `cwd?`, `projections?:
  SessionProjectionHints`. Cold-safe: reads headers + projection-cache rows only.
- **Titles**: `ctx.sessionTitle.get(session): SessionTitleSnapshot|undefined` (:131),
  `rename(session, title): SessionTitleSnapshot` (:143), `refresh(session, signal?)` (:151);
  log-only `session/title` event and projection key `title: string | null`
  (`ST/lib/types/types.d.ts`). Remote `session/rename`. Use `ctx.sessionQuery.readTitle`
  for cold sessions. Branch titles can be set with `sessionTitle.rename` after fork.
- **Parent/branch relation**: only `SessionHeader.parentSession` (+ `origin`, `isSeeded`,
  `inheritedEventCount`) is persisted. No boundary seq field, no branch label field.
- **Built-in descendant query**: yes — `ctx.sessionQuery.traceSession(id)` returns
  `SessionLineageTrace = { target: SessionRecord; ancestors: SessionRecord[];
  descendants: SessionLineageNode[]; complete: boolean; root? }` (`SQ/lib/types/types.d.ts:57–80`);
  `SessionLineageNode = { session: SessionRecord; descendants: SessionLineageNode[] }`.
  Implementation walks `header.parentSession` (`SQ/src/tracing.ts:135,150,155`). Because
  ordinary forks omit `parentSession`, this only sees subagent-style lineage or branches
  created with `meta.parentSession`.
- **No session tree beyond fork**: `S/README.md` L209 — "No session tree beyond fork — a
  pi-style entry tree over branched sessions is deferred unless a consumer needs more than
  boundary-based forking."
- `dsh-session-reference` is unrelated to branching: it turns `@[label](dsh-session:<id>)`
  mentions into bounded read-only snapshots (`SR/README.md`); `listCandidates(agent,
  query?, limit?, signal?)` is a ready-made "other sessions by cwd affinity + title" list.
- **Recommended sidecar** (borderline built-in): `ctx.storageDomain` domain keyed by
  `SessionId` holding `{ sessionId, parentSessionId, boundarySeq, createdAt, label, cwd,
  branchKind }`, plus node rows. See §3. Alternative: encode the parent in
  `header.parentSession` at create time and derive the tree via `traceSession`; boundary seq
  must still come from the sidecar. A hand-maintained sidecar keyed by session id is the
  only way to store `boundarySeq` and arbitrary branch labels durably.

---

## 3. Plugin data persistence

Available in this web profile (composed rows, `dsh-base/cordis.patch.yml`):
`dsh-storage` (:180), `dsh-storage-json` with `root: !!js dshHomePath('storages')` (:183),
`dsh-storage-domain` `{backend: json}` (:188), `dsh-session-projection-cache`
`{writeEveryEvents:200, writeIntervalMs:5000}` (:196), `dsh-session-persistence-jsonl`
root `dshHomePath('sessions')` (:138), `dsh-session-query-sqlite` (`path: ':memory:'`,
`openAt: never`) (:157), `dsh-subprocess-local` (:235). So `ctx.storageDomain` **is mounted**
in the running web profile.

### 3.1 Recommended: `ctx.storageDomain` (schema-validated KV)

API (`SD/lib/types/index.d.ts`): `open<S extends DomainSpec>(spec: S): Promise<Domain<S>>`
(:83); `Domain` (`domain.d.ts`): `name`, `global`, `table(name): KvTable`,
`close(): Promise<void>`; `KvTable`: `get`, `entries`, `keys`, `size`,
`put(key,value): Promise<void>`, `delete(key): Promise<boolean>`,
`deleteMany(keys)`, `update(key, fn)`. Spec vocabulary
(`SD/lib/types/spec.d.ts`): `defineDomain({name, version, layout?:'single'|'per-record',
compatibleVersions?, invalidRecords?, global?, tables})` (:93),
`domainTable(zodSchema)`; record schemas are **zod**, plugin `Config` is **schemastery**.
`DomainSpec.name` is the backend unit name; json backend stores
`$DSH_HOME/storages/<name>.json` (single layout) or `<name>/<table>/<key>.json`
(per-record). Writes are atomic and durable per call (temp file + fsync + rename + dir
fsync; `SJ/README.md` "Publication is durable per call"); the domain serializes writes on
one chain and emits `domain/changed` after durability (`SD/lib/types/events.d.ts`).
Caller owns `close()` — yield it from `ctx.effect`.

Minimal pattern:

```js
import { z } from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'

export const timebackDomain = defineDomain({
  name: 'timeback',            // must match UNIT_NAME_RE; becomes $DSH_HOME/storages/timeback.json|dir
  version: 1,
  layout: 'per-record',        // one document per record, good for per-session rows
  tables: {
    branches: domainTable(z.object({
      sessionId: z.string(), parentSessionId: z.string().nullable(),
      boundarySeq: z.number().int().nonnegative().nullable(),
      createdAt: z.number().int().nonnegative(),
      label: z.string().nullable(),
    }).strict()),
    snapshots: domainTable(z.object({
      sessionId: z.string(), branchId: z.string(), seq: z.number().int(),
      cwd: z.string(), gitDir: z.string(), commit: z.string(),
      files: z.array(z.string()), createdAt: z.number().int(),
    }).strict()),
  },
})

export const name = 'timeback'
export const inject = ['storageDomain']

export async function apply(ctx, config) {
  const domain = await ctx.storageDomain.open(timebackDomain)
  ctx.effect(() => () => domain.close())          // caller owns close
  const branches = domain.table('branches')
  await branches.put(sessionId, { sessionId, parentSessionId, boundarySeq, createdAt: Date.now(), label: null })
  // reads are synchronous from memory: branches.get(id), entries(), size
}
```

Resolved location can be queried with `ctx.storage.backend`/`ctx.profileContext`; do not
hardcode the root. Domain name collisions across the whole profile fail loud (`already-open`).

### 3.2 Alternative: session-projection unit state (auto-checkpointed per session)

`ctx.sessionProjections.register(definition)` (`SP/lib/types/index.d.ts:202/212`) with
`ProjectionDefinition = { key, stateSchema: ZodType, init(header, inheritedEventCount),
apply(state, event), wire?, stateVersion }` (:62). A **host-only** unit (no `wire`) is
"omitted from client snapshots and always checkpointed like every other unit" (L~216), and
`dsh-session-projection-cache` durably writes those rows on session create, `turn/end`,
disposal and throttled checkpoints — persisted through the `session_projcache` domain
(`SPC/src/spec.ts`: `name:'session_projcache'`, `version:7`,
`compatibleVersions:[3,4,5,6]`, `layout:'per-record'`) under the same storage root. This is
the framework-recommended place for *per-session derived state* (practices.md: "Keep
per-session state derived from the log in a `ctx.sessionProjections` unit"), but it can only
hold state foldable from that session's own log/header — it cannot hold a cross-session
parent→children map, and it cannot record a fork boundary seq (not in header, not in events).

### 3.3 Raw files

- `dsh-atomic-write`: `writeFileAtomic(filename, content, { mode, dirMode? }): Promise<void>`
  (`AW/lib/types/index.d.ts:46`; not crash-durable — no fsync) and
  `withFileLock(filename, op, { signal?, waitMs? }): Promise<T>` (:85). Useful for a small
  sidecar file if you don't want a storage domain; pair both for read-modify-write.
- Paths: `resolveDshHome()` / `dshHomePath(...)` / `dshCachePath(...)` from
  `@deepseek-ai/dsh-home-paths` (README "Resolving the home": explicit → `$DSH_HOME` →
  `~/.dsh`). In a tracked bundle's own patch you may write
  `root: !!js dshHomePath('timeback')` — the loader provides that helper
  (`dsh-app-boot/lib/index.js:5298` `ctx.provide("dshHomePath", dshHomePath)`), and the
  shipped bundles use exactly this (`dsh-base/cordis.patch.yml:140,185`).
- **Profile dir**: there is no `$DSH_PROFILE_DIR` in the Host process env guarantee; it is a
  *model shell* fact injected per exec by `dsh-shell-env` from the `profileContext` service
  (`dsh-shell-env/lib/index.js` `collect()` → `ctx.get('profileContext')`). In Host code use
  `ctx.get('profileContext')?.dir` / `.patchPath` / `.home` / `.installAnchor`
  (`dsh-app-boot/lib/types/profile-context.d.ts`). A config field `dataDir` should default to
  `dshHomePath(...)`, not the profile dir; if a plugin needs the profile dir it reads
  `profileContext` at runtime (it is absent in non-profile boots).
- Do **not** rewrite the profile's `cordis.patch.yml` from a plugin; use
  `ctx.get('configEditor').edit(entry, fn)` (`dsh-doc/references/configuration.md`).

---

## 4. Subprocess (git)

`ctx.subprocess` = abstract `SubprocessRuntime extends Service` (`SUB/lib/types/index.d.ts`).
There is **no `run`/`exec`/`execFile`**. The API is explicit spawn + offset output readers:

- `resolveExecutable(command: string, env?, signal?): Promise<string>` (:89)
- `spawn(spec: SubprocessSpawnSpec): SubprocessHandle` (:103)
- `spawnTerminal(spec)` (:111); `scrubbedParentEnv(): Record<string,string>`
  (index.d.ts ~L46) — ambient credential-shaped names and all `DSH_*` are scrubbed; the
  spec's `env` merges after the scrub.

`SubprocessSpawnSpec` (`types.d.ts:69–110`): `{ argv: readonly string[]; cwd: string;
stdio: { stdin: 'ignore'|'pipe'|{data:string}; stdout: 'pipe'|'inherit'|{maxBytes:number;
spill?:{maxBytes:number}}; stderr: ...; control?: 'pipe' }; graceMs: number; signal?:
AbortSignal; env?: NodeJS.ProcessEnv }`. `SubprocessHandle` (types.d.ts:156–200):
`stdin?`, `stdout?`, `stderr?`, `control?`, `collected.{stdout?,stderr?}` with
`readFrom(fromByte): {text, nextOffset, lossy, spillPath?}`, `done:
Promise<{exitCode:number|null; signal:NodeJS.Signals|null}>`, `terminate(): void`,
`waitForExit(signal?): Promise<boolean>`. No timeout option: the caller owns deadlines via
`signal` (`AbortSignal.timeout(ms)`). No output limit beyond `maxBytes` per collector.
Errors: `SubprocessError`/`SUBPROCESS_ERROR_CODES`, `SubprocessExecutableNotFoundError`.
Load `dsh-subprocess-local` as provider (already in profile). Declare dependency with
`export const inject = ['subprocess']` (or `ctx.inject(['subprocess'], ...)` for optional).

Git snippet (argv never shell-interpreted — pass the shell yourself if you need one):

```js
async function git(ctx, args, cwd, { signal, timeoutMs = 10_000 } = {}) {
  const exe = await ctx.subprocess.resolveExecutable('git', undefined, signal)
  // AbortSignal.any keeps caller cancellation and our deadline
  const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs)
  const h = ctx.subprocess.spawn({
    argv: [exe, '--git-dir', gitDir, '--work-tree', workTree, ...args],
    cwd,
    stdio: { stdin: 'ignore',
             stdout: { maxBytes: 1024 * 1024 },   // tail kept; spill optional
             stderr: { maxBytes: 64 * 1024 } },
    graceMs: 2000,
    signal: sig,
  })
  const { exitCode, signal: term } = await h.done
  const out = h.collected.stdout?.readFrom(0).text ?? ''
  const err = h.collected.stderr?.readFrom(0).text ?? ''
  if (exitCode !== 0) throw new Error(`git ${args[0]} failed (${exitCode ?? term}): ${err.trim()}`)
  return out.trim()
}
// e.g. await git(ctx, ['rev-parse', 'HEAD'], cwd)
```

No `exec`/`execFile` helper exists in the installed package — do not reference one.

---

## 5. Plugin structure

Authoritative guidance: `dsh-agent-preset/skills/dsh-doc/references/{host-plugin.md,
practices.md, configuration.md, plugin-development.md, tool-design.md}`.

### 5.1 Manifest (`host-plugin.md:9-27`)

```json
{
  "name": "@local/timeback",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./index.js",
    "./client": "./client.js",
    "./tools": "./tools-plugin.js",
    "./locale/*.json": "./locale/*.json",
    "./icon": "./icon.svg"
  },
  "files": ["index.js", "client.js", "tools-plugin.js", "cordis.patch.yml", "locale/*.json", "docs", "icon.svg"],
  "engines": { "dsh": ">=0.2.2-rc.5 <0.3.0" },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "immediately": true,
      "inject": ["@deepseek-ai/dsh-client-ui-sidebar-right", "@deepseek-ai/dsh-client-ui-layout"]
    }
  }
}
```

Reference: `/home/kali/CTF-Detective/dsh-ctf-detective/bundle/package.json` (exact
`dsh.bundle.patch`, `dsh.client.{platform,immediately,inject}`, `engines.dsh`). Bundled
`@deepseek-ai/*` packages resolve from the dsh installation, so a Host-only bundle needs no
dependencies; profile-installed packages resolve from the profile's `node_modules`.
`dsh.client` means the bundle ships browser code loaded via the Client module loader
(`client.js` calls `window.__ModuleLoader__.load({ id, factory(require){...} })` —
CTF `client.js:12-14`). Do not `require()` harness client packages as modules (practices.md
UI section).

### 5.2 Patch row (`cordis.patch.yml`)

```yaml
- insert:
    - id: timeback
      name: '@local/timeback'
      config:
        dataDir: !!js dshHomePath('timeback')   # loader `!!js` scope provides dshHomePath
        maxBranches: 50
```

An id-targeted top-level row overrides an existing row (replace whole `config`); `insert`
appends. `!!js` expressions are evaluated with `with(loaderCtx)` (`cordis-plugin-loader/
lib/index.js` `evaluate`/`interpolate`), and `dshHomePath` is provided by the app boot.

### 5.3 Host plugin export form (`host-plugin.md:58-66`)

One of, not both:
- `export function apply(ctx, config) {}` + optional `export const inject = ['...']`,
  `export const name`, `export const Config`; or
- a service class as default export.

`Config` uses schemastery (`@deepseek-ai/schemastery`, `z.object({...})`), e.g.
`dsh-tool-todo/src/index.ts:22-42`; register everything with `ctx.effect` / `ctx.on` and
return disposers. Node sees `name`, `inject`, `Config`, `apply`.

### 5.4 Tools (`T/lib/types/index.d.ts`, `T/lib/types/schema.d.ts`)

- `ctx.tools.register(definition: ToolDefinition, options?: {when?}): () => void`
  (index.d.ts:50); `ctx.tools.guard(guard): () => void` (:136);
  `ctx.tools.restrict(filter)`, `get`, `schemas`, `definitions`, `execute`.
- Build definitions with `defineTool(options): ToolDefinition` (`schema.d.ts:248`):

```js
import { defineTool } from '@deepseek-ai/dsh-tools'

ctx.tools.register(defineTool({
  name: 'timeback_branch',
  description: 'Create a branch session from this conversation at an event boundary.',
  parameters: {
    atSeq: { type: 'number', description: 'Inclusive source event seq; omit for latest completed turn' },
    label: { type: 'string' },
  },
  output: { schema: { type: 'object', properties: { sessionId: { type: 'string' } }, required: ['sessionId'] },
            render: (args, value) => [{ type: 'text', text: `branch ${value.sessionId}` }] },
  async execute(args, exec) {
    const sourceId = exec.agent.session.id          // ToolRunContext.agent?: Agent
    // ... fork via ctx.sessionController.fork({sessionId: sourceId, atSeq: args.atSeq})
    return { sessionId: childId }
  },
}))
```

`ToolDefinition` (`contracts.d.ts`): `name`, `description`, `parameters`,
`output: { schema, render(args,value), presentationMeta? }`, `execute(args, exec)`,
optional `projectContent`, `finalizeContent`, `timeoutMs`, `isConcurrencySafe`,
`presentCall`, `presentResult`. `exec` is `ToolRunContext` with `agent?: Agent`, `callId`,
`arguments`, `signal`, `deferContext`, `concludeTurn`. Unified schema DSL:
`string|number|integer|boolean|null|array|object|json|oneOf` (`README.md` "Register a
tool"); raw JSON Schema via `JsonSchemaNode`.

### 5.5 Remote methods for the Web Client (typert)

Pattern (only shipped/generated packages were verified): a plugin's package.json exports
`"./typert": { types: "./lib/typert.host.d.ts", default: "./lib/typert.host.js" }` and
`"./remote": { types: "./lib/typert.remote-client.d.ts", default:
"./lib/typert.remote-client.js" }` — see `dsh-plugin-market/package.json` and
`dsh-api-session-controller/package.json` `exports` maps. `lib/typert.host.js` contains
`export const TYPERT = ...` built with `createTypertRemoteInfo(spec, zod)` from
`@deepseek-ai/dsh-typert-protocol/remote-info`; `lib/typert.remote-client.js` contains
`export const TYPERT_REMOTE: TypertRemoteInfo<{ '<ns>/<method>': TypertRemoteMethod<Args,
Result> }>` and declaration-merges `TypertRemoteMap`/`TypertRemoteNamespaceMap`. The Host
side is a `class X extends TypertRemoteService` whose methods carry `@Remote(...)`
decorators (`@deepseek-ai/dsh-typert-protocol`: `Remote`, `RemoteScope`,
`bindTypertRemote`, `TypertRemoteService`; decorator markers carry input schema and resource
readers). Both generated files are marked "Generated by @deepseek-ai/dsh-typert-generator
from FaceModel — do not edit".
**UNVERIFIED / blocked**: `dsh-typert-generator` is NOT part of the installed package set
(only `dsh-typert-protocol`, `dsh-typert-registry`, `dsh-typert-loader` are present), so a
third-party bundle cannot currently generate `typert.host.js` / `typert.remote-client.js`
in this environment; hand-writing them is undocumented and unverified.
Recommended alternatives that are proven in this profile:
1. **Session projections with `wire.view`** for Client-visible session-derived values
   (practices.md: "When the Client needs a value derived from a session, declare
   `wire.view` on the Host projection. The value reaches the Client already computed").
   Registered `wire` keys appear in `SessionSummary.projections.values` (list rows) and in
   `session.projections` / `session.observeProjections` Remote streams, so a plugin slot
   can read branch metadata from a session id with no custom Remote at all.
2. **HTTP route on the Host web server** for plugin-owned actions/data:
   `ctx.webServer.register({ kind: 'prefix'|'exact', path, handler(req,res) })` returns a
   disposer (`dsh-host-webserver/lib/types/index.d.ts:38-46,193`); the CTF bundle uses
   `ctx.effect(() => ctx.webServer.register({ kind:'prefix', path: apiPath, handler }))`
   (`index.js:570`) and its `client.js` fetches `GET <apiPath>/api/state`. Inject
   `webServer`.
3. **Agent tools** for model-invoked branch/snapshot operations.

### 5.6 Event hooks

All are Cordis events registered with `ctx.on(name, listener)` (returns a disposer; use
`ctx.effect(() => ctx.on(...))` when the listener should be owned by the plugin fiber).
Payloads verified from `declare module '@deepseek-ai/cordis' interface Events` blocks:

| Event | Mode | Payload | Source |
|---|---|---|---|
| `session/created` | emit (sync) | `(session: Session)` | `S/lib/types/index.d.ts:43` |
| `session/disposed` | emit | `(session: Session)` | :52 |
| `session/event` | emit | `(session: Session, event: SessionEvent)` | :66 |
| `session/flush` | parallel | `(session: Session)` | :74 |
| `agent/created` | serial | `({agent, source: SessionStartSource, signal?})` | `A/lib/types/runtime-types.d.ts:255` |
| `agent/disposed` | emit | `({agent})` | :268 |
| `agent/status` | emit | `({agent, status:'idle'\|'running'})` | :280 |
| `agent/pre-step` | waterfall | `({agent, messages, turn, step, signal, modelSelection}, next)` | :~330 |
| `agent/turn-stopping` | serial | `({agent, turn, signal})` | :~440 |
| `agent/assistant-stream` | emit | `({agent, frame})` | :~400 |
| `tools/pre-execute` | waterfall | `(exec: ToolExecution, next) => Promise<PreToolDecision>` | `T/lib/types/events.d.ts` |
| `tools/execute` | waterfall | `(exec: ToolDispatchExecution, next)` | same |
| `tools/post-execute` | waterfall | `(exec, result, next)` | same |
| `tools/result` | emit | `(exec: Readonly<ToolExecution>, result: Readonly<ToolExecutionResult>)` | same |
| `tools/change` | emit | `()` | same |
| `fs/write-intent` | waterfall (single-slot) | `(target: FsTarget, actor: object\|undefined, next)` | `dsh-fs/lib/types/index.d.ts:30` |
| `fs/edit-intent` | waterfall (single-slot) | `(target, actor, next: () => {version: FsVersion}\|undefined)` | :38 |
| `fs/delete-intent` | waterfall (single-slot) | same shape | :52 |
| `fs/observed` | emit | `(target, observation: FsObservation, actor)` | :68 |
| `domain/changed` | emit | `(change: DomainChanged)` | `SD/lib/types/events.d.ts` |

Important:
- **`turn/start`, `turn/end`, `step/start`, `step/end` are Session log event types, not
  Cordis events** (`S/lib/types/types.d.ts:261–441`). Observe them with
  `ctx.on('session/event', (session, event) => { if (event.type === 'turn/end') ... })`,
  as the CTF bundle does (`bundle/index.js:118`).
- Session id / cwd inside hooks:
  - `session/*`: `session.id`, `session.header.cwd`, `session.seq`.
  - `agent/*`: `payload.agent.session.id`, `agent.session.header.cwd`.
  - `tools/*`: `exec.agent?.session.id` (optional for programmatic calls),
    `exec.agent?.session.header.cwd`.
  - `fs/*`: `actor` is the opaque tool-execution context; the shipped observation policy
    reads it as `(actor as {agent?: {session: Session}})?.agent?.session`
    (`dsh-fs-observation-policy/src/index.ts:36-40`) — i.e. same shape as `ToolExecution`.
- `fs/*-intent` are **single-slot decision waterfalls**: "the first listener that returns
  an intent owns the decision rather than composing with peers" (`dsh-fs/lib/types/
  index.d.ts:24-70`). A rollback plugin that snapshots in such a listener can be bypassed
  when another listener (e.g. `dsh-fs-observation-policy`, which occupies the slot and does
  not call `next()`) returns an intent first. Do not rely on `fs/*-intent` as the sole
  pre-write hook; prefer snapshotting around `tools/pre-execute`/`tools/result` for
  fs-writing tools, or per-turn git snapshots.
- `agent/turn-stopping` is a good per-turn finalization point (awaited before turn closes);
  `turn/end` via `session/event` is the durable post-commit point.

---

## 6. Concrete implications for timeback (verified facts only)

1. Branch creation: `ctx.sessionController.fork({ sessionId, atSeq })` (Host method, Remote
   equivalent `session/fork`) is the only fully supported live-cold fork that produces a
   continuable, persisted, UI-visible session. It returns `{ sessionId }` and creates the
   Agent. To record parentage/boundary, write a sidecar **before/after** the call, or call
   `ctx.agents.create` directly with `meta.parentSession` + `buildForkSeed()` +
   `inheritedEventCount: boundary+1` to make `traceSession` work without a sidecar parent
   field (boundarySeq still needs the sidecar).
2. Do not append custom session events; store tree/snapshot data in
   `ctx.storageDomain` (mounted in the web profile under `~/.dsh/storages`), optionally
   mirrored in a host-only session projection for list/summary display.
3. File rollback snapshots: `ctx.subprocess` (git) or `ctx.fs` reads + `writeFileAtomic`;
   `fs/*-intent` hooks are order-sensitive and unsuitable as the only capture point.
4. Model-facing operations as `defineTool` tools; Client UI as a slot-registered React
   module exported through `dsh.client` / `./client`, reading plugin data over a
   `ctx.webServer` route (proven) or projection wire views.
