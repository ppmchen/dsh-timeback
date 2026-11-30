# Timeback — file-snapshot & restore research notes

Status: read-only research (no installs, no profile/workspace edits). Probes ran in throwaway
`/tmp` dirs inside a single bash call each (this sandbox makes `/tmp` per-call ephemeral), with
`git 2.53.0` at `/usr/bin/git`; every claim marked **VERIFIED** below was executed there.
Installed tree referenced as `I = /root/.npm/_npx/1e7f6d9597241db0/node_modules/@deepseek-ai`
(DSH `0.2.2-rc.5`). The live timeback implementation at `/home/kali/timeback` was also reviewed
(under active edit; line numbers as of 2026-11-29 22:31 local).

---

## 1. `dsh-workspace-changes` — reusable per-turn git-tree technique

Paths: `I/dsh-workspace-changes/README.md`, `src/{index,recorder,git,capture,paths,types,numstat}.ts`.

### 1.1 What it does (README)

- README:44 — per Session with a working directory (not subagent), it takes a **turn-start tree**
  and a **turn-end tree** through a *private temporary index + private object directory*, attaches
  the repository's own object store read-only via `GIT_ALTERNATE_OBJECT_DIRECTORIES`; repository
  index/objects/work tree/refs stay untouched; session disposal removes the directory.
- README:46 — after `write`/`edit`/mutating `str_replace_editor`, it copies the file *before* the
  mutation into the Session temp dir (once per path per turn), and again at turn end; copies are
  named by SHA-1 → content-addressed dedupe. No git needed for this half.
- README:60 — one `TurnRecorder` per Session serializes its git work. `turn/start` queues the
  baseline: `rev-parse` locates the repo once, creates the private object dir, then
  `add --all --ignore-errors` into a temp index **seeded from the repository's index**, `write-tree`.
  Every `tools/pre-execute` **waits for the queue** so no mutation precedes its baseline; the
  `fs/write-intent`/`fs/edit-intent`/`fs/delete-intent` waterfalls delegate the guard decision,
  then queue+await the capture of the resolved target before mutation; `tool/result` marks work to
  record. `agent/turn-stopping` records inside the turn: second snapshot,
  `diff-tree -r -M --numstat`, `check-ignore` for captured paths, second copy/comparison, append the
  `workspace/changes` event, store the summary. `turn/end` records again only when tool results
  settled after the last attempt.
- README:62 — git runs via `subprocess` with scrubbed env, `GIT_CONFIG_COUNT=0`,
  `GIT_TERMINAL_PROMPT=0`, `GIT_OPTIONAL_LOCKS=0`, a configured timeout and bounded output.
- README:88-98 limitations, e.g. snapshots/copies live only for the Session in this Host process
  (no restart persistence — the exact gap timeback fills); first snapshot writes every untracked
  non-ignored file; two git features still write into the real repo (`core.splitIndex`,
  git-lfs clean filter) README:89; git 2.13+ needed for `rev-parse --absolute-git-dir` README:90;
  no-git fallback lists file-tool edits only README:93; user edits during a turn are attributed to
  that turn README:92; **macOS developer-tools stub** `/usr/bin/git` counts as absent README:90.

### 1.2 Exact code (reusable)

`src/git.ts:55-80` — the git runner, the core reusable pattern:

```ts
// git.ts:56-69
const timeout = AbortSignal.timeout(this.limits.timeoutMs)
const signal = AbortSignal.any([options.signal, timeout])
const handle = this.subprocess.spawn({
  argv: [this.executable, ...args],
  cwd: options.cwd,
  stdio: {
    stdin: options.stdin === undefined ? 'ignore' : { data: options.stdin },
    stdout: { maxBytes: options.maxBytes ?? this.limits.outputMaxBytes },
    stderr: { maxBytes: STDERR_TAIL_BYTES },        // 16 KiB
  },
  graceMs: TERMINATE_GRACE_MS,                       // 2000
  signal,
  env: { GIT_CONFIG_COUNT: '0', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', ...options.env },
})
const outcome = await handle.done
if (signal.aborted) throw new Error(...)            // timeout vs abort classified by callers
const stdout = handle.collected.stdout?.readFrom(0) ?? { text: '', lossy: false }
return { exitCode: outcome.exitCode, stdout: stdout.text, stderr, truncated: stdout.lossy }
```

`git.ts:127-141` `locateGitWorkspace`: `rev-parse --show-toplevel --absolute-git-dir --git-path objects`;
exit 128 + `/not a git repository/i` ⇒ **null** (plain directory; no snapshot). Then
`env = { GIT_OBJECT_DIRECTORY: <scratch>/objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: <repo objects> }`
and `excludes` when the scratch dir lies inside the work tree.

`git.ts:154-172` `snapshotTree` (the per-snapshot index recipe):

```ts
const scratch = await mkdtemp(join(workspace.scratch, 'index-'))
const index = join(scratch, 'index')
await copyFile(join(workspace.gitDir, 'index'), index).catch(e => { if (!isMissing(e)) throw e }) // fresh `git init` has no index
const env = { ...workspace.env, GIT_INDEX_FILE: index }
const pathspec = workspace.excludes.length === 0 ? [] : ['--', '.', ...workspace.excludes.map(p => `:(exclude)${p}`)]
const added = await git.run(['add', '--all', '--ignore-errors', ...pathspec], { cwd: workspace.root, env, signal })
if (added.exitCode !== 1) ok(added, `git add in ${workspace.root}`) // exit 1 = unreadable files skipped
return ok(await git.run(['write-tree'], { cwd: workspace.root, env, signal }), 'git write-tree').stdout.trim()
```

`git.ts:231-240` `diffTrees`: `git diff-tree -r -M -z --numstat <before> <after>`, abort with a
clear error if `truncated` (cap 8 MiB). `numstat.ts:20-51` parses NUL-terminated records, including
rename records (`""` path then old, new).

`git.ts:251-258` `gitlinkPaths`: `ls-files -z --stage`, entries starting `160000 ` are nested
repos/submodules — contents never entered. `git.ts:270-279` `ignoredPaths`:
`git check-ignore -z --stdin` with NUL-joined input; exit 1 = none ignored.

`src/index.ts:72-86` macOS guard (must be reused by timeback):

```ts
executable = await ctx.subprocess.resolveExecutable('git', undefined, signal)
if (process.platform !== 'darwin' || executable !== '/usr/bin/git') return executable
const probe = ctx.subprocess.spawn({ argv: ['/usr/bin/xcode-select', '-p'], cwd: homedir(), ... })
return (await probe.done.catch(() => ({ exitCode: null }))).exitCode === 0 ? executable : null
```

`src/index.ts:145-188` hooks (exact names):
`ctx.on('session/event', …)` for `turn/start`, `tool/result`, `turn/end`;
`ctx.on('session/disposed', …)`; `ctx.on('agent/turn-stopping', async ({agent, turn}) => …)` (awaited);
`ctx.on('fs/write-intent' | 'fs/edit-intent' | 'fs/delete-intent', …, { prepend: true })` — each
listener first `await next()` (obtain the policy guard decision), then captures and awaits
`recorder.settled()`; `ctx.on('tools/pre-execute', async (exec, next) => { mutations.set(exec, recorder); await recorder.settled(); return next() })`.
`src/index.ts:31` `inject = ['subprocess', 'fs']`; `:59-62` skip subagent sessions
(`origin === 'subagent' || delegationDepth ?? 0 > 0`).

`recorder.ts:131-147` baseline queue, `:155-165` capture (canonicalize path via `realpath`),
`:181-195` stopping/end gating, `:243-248` disposal, `:250-261` serialized `enqueue`.
`capture.ts:38-70` whole-file capture: caps read at `maxBytes+1`, SHA-1-addressed write with
`flag:'wx'` (identical bytes stored once), binary probe = NUL in first 8000 bytes
(`BINARY_PROBE_BYTES`, capture.ts:12).

Reuse verdict: the runner/env/timeout/index/capture patterns are directly reusable; the
**object-store strategy is not** for persistent restore — temp objects + alternates into the user's
repository die with the Session and depend on the user's repo surviving `gc`. Timeback needs its own
persistent repo, which also removes the "workspace must be a git repo" restriction.

---

## 2. `dsh-subprocess` — exact API for git

Paths: `I/dsh-subprocess/README.md`, `src/{index,types,error}.ts`.

- `SubprocessRuntime` (`src/index.ts:124-170`): `resolveExecutable(command, env?, signal?)`;
  `spawn(spec): SubprocessHandle`; `spawnTerminal(spec)`. One provider per composition.
- `SubprocessSpawnSpec` (`types.ts:77-107`): `argv` (never shell-interpreted), **`cwd: string`**,
  `stdio: { stdin, stdout, stderr, control? }`, `graceMs` (positive, ≤MAX_TIMER_DELAY_MS),
  `signal?: AbortSignal` (starts termination), `env?: ProcessEnv` merged **after** the credential/`DSH_*` scrub.
- `stdio` (`types.ts:36-69`): stdin `'ignore' | 'pipe' | {data:string}`; stdout/stderr
  `'pipe' | 'inherit' | {maxBytes:number, spill?:{maxBytes:number}}`.
- Outcome (`types.ts:116-121`): `{exitCode: number|null, signal: Signals|null}` — no timeout/cancel
  classification; caller compares its own signals. `done` rejects only for spawn/provider failure.
- Readers (`types.ts:142-159`): `handle.collected.stdout?.readFrom(offset) → {text,nextOffset,lossy,spillPath?}`
  (offset-based/non-consuming; `lossy` = head lost, text is the retained tail).
- Error shape (`error.ts:15-21,35-55`): `SubprocessError extends HarnessError` with
  `code ∈ {SUBPROCESS_INVALID_ARGV, SUBPROCESS_EXECUTABLE_NOT_FOUND, SUBPROCESS_SPAWN_NOT_FOUND,
  SUBPROCESS_SPAWN_FAILED, SUBPROCESS_RUNNER_FAILED, SUBPROCESS_RUNNER_IPC_FAILED, SUBPROCESS_PTY_UNAVAILABLE}`;
  `subprocessSpawnFailure()` maps raw errno (`ENOENT`→SPAWN_NOT_FOUND). Timeout/abort surface as the
  caller's own abort state, not as a code — wrap `AbortSignal.timeout()` yourself.
- Environment scrub (`index.ts:73-87`): ambient `KEY|PASSWORD|SECRET|TOKEN` names and `DSH_*` are
  removed; explicit `env` values survive; proxy overlay applied. So `GIT_CONFIG_KEY_*` from the
  ambient environment is gone — `GIT_CONFIG_COUNT=0` (workspace-changes) or explicit `GIT_CONFIG_COUNT=n`
  with your own `GIT_CONFIG_KEY_i`/`VALUE_i` both work.

Working batch pattern (VERIFIED against the real provider, including the gotcha below):

```ts
const executable = await ctx.subprocess.resolveExecutable('git', undefined, signal) // throws if missing
const handle = ctx.subprocess.spawn({
  argv: [executable, '--git-dir', gitDir, '--work-tree', workTree, 'add', '--all', '--ignore-errors'],
  cwd: workTree,                   // MUST be a string (see gotcha)
  stdio: { stdin: 'ignore', stdout: { maxBytes: 8 * 1024 * 1024 }, stderr: { maxBytes: 16 * 1024 } },
  graceMs: 2_000,
  signal: AbortSignal.any([callerSignal, AbortSignal.timeout(timeoutMs)]),
  env: { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_NOSYSTEM: '1',
         GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null', LC_ALL: 'C' },
})
const { exitCode } = await handle.done                       // nonzero exit is a result, not a throw
const out = handle.collected.stdout?.readFrom(0) ?? { text: '', lossy: false }
```

**Gotcha (VERIFIED, high priority):** the local provider validates the spawn spec before spawning —
`I/dsh-subprocess-local/lib/index.js:1543-1554` (`validateNoNullByte("options.cwd", spec.cwd)`),
and `validateSubprocessSpec` does not check `cwd` at all. Passing `cwd: undefined` throws
`TypeError: Cannot read properties of undefined (reading 'includes')` synchronously (reproduced by
importing `targetEnvironment` from `I/dsh-subprocess-local/lib/runner-launch-CKTiL8M8.js`).
A `fakeSubprocess` test double that calls `node:child_process.spawn(..., {cwd: undefined})` hides it.

---

## 3. `dsh-fs`, `dsh-tool-fs`, `dsh-fs-observation-policy`

### 3.1 Service `ctx.fs` — exact API (`I/dsh-fs/src/index.ts`, `src/types.ts`)

Abstract `FileSystem extends Service` (registered as `fs`), methods (index.ts lines):
`resolve(path,{cwd?,signal?}) → FsTarget` :149 · `processPath(target) → string` :159 ·
`contains(parent,child)` :190 · `stat(target,signal) → FsInfo|undefined` :198 ·
`lstat(path,{cwd?},signal) → FsPathInfo|undefined` :214 · `readText(target)` :222 ·
`streamText(target)` :233 · `readBytes(target,signal,maxBytes)` :245 ·
`readByteRange(target,{offset,length},signal)` :260 · `listDir(target)` :269 ·
`writeText(target,content,expected?,signal?,sandboxPolicy?)` :283 ·
`editText(target,{oldString,newString,replaceAll},expected?,…)` :304 ·
`patchText(target,hunks,expected?,…)` :325 · `deleteFile(target,expected?,…)` :345 ·
`moveFile(source,destination,{hunks?,expectedSource?,expectedDestination?},…)` :368.
There is **no rename/copy/writeBytes/symlink/mode API** — a host plugin that must restore binary
bytes, symlinks or modes cannot do it through `ctx.fs`; use `node:fs/promises` (or git).
`watch(target, changed, signal)` :117 exists (base class rejects; `dsh-fs-local` implements chokidar).

Types (`src/types.ts`): `FsTarget{targetKey: branded opaque, displayPath}` :60-68; `FsInfo
{version,type:'file'|'directory'|'other',size?}` :76-83; `FsPathInfo{…,'symlink'…}` :91-98;
`FsWriteIntent = {kind:'createIfAbsent'} | {kind:'replaceIfVersion',version}` :123-125;
`FsWriteOutcome{operation,before:string|null,after}` :128-144 (whole pre/post text — a free
per-save diff basis, but only UTF-8 text); `FS_ERROR_CODES` :190-207 include `FS_SANDBOX_DENIED`,
`FS_STALE_VERSION`, `FS_ARBORTED`, `FS_TOO_LARGE`; `FsError extends HarnessError` :218-226.

Sandbox integration: every mutating fs method takes `sandboxPolicy?: SandboxExecutionPolicy`; the
sandboxing provider (`dsh-fs-sandbox`, mounted in the web profile) calls
`ctx.sandboxPolicy.resolve()` when the arg is omitted and throws `FS_SANDBOX_DENIED`
(`I/dsh-fs-sandbox/src/index.ts:156-177`). `ctx.fs.sandboxMode` advertises the backend default.

### 3.2 Mutation-intent hooks (`I/dsh-fs/src/index.ts:53-95`) — exact names/payloads/semantics

- `'fs/write-intent' (target: FsTarget, actor: object|undefined, next: () => FsWriteIntent|undefined|Promise<…>) => Promise<FsWriteIntent|undefined>` — **waterfall, single-slot decision**.
- `'fs/edit-intent' (target, actor, next: () => {version: FsVersion}|undefined|Promise<…>) => Promise<{version}|undefined>` — same semantics.
- `'fs/delete-intent' (target, actor, next)` — same.
- `'fs/observed' (target, observation: {kind:'present',version}|{kind:'absent'}, actor)` — **emit**, listeners must be synchronous and non-throwing.

"Single-slot decision: calling `next()` yields the bare provider's unconditional write; the first
listener that returns an intent owns the decision rather than composing with peers" (d.ts comment).
The actor is the `ToolExecution` object itself: `dsh-tool-fs` passes its `exec`
(`write.ts:121`, `edit.ts:133`, `patch/plan.ts:78-93`); `fs-observation-policy` narrows it
structurally to `{agent?:{session?:object}}` (`I/dsh-fs-observation-policy/src/types.ts:23-29`) and
keys state by `agent.session`.

`fs-observation-policy` itself (`src/index.ts:115-141`) registers the three intent listeners
*without* calling `next()`, returning `createIfAbsent` for unseen/absent targets and
`replaceIfVersion` for a prior present observation; edit/delete throw `FS_NOT_OBSERVED` /
`FS_NOT_FOUND` unless the file was read first.

**Capture-before-mutation recipe (VERIFIED reading + same as workspace-changes):** listen with
`{prepend:true}`, `const intent = await next()` first (so the policy's guard decision is made and a
denial aborts before you spend I/O), then copy the target *and await it* before returning the
intent; the tool only calls `ctx.fs.writeText` after the waterfall resolves, so the copy is ordered
before the mutation. Target path = `ctx.fs.processPath(target)`; resolve symlinks with `realpath`
(the local backend's `targetKey` already is a realpath-like string per types.ts:14 comment, but do
not parse it).

Tool → intent matrix: `write` → `fs/write-intent` (`dsh-tool-fs/src/write.ts:118-124`);
`edit` → `fs/edit-intent` (`edit.ts:133-140`); `str_replace_editor` → both
(`I/dsh-tool-str-replace-editor/src/index.ts:258,294,347`); `apply_patch` add → write-intent,
update → edit-intent, delete → delete-intent, move → edit-intent (source) + write-intent
(destination) then `ctx.fs.moveFile` (`dsh-tool-fs/src/patch/execute.ts:60-130`). There is **no**
standalone `delete` fs tool in the shipped tools (apply_patch is the delete path), so
`fs/delete-intent` coverage is apply_patch-only.

---

## 4. Workspace / CWD / permission roots

- `ctx.workingDirectory` (`I/dsh-working-directory/src/index.ts:76-254`): `get(session): string`
  :141-143 (sync, committed cwd without fs I/O); `ensure(agent, signal)` :154-175 (validates,
  restores original project if the cwd vanished); `set(agent, path, signal)` :188-195.
  Durable event `'working-directory/change' {cwd}` :52-59; session-projection key
  `workingDirectory` :62-67. Host plugins should prefer `ctx.workingDirectory.get(session)` and
  fall back to `session.header.cwd`.
- `Session.header` (`I/dsh-session/src/types.ts:95-129`): `cwd?`, `isSeeded` (fork marker),
  `parentSession?`, `origin?:'subagent'`, `delegationDepth?`, `agentPreset?`. `session.id`.
- `ctx.sandboxPolicy.resolve({session, mode?}) → SandboxExecutionPolicy`
  (`I/dsh-sandbox-policy/src/index.ts:208-236`): `{mode, workspaceRoot: session.header.cwd ?? configured,
  additionalWritableRoots?, sessionId?}`; `registerWritableRoot(session, dir)` :244-258.
  Permission-root helpers: `workspaceWritableRoots(policy)` and `writableRoots(policy)`
  (`I/dsh-sandbox/src/roots.ts:76-105`) — `writableRoots` adds `/tmp` + `os.tmpdir()`; empty under
  `read-only`. `SandboxExecutionPolicy` type at `I/dsh-sandbox/src/index.ts:48-72`.
- Plugin data location: `I/dsh-home-paths/src/index.ts` — `resolveDshHome()` :135,
  `dshHomePath(...segments)` :160, `dshCachePath(...)` :170; honours `$DSH_HOME`, else `~/.dsh`.
  Profile dir: `ctx.profileContext.dir` (`I/dsh-app-boot/lib/types/profile-context.d.ts:9-18`,
  `PROFILES_DIR='profiles'` in `profile.d.ts:27`), present only in a `dsh`-launched profile.
  In this deployment `DSH_HOME=/root/.dsh`, profile `/root/.dsh/profiles/web`.
- Turn state without replay: `ctx.sessionProjections.snapshot(session, ['turnBoundary'])`
  (`I/dsh-session-projection/lib/types/index.d.ts`, `snapshot()`; registry key registered by
  `dsh-agent/src/projection.ts:21-60`, wire-exposed) → `openTurnStartSeq !== null` means a turn is
  open, `lastTurn` is the latest turn. Alternative: register your own host-only projection unit
  (`register({key, stateSchema, init, apply, stateVersion})`) to fold `turn/start`/`turn/end`.
- "Rewind" in DSH = **fork at an event prefix**, not log rewriting: `SessionCommandController.fork(
  {sessionId, atSeq?, allowMigration?})` (`I/dsh-api-session-controller/lib/types/commands.d.ts:47-57`,
  impl `lib/index.js:820-870`) creates a new ordinary Session from the inclusive cut; `forkWorkspace`
  (`lib/index.js:1089-1100`) only reuses the **workspace registration** — it does **not** copy or
  restore files. So timeback's rewind = fork + restore is the correct division of labour.

---

## 5. Restore design (persistent private repo per workspace)

Design: one private repository per canonical work tree under `dataDir/repos/<sha1(cwd)[:16]>`
(task says "per session"; per workspace is better — sessions sharing a cwd share content-addressed
objects; refs are per session/checkpoint). Bare or non-bare both work (VERIFIED): `git init --bare X`
then `git --git-dir=X config core.bare false`, or `git init X` + `--git-dir=X/.git`. Always pass
absolute `--git-dir` and, for add, `--work-tree=<canonical cwd>`; run `checkout-index` with
`cwd = work tree`.

Isolation env (all git calls): `GIT_TERMINAL_PROMPT=0 GIT_OPTIONAL_LOCKS=0 GIT_CONFIG_NOSYSTEM=1
GIT_CONFIG_GLOBAL=/dev/null (NUL on win32) LC_ALL=C`, plus repo-local `core.autocrlf=false
core.safecrlf=false core.logAllRefUpdates=false` (disables reflogs so pruning is simple) and
optionally `core.fileMode`/`core.symlinks`. This isolates the snapshot repo from the user's global
config (autocrlf, excludesFile, filters, hooks, aliases). VERIFIED: a private `.gitignore`-style
`info/exclude` **and** the work tree's own `.gitignore` are both honoured by `git add -A`;
`node_modules/` etc. never enter the snapshot.

### 5.1 Snapshot (VERIFIED command sequence)

```sh
# one-time: repo init + repo-local config (above); info/exclude with default build/cache patterns
git --git-dir=D --work-tree=W -c core.autocrlf=false add --all --ignore-errors   # exit 0, or 1 = unreadable files skipped
git --git-dir=D write-tree                                                      # 40/64-hex tree id
# bind tree to a checkpoint (ref may point at a tree directly — VERIFIED update-ref accepts a tree)
git --git-dir=D update-ref refs/timeback/<session>/<cp-id> <tree>
```

Metadata (checkpoint id, turn, event seq, phase before/after/safety/manual, tree, cwd, labels,
changed-file summary from `diff-tree -r -z --name-status --no-renames <prev> <tree>`) goes in a JSON
registry beside the repos — write it with `writeFileAtomic` + `withFileLock`
(`I/dsh-atomic-write/src/index.ts:80-95,238-273`). Optional: `commit-tree <tree> [-p prev] -m msg`
(needs `-c user.name=… -c user.email=…` or repo-local identity — VERIFIED commit-tree works with
`-c` values) if a commit chain is preferred; refs-to-trees are simpler and enough.

Use a **persistent index** (`GIT_INDEX_FILE=D/index`) not a per-snapshot empty index: git's stat
cache makes repeat snapshots fast, and racy-git protection is real — VERIFIED same-second,
same-size rewrites are still captured (git re-hashes racily-clean entries). An empty index per
snapshot is more obviously correct for ignore-rule changes but re-hashes the whole tree; a per-turn
`git add --dry-run` probe / `maxFiles` guard bounds pathological workspaces.

### 5.2 Restore to snapshot tree C (VERIFIED)

Chosen sequence (safest, resumable, no `--reset` shortcut):

1. Validate: `git --git-dir=D cat-file -t C` == `tree`; canonical `W` exists and is a directory.
2. **Safety snapshot**: capture current state as tree `CUR` first (same `add -A`/`write-tree`),
   `update-ref refs/timeback/<session>/pre-restore-<ts> CUR`. This makes the rewind itself undoable.
3. Diff: `git --git-dir=D diff-tree -r -z --name-status --no-renames CUR C` — NUL-separated
   `<status>\0<path>\0` pairs (VERIFIED format; statuses A/M/D/T; no rename detection needed).
4. Path safety: reject absolute, drive-prefixed, empty/`.`/`..` segments; resolve under `W` and
   verify containment; never touch `.git` (it can never be in the tree — VERIFIED: git silently
   skips a `.git` dir *and* a `.git` gitfile during `add -A` under a foreign `--git-dir`, and the
   user's `.git` file hashes are unchanged after restores).
5. **Preflight collisions** (missing today; see §8): for every target path, if the path currently
   exists as a directory while the target is a file/symlink, or a target ancestor is currently a
   non-directory, inspect on-disk content not covered by `CUR` (ignored/untracked). Refuse or move
   those to a trash dir before deleting — see the verified data-loss case in §5.4.
6. Delete first: for each `D` path (in `CUR`, absent in `C`), `fs.rm(join(W, rel), {force:true})`
   (file or symlink; only then prune now-empty parent dirs, never above `W`). Deleting before
   checkout fixes the tracked `file → dir` parent case.
7. Write: temp index `GIT_INDEX_FILE=D/restore-<uuid>.index`; `git --git-dir=D read-tree C`;
   `git --git-dir=D checkout-index -f -z --stdin` with `cwd=W`, stdin = NUL-terminated list of
   every A/M/T path. checkout-index creates missing parent dirs (VERIFIED), restores exec bit
   (VERIFIED 755), symlinks (VERIFIED), exact bytes for binary/CRLF with `core.autocrlf=false`
   (VERIFIED), and **skips gitlinks silently** (VERIFIED: a 160000 entry on `--stdin` exits 0 and
   leaves the nested repo untouched). Remove the temp index. (Without `read-tree` first,
   `checkout-index --stdin` still works? — do `read-tree` for determinism.)
8. Verify by re-snapshotting (tree should equal C for covered paths) or by diffing worktree vs C.

Fallbacks / alternatives tested:

- `git --work-tree=W checkout C -- .` — **do not use**: with an empty index it fails
  `error: pathspec '.' did not match any file(s) known to git` (VERIFIED); it never deletes extra
  files; it updates the index as a side effect.
- `git --work-tree=W read-tree -u --reset C` — one command that updates index+worktree: if the index
  was first set to `CUR` it deletes extra files, restores/updates files, resolves dir↔file type
  changes, and overwrites dirty tracked files (VERIFIED). But with an empty/stale index it will
  discover paths differently and can delete untracked content; and it offers no per-path control.
  Keep it as a fast path only when index == `CUR` (i.e. snapshot immediately before).
- `git read-tree C` + `checkout-index -a -f --prefix=W/` — all paths at once; `--prefix` **must end
  with a separator**: without the trailing `/` git silently writes `Wfoo` siblings (VERIFIED:
  `wsf.txt`, `wskeep.txt` appeared beside the work tree). Prefer cwd=W with no `--prefix`.
- Deleting extras via `git diff-tree … --diff-filter=D` alone is not enough: type changes
  (T) and dir/file swaps need the checkout+delete combination above.

### 5.3 `.git` integrity and ignored/untracked files

- User's `.git` is never read or written (separate git dir; tree never contains `.git`; VERIFIED
  `.git` file-hash set unchanged; `git status` of the user repo only shows the expected content
  changes of the restored files). Two upstream git features can still write into the user's repo
  (split index, git-lfs clean) per workspace-changes README:89 — avoided here because the private
  repo has its own `.git` dir and git-lfs is not configured for it.
- Ignored files are invisible to snapshots and diffs, so normal restores never touch them —
  `restoreDeletesExtra=false` and pattern excludes protect them. The exception is a **type
  collision** at a path: both `read-tree --reset` and `checkout-index -f` silently remove a
  directory (or an ignored file) that blocks a restored file/symlink (VERIFIED: an ignored
  `p/ignored.log` vanished when target had a file `p`; an ignored file `p2` vanished when target had
  `p2/tracked.txt`). This is destructive and the safety snapshot (git-based) cannot restore ignored
  content. Only a preflight scan + trash/refusal prevents it.
- Directories that exist only as empty dirs cannot be represented (git has no empty dirs) and are
  not restored/pruned except as parents of deleted paths.

### 5.4 Attributes / filters / cross-platform fidelity (VERIFIED probes)

- With global/system config nulled, in-tree `.gitattributes` still applies: `* text=auto` turned a
  CRLF file into LF in the snapshot and restored LF (byte-lossy); `*.txt text eol=crlf` round-tripped
  CRLF but would corrupt an LF file. `filter=foo` with no driver configured is a **passthrough**
  (VERIFIED raw bytes), so arbitrary filter drivers (e.g. git-lfs) are *not* applied and content is
  byte-preserved — a useful side effect of config isolation, but it means user filter semantics are
  intentionally bypassed. Guard: detect `text`/`eol`/`working-tree-encoding` in any `.gitattributes`
  under W and warn (or offer a raw mode: `git hash-object -w --no-filters` + `update-index
  --index-info` for snapshots, and write `git cat-file blob` bytes yourself on restore).
- Symlinks: stored as 120000 blobs, recreated by checkout-index on POSIX (VERIFIED). Windows:
  depends on `core.symlinks`/Developer Mode; set it explicitly and document best-effort.
- Modes: exec bit preserved on POSIX (VERIFIED); Windows `core.fileMode=false` → not tracked.
- Large/binary files: git stores them fine (content-addressed dedupe); the cost is snapshot time/size.
  Bound with `maxFiles`/`maxBytes`, a `--dry-run` file-count probe, timeout, excludes, and compression
  (git zlib) — but no per-file size cap in the git path.
- Cross-platform paths: git always emits `/`; join with `node:path`, validate segments, keep
  case-sensitivity in mind on Windows/macOS (two case-variant paths can collide); don't pass
  `--prefix` on win32 (drive-letter concerns); `GIT_CONFIG_GLOBAL=NUL`.
- Nested repos: `add -A` records a gitlink (`160000 commit <inner-HEAD>`) plus a warning on stderr
  (VERIFIED); it never descends. Restores leave them alone (checkout skips). If the agent deleted a
  nested repo, the D path is deleted recursively on restore of an older snapshot only if it was a
  file/symlink then; a gitlink D should be handled as "delete the nested dir" deliberately, not via
  generic `fs.rm` of entries you cannot restore.

### 5.5 Retention / pruning (content-addressed, bounded)

- Keep last N checkpoints per session by deleting refs of dropped checkpoints:
  `git --git-dir=D update-ref -d refs/timeback/<session>/<cp>`; since `core.logAllRefUpdates=false`
  there are no reflogs to expire (otherwise `git reflog expire --expire=now --all` first), then
  `git --git-dir=D gc --prune=now` (or `git prune --expire=now`) to delete unreachable objects
  (VERIFIED: a commit reachable only from a deleted ref was pruned by `gc --prune=now`; a ref that
  still names a commit keeps it alive, so delete every ref that names the dropped checkpoint). Shared subtrees/blobs survive because
  remaining checkpoint trees still reference them — dedupe is inherent.
- Mutable refs and checkpoints: reflog off, no `HEAD` commits needed. `git count-objects -vH`
  (and `.git/objects/pack` size) gives storage; run gc at idle/plugin dispose, not mid-turn.
- Do not prune by wall time alone: keep at least the last snapshot per branch/turn and the
  pre-restore safety snapshots for a grace period.

### 5.6 Concurrency / durability

- Serialize all snapshot/restore/registry mutations per data dir (in-process promise queue).
- Cross-process/cross-Host safety (two `dsh web` processes, same `$DSH_HOME`): take an exclusive
  lock file with `withFileLock(join(D,'lock'), …)` from `dsh-atomic-write` (VERIFIED design: `wx`
  lock + stale-PID takeover, `I/dsh-atomic-write/src/index.ts:238-273`). Two concurrent
  `git add` on the same index fail hard: `fatal: Unable to create '.../index.lock': File exists`
  (VERIFIED) — the private index is the shared resource.
- After a timeout-kill a stale `D/index.lock` can remain; recover by clearing it only while holding
  the plugin's own file lock (no other git process can be running then).
- Restore while the agent runs: refuse if a turn is open (`turnBoundary.openTurnStartSeq != null`
  via `ctx.sessionProjections.snapshot`, or track `turn/start`→`turn/end`), and serialize restore
  against `tools/pre-execute`/`agent/turn-stopping` so no snapshot/capture interleaves. A user
  can still edit files between the safety snapshot and the checkout — unavoidable with raw FS
  writes; document, and optionally re-stat/compare before each overwrite.

---

## 6. `dsh-atomic-write` and git availability / fallback

- `I/dsh-atomic-write/src/index.ts`: `writeFileAtomic(filename, content, {mode, dirMode?})` :80-95
  (random-suffix `wx` sibling + rename, Windows EACCES/EBUSY/EPERM retries :19-44, no fsync);
  `withFileLock(filename, operation, {signal?, waitMs?})` :238-273 (wx `<file>.lock`, holder PID,
  exponential backoff, stale-PID takeover, timeout). Use for the checkpoint registry JSON and any
  small state files; mode `0o600`, dirMode `0o700` (snapshots can contain secrets).
- Git is **not guaranteed**: workspace-changes treats absent git and the macOS Xcode stub as "no
  git" and logs once (README:44, :90; guard `src/index.ts:72-86`). Timeback currently calls
  `resolveExecutable('git')` only (`src/git-runner.js:56-68`) — on macOS `/usr/bin/git` resolves,
  then every command fails with the xcrun stub error; port the xcode-select probe.
- Fallback when git is unavailable (copy-based, no repo): reuse workspace-changes' capture half —
  on `fs/write-intent|edit-intent|delete-intent` (prepend, `await next()` then capture the resolved
  target before returning) and `tools/pre-execute` (barrier), store whole files as SHA-1-addressed
  blobs in `dataDir/blobs/<sha1>` with `{kind:'absent'|'oversized'|'file', mode, binary}`; at
  `agent/turn-stopping` write a per-turn manifest `{path → capture}`; restore = for each manifest
  entry write/delete the recorded content after hash-verifying the blob. Limits: only file-tool
  edits (shell edits invisible), ignored files only if a tool wrote them, no directory-only entries,
  no exec bit/symlink unless captured explicitly (capture via `lstat` first). `capture.ts:38-70`
  is the reference implementation (maxBytes+1 read, `wx` write, NUL binary probe).
- A hybrid is reasonable: git snapshots when available; the copy store always records tool-edited
  files inside the turn so a rewind restores at least the agent's own edits if git disappeared
  mid-session.

---

## 7. Pitfalls to test (matrix)

1. No `.gitignore` at all, huge `node_modules`/`target`/`dist` (probe file count, timeout, maxFiles;
   ensure excludes work).
2. Workspace not a git repo (must still snapshot — private repo does) and workspace = a git repo
   with uncommitted changes/staged state (user index/objects/refs untouched).
3. Nested git repo / submodule: gitlink recorded, never descended, restore leaves it untouched;
   agent deleting it; user committing inside it between snapshot and restore.
4. Agent deletes a file (D), adds a file (A), renames (A+D with `--no-renames`), changes mode only
   (M), changes symlink target (T), replaces dir with file and vice versa.
5. Same-second same-size edit (racy-git) — persistent-index correctness.
6. Restore while a turn/step is running; restore while a job/shell is running; two tabs/rewinds
   concurrently; snapshot timer vs `turn/end`.
7. User edits files during restore or between safety snapshot and restore (lost update); restore
   while files are open/read-only; permission-denied path; read-only workspace.
8. Ignored/untracked content at a path that changes type (data-loss case §5.3); `.env`, build
   outputs, virtualenvs.
9. `.gitattributes` `text`/`eol`/`working-tree-encoding`; LFS filter; CRLF; BOM; binary with NUL;
   empty file.
10. Unicode / spaces / newline / quote / long path / case-variant names; paths > PATH_MAX; symlink
    loops; symlink to outside the workspace (git stores the link; restore must never write through
    it — checkout-index replaces the link, VERIFIED no escape).
11. Workspace root symlinked or inside `/tmp` or inside `~/.dsh` (repo dir inside work tree → must be
    excluded with `:(exclude)<rel>`; VERIFIED pathspec exclusion works); cwd changes mid-session
    (`working_directory/change`), cwd deleted, multiple sessions sharing one cwd, fork child
    sharing a cwd.
12. Host restart: registry JSON + repos reload; stale `index.lock`; partially written registry
    (atomic write); repository corrupted/pruned externally (handle `cat-file` failure).
13. Git missing / macOS stub / git <2.32 (GIT_CONFIG_GLOBAL) / `git` in a weird PATH; timeout kill
    mid-`add`; disk full while writing blobs.
14. Sandbox/permission roots: restore path outside `writableRoots(policy)`; read-only session mode;
    restore through `ctx.fs` (would need sandboxPolicy) vs direct Host fs (bypasses).
15. Secrets: snapshot of `.env`/keys lands under data dir — permissions and docs.
16. Subagent sessions must be ignored (origin/delegationDepth); sessions created before install;
    `capture:off`; manual checkpoint mid-turn.
17. Concurrent two Host processes on the same data dir (index.lock fatal — needs `withFileLock`).

---

## 8. Review of the in-progress `/home/kali/timeback` (as of 2026-11-29 22:31)

Well-aligned with the verified design: private repo per workspace (`src/snapshots.js:113-160`),
refs-to-trees (`:260-300`), `info/exclude` defaults, persistent private index, `add -A
--ignore-errors` with exit-1 acceptance (`:242-256`), `diff-tree -r -z --name-status --no-renames`,
temp-index + `read-tree` + `checkout-index -z --stdin`, deletion + empty-dir pruning, safety
snapshot before restore (`src/service.js:455-490`), `sessionController.fork` for the conversation
(`:430-450`), atomic-ish registry JSON (`src/registry.js:69-78`), turn hooks
`session/event{turn/start,user/message,turn/end}` + `agent/turn-stopping` + `tools/pre-execute`
(`index.js:207-225`), subagent exclusion, sandbox/approval bypass documented in README.
Residual risks found (all VERIFIED against real git/provider code):

- **R1 (critical, reproducible): `cwd: undefined` spawn throws.** `src/git-runner.js:104` passes
  `cwd: options?.cwd`, and most calls omit cwd (`ensureRepo` init/config `:121-135`, `git()`
  `:233` used by add/write-tree/update-ref/diff-tree/cat-file/read-tree). The real provider
  (`I/dsh-subprocess-local/lib/index.js:1543-1554`) throws
  `TypeError: Cannot read properties of undefined (reading 'includes')` before spawning; only the
  `test/fake-subprocess.js` double tolerates it. Fix: `cwd: options?.cwd ?? process.cwd()` and pass
  `repo.cwd` for all repo commands; make the fake validate cwd.
- **R2: restore can delete ignored/untracked content.** `clearConflict` (`snapshots.js:440-451`)
  `fs.rm(recursive)` a directory blocking a restored file; git's own `read-tree/checkout-index`
  would have removed it anyway (VERIFIED). Safety snapshot cannot recover ignored files. Add a
  preflight collision scan (target path vs current tree coverage) and refuse or move to trash.
- **R3: checkout runs before deletions** (`restore` `:357-404`): when a target path's parent is a
  currently tracked file, checkout fails, `clearConflict` sees nothing at the child path, path is
  reported failed, then the deletion removes the blocker — leaving the file unrestored. Delete D
  paths first (or retry after deletions).
- **R4: gitlink paths** are counted as restored but silently skipped (VERIFIED checkout-index exit 0
  on a 160000 path); deleting a gitlink path via `fs.rm` removes the nested repository. Handle
  explicitly.
- **R5: attributes conversions** (`text`, `eol`, `working-tree-encoding`) make snapshots lossy
  (VERIFIED CRLF→LF). Detect and warn; offer raw blob restore mode.
- **R6: retention only trims JSON** (`registry.js:153-154`); refs and objects for dropped
  checkpoints are never deleted, so repositories grow without bound. Add ref deletion + `gc
  --prune=now` (with `core.logAllRefUpdates=false`) at idle, and a per-repo size cap.
- **R7: macOS stub** not handled (see §6). **R8: stale private `index.lock`** after a timeout-killed
  `add` is not recovered. **R9: `isRunning`** (`service.js:500-514`) uses
  `sessionController.list` with a 3 s timeout and returns false on failure — a running turn may be
  missed (check-then-restore race). Prefer the `turnBoundary` projection/open-turn tracking + a
  per-session mutex. **R10: no cross-process lock** across two Hosts sharing `dataDir` (index.lock).
  **R11:** `$DSH_HOME/timeback` (not the profile dir) is the default in this deployment
  (`DSH_HOME=/root/.dsh`); profileContext.dir is only the fallback — decide which the task wants.
  **R12:** snapshots contain unignored secrets; directory mode should be 0700 and documented.
