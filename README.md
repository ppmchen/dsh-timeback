# dsh-timeback (时间回溯)

[![npm](https://img.shields.io/npm/v/dsh-timeback)](https://www.npmjs.com/package/dsh-timeback)

A DeepSeek Harness plugin that combines two things the built-in UI keeps apart:

1. **A conversation tree** — branch a conversation at any completed turn; the old
   history stays intact.
2. **Workspace snapshots tied to the conversation** — after you enable recording
   for a workspace, every turn records the state of the work tree, so a rewind
   also restores the files the agent had at that point.
3. **A Markdown notes board** — cards carry free-text (Markdown) notes, and a
   global notes page holds analysis/decisions from the user or the session; a
   rewind restores the board to the state it had at that checkpoint.
4. **Constraints** — two free-form rule scopes below the workspace snapshot
   block: **workspace constraints** apply to every Session in that workspace
   (including subdirectories), while **this-session constraints** apply only to
   the current Session. Both are injected once per turn into the logged model
   context (for example “all experiments must print logs” or “do not modify
   secret.txt”).

Recording is **opt-in per workspace and off by default**. The switch is a
**workspace-level flag stored against the workspace directory**: enabling a
directory covers the Sessions in it **and its subdirectories** (a nested
workspace inherits it, so a rewind never misses files). A subdirectory can be
turned off individually: unchecking it stores an override and it stays off even
while the parent keeps recording; the panel lists such opt-outs with a
“restore inherited” button. This keeps unrelated workspaces (a home directory, a
dataset folder) untouched.

You can set it in three workspace-level places:

1. **Workspace menu** — the Workspace's “⋯” / right-click menu has
   “时间回溯：开启/关闭此工作区记录”.
2. **New Session row** — right after “Add workspace…” creates a Workspace and
   opens its blank Session, a “时间回溯记录” checkbox appears in that row (next to
   the Workspace/preset controls), so the flag can be chosen at creation time.
3. **Timeback panel** — the “记录此工作区并保存文件快照” switch (same flag).

DSH's “Add workspace…” directory chooser is a single-slot dialog supplied by the
directory-picker package; a third-party plugin cannot add a field inside it
without replacing that picker, so the checkbox appears in the same creation flow
immediately after the Workspace exists, and in the Workspace's own menu for later
changes.

The result: when the agent does something wrong, go back to the turn before the
mistake, get the files back, and continue in a branch that only carries the
conversation up to that turn. Wrong turns stay on the old branch, out of context.

```
before a mistake                 rewind from the Timeback panel
                                 ┌──────────────────────────────────────────┐
conversation: A ─ B ─ C ─ D      │  A ─ B ─ C ─ D   (old branch, kept)      │
files:        s0  s1  s2  s3     │          └─ C′   (new branch, context A─C)│
                                 │  files restored to s2                    │
                                 └──────────────────────────────────────────┘
```

## Where it appears

- **Notes board** — its own right-sidebar tab (open it from the Timeback panel
  header or the sidebar guide): a Markdown board **scoped to the current
  workspace** (different workspaces keep separate boards; sessions in the same
  directory share one), for hand-written notes and for notes written by the
  session through `timeback_note`.
- **Card notes** — every canvas card has a 📝 button; the Markdown note shows on
  the card and in the detail pane.
- **Card conversation** — clicking a checkpoint card opens that turn's user
  prompt and assistant reply with a composer underneath. Sending from the tail
  card continues the current session; sending from any earlier card creates a
  new branch (named after the message by default) and sends there.
- **Canvas doodles** — the conversation card canvas has a ✏️ doodle mode for
  freehand annotations over branches/cards, with a clear action. Doodles are kept
  per branch family in local storage and scale/pan together with the canvas.
- **Workspace menu / New Session row**: the workspace-level recording switch
  (see above).
- **Right sidebar → timeback tab**: the same recording switch, plus a
  **card-based conversation map**: every turn is a card, cards of one branch run
  left-to-right in their own coloured lane, forked branches start from the fork
  turn with cubic connectors, and the current root→Session path is highlighted.
  Drag empty space to pan, wheel or toolbar buttons to zoom, **适应** fits the map
  to the viewport; click a card to open its checkpoint detail (before/after
  snapshots, changed-file counts, “回到这里 / 仅恢复文件 / 仅分支”) below the map.
  **Double-click a card or its lane name to jump back to that conversation**,
  **drag cards anywhere** to arrange them (the canvas grows; near a border the
  view pans gently — time-based and depth-damped, at most ~55 px/s — so a card
  can be dropped far outside the current view without flying off; branch names
  live inside the cards; positions are remembered per branch
  family, **复位** restores the automatic layout; **⤢** expands the canvas
  height). Every branchable card has
  **⑂ 分支** (fork at the checkpoint without touching files) and **✕ 删后续**
  (delete everything after the node, see below). A **Tree / List** toggle keeps
  the flat list view for long histories.
- **Three ways in**: the composer row pill “⏱ 时间回溯”, the clock button in the
  conversation header, and the guide entry in the right sidebar. All three open
  the panel; the panel's first card is the per-workspace **全选** switch and the
folder/file selection tree for that workspace.
- **Model tools**: `timeback_tree`, `timeback_checkpoint`, `timeback_rewind`, so the
  agent can inspect its own checkpoints and self-correct when asked.
- The map is a pannable/zoomable canvas of cards: a lane per branch Session, one
  card per turn (`T1`, `T2`, …) or branch-start marker, cubic connectors along a
  branch and from the fork turn to the child branch, per-lane colours, and
  current-path highlight. Manual checkpoints are folded into their turn card
  (shown in the detail panel). Cards can be dragged (positions persist in the
  browser per root Session) and double-clicked to return to their conversation.
  Histories longer than 120 turns are truncated in the map and point at the List
  view. The interaction model is inspired by the community conversation-map
  plugins (see ACKNOWLEDGEMENTS); the implementation is original and depends on
  no third-party canvas/layout library.
- **Panel behavior**: after a rewind/delete-after the panel refreshes the Session
  catalog and switches to the new branch automatically; if navigation fails it
  still offers “打开新分支” and reports the failure. A “用安全快照恢复” / “Restore
  the safety snapshot” button undoes the restore.

## DSH compatibility

- `engines.dsh`: `>=0.2.2-rc.1 <0.4.0-0` — supports the DSH 0.2.2 line and the
  DSH 0.3.x line (including 0.3.0 prereleases).
- Verified against DSH **0.3.0-rc.2** on a real Host: plugin load, the
  `timeback_*` tools, HTTP routes, turn snapshots, Session fork/rewind, file
  restore and prune/archive. The DSH 0.3 client manifest also serves
  `dsh-timeback/client.js`.
- The 0.2.x API surface is kept compatible (title snapshots, Session store and
  pre-step/tool hooks are handled in both shapes); the full 0.2.x live run was
  not repeated for this release.

## Install

Pick the profile you actually use (`web` for `dsh web`/browser, `desktop` for the
desktop app):

```bash
# From npm (published: https://www.npmjs.com/package/dsh-timeback)
dsh plugin --profile web add dsh-timeback
dsh plugin --profile web add dsh-timeback@0.7.13   # pin a release

# Straight from GitHub (no npm release needed)
dsh plugin --profile web add github:<owner>/dsh-timeback
dsh plugin --profile web add github:<owner>/dsh-timeback#v0.5.9

# From a local checkout or a packed tarball
dsh plugin --profile web add /path/to/timeback
npm pack && dsh plugin --profile web add ./dsh-timeback-0.5.9.tgz
```

Or in the Web GUI: **Plugins → Add plugin → local directory**. After installation
restart `dsh web` (or the desktop app), hard-refresh the page, and open a new
session: the Host plugin row is `timeback`, and the panel build marker should
match `package.json` (e.g. `0.5.10+hero`). Recording is **off by default** — enable
it for a workspace first.

Publishing this repository (GitHub → npm → plugin market) is documented step by
step in [docs/PUBLISHING.md](docs/PUBLISHING.md); the self-hosted index, awesome
catalog PR and community directory steps are in [docs/MARKET.md](docs/MARKET.md).
License and marketplace-index details are in
[docs/LICENSES-AND-PUBLISHING.md](docs/LICENSES-AND-PUBLISHING.md).

## Desktop compatibility

The browser half targets both the Web GUI and the desktop WebView:

- No `window.prompt` dependency: branch names and Markdown link URLs use in-app
  dialogs/inputs.
- Destructive confirmations use an in-app dialog whenever
  `globalThis.dshDesktop` is present (Desktop can suppress native script
  dialogs), and fall back to the in-app dialog on any other host where
  `window.confirm` is unavailable or throws.
- The Host accepts board payloads up to 8 MiB so two imported images do not hit
  the old 2 MiB request cap; individual images remain capped at 1.5 MB.
- Overlays start below Desktop's window caption/titlebar via
  `--dsh-frame-overlay-top`; IME Enter is guarded with `isComposing`/keyCode 229;
  table imports detect UTF-8/UTF-16/GBK encodings and warn when their 50×20 cell
  bounds truncate content.
- The private snapshot repository enables `core.longpaths` for Windows, and
  Desktop on macOS falls back to Homebrew/MacPorts git paths when a
  Finder-launched app inherits a minimal PATH.
- `sessionTitle.get()` snapshots are normalized to plain strings before being
  stored as branch titles.
- File pickers attach a visible 1×1 input to the document instead of a detached
  or far-off-screen element, and clean it up on `change`/`cancel`/window focus
  rather than a short timeout that could remove it while the native picker is
  still open.
- Opening a newly forked branch refreshes the client Session catalog first; a
  failed navigation is surfaced instead of silently leaving the source
  conversation open.
- `sessionTitle.rename` may be synchronous in desktop integrations and is never
  assumed to return a Promise.
- Rich-text formatting falls back to a DOM Range wrapper where `execCommand` is
  unavailable; screen colour sampling reports unsupported/insecure contexts and
  the RGB/HEX colour controls remain usable.
- Low-level pointer, wheel and DPR handling avoids blurry card text on WebViews;
  all storage access is guarded.

## Delete after a node (prune)

Every branchable card has a danger **✕ 删后续** action; after a normal rewind the
result banner also offers **删除旧会话之后的记录**. Both perform the same
transaction:

1. fork a new branch at the selected checkpoint (and restore its file snapshot,
   unless branch-only was requested); if a truncated branch at that same cut
   already exists, it is reused: files/board are still restored and the kept
   history is copied into it, but no second fork is created;
2. archive the old session, plus every branch that was forked *after* that
   checkpoint and all of their descendants;
3. hide archived sessions from the map.

DSH session logs are **append-only**, so a conversation cannot be physically
truncated. “Delete after” is therefore truncation-by-branch plus archival; the
archived sessions stay recoverable from the DSH sidebar archive list (unarchive
one and it can appear in the map again). The map reads the workspace archive set,
so archiving or unarchiving a session through DSH is reflected immediately.

## How a rewind works

- At every turn boundary **in an enabled workspace** the Host records a
  **checkpoint**: the inclusive Session event sequence (the conversation
  position) plus a complete snapshot of the work tree. Before-turn and
  after-turn snapshots are both kept.
- **Rewind** asks the Session controller to fork the conversation at the
  checkpoint's sequence — an append-only log is never rewritten, so the old
  branch remains — and then restores files from the checkpoint's snapshot.
  Restore rewrites only differing paths, restores deleted files and modes,
  recreates symlinks, and (by default) deletes files created after that point.
- When another recorded branch shares the same work tree, rewind becomes
  **path-scoped**: only paths changed by *this* Session’s own turns after the
  cut are restored, and paths another branch wrote after this Session’s latest
  snapshot are left untouched. If no other branch shares the workspace, the full
  snapshot restore is used.
- Before touching any file it records a **safety snapshot**, so the rewind itself
  can be undone.
- Branching only (`branch-only`) and file-only restore (`files-only`) are also
  available.
- Each checkpoint also stores the **notes-board version** it saw, and a rewind
  restores that Markdown state too (the old board versions stay in history).

The enabled-workspace list and checkpoints are stored in a JSON registry under
`<DSH_HOME>/timeback/`. Snapshots are stored in a **private git object store per
workspace** under `<DSH_HOME>/timeback/repos/<hash>/`. The workspace's own `.git` directory, index,
commits and refs are never read or written. `node_modules/`, virtualenvs and
caches are excluded by default (configurable), keeping snapshots small and fast.

## Notes board (记录板 · sticky notes)

The board is a **sticky-note canvas** with a graph-paper background. Boards are
scoped to the workspace directory, so two projects never mix their notes; the
old global board is migrated into the first workspace that opens the board.
Clicking outside the note editor saves the draft automatically (the explicit
“cancel” button is the only way to discard).

- **Movable sticky notes** — every Markdown note is a card you can drag around the
  grid; positions and colours are remembered per board.
- **Table and image windows** — the toolbar's **插入** menu opens a resizable,
  draggable table window (cells are directly editable), imports CSV/TSV/Markdown
  tables from a file, or imports an image (up to ~1.5 MB) as an image window.
  Window positions/sizes/table rows/image data persist and roll back with rewind.
- **Free text** — the board toolbar's **文本** button adds plain text anywhere on
  the canvas; double-click (or ✎) edits it, with font colour, custom colour and a
  8–72 px font-size control. Text moves by dragging and is stored/rewound with the
  board.
- **Full Markdown document pages** — **新建完整 md** creates a larger document card
  that always shows the rendered Markdown (expanded preview by default). Drag its
  header to move it and its bottom-right corner to resize; sizes are persisted and
  the Markdown still rolls back with a rewind. The `timeback_note` tool can create
  one with `kind: "doc"`.
- **Drawing tools** — pen with an adjustable **size slider (1–8 px)**, eraser,
  a dedicated **colour box** (native picker, R/G/B sliders, HEX field, common
  colours and a **recent list that only records colours you actually drew with** —
  dragging the RGB sliders does not pollute it — plus an **EyeDropper** screen
  sampler where supported; the button always responds and explains when the
  browser cannot sample the screen, with the HEX/system picker as fallback)
  and one grouped **常用图形** dropdown (rectangle, ellipse, line, arrow, triangle;
  hold Ctrl/Shift while dragging to constrain:
  rectangles/ellipses become square/circular, lines/arrows snap to 45°
  directions, including diagonals). A **“便签可画” switch** decides whether the
  pen/shape tools may draw on sticky notes or only on the grid. Drawings are stored
  with the board and **roll back with a rewind** just like the Markdown entries.
  Pen strokes and shapes can **cross the sticky boundary** (start on the grid and
  continue onto a note, or the reverse). A pen stroke is split at the crossing
  point with no gap, and a shape is drawn on **both** the grid and every sticky it
  crossed (each layer clips its own copy).
  With the Move tool, dragging empty grid pans the canvas; on open the view
  **auto-fits** every note and stroke (zoom + scroll) and the **自动调整** button
  recomputes that fit whenever the board grows. Manual zoom is available with the
  toolbar **− / % / +** buttons (the percentage resets to 100%) or **Ctrl/⌘ +
  mouse wheel / trackpad pinch**, anchored at the pointer. Stickies drag under the
  cursor and have a bottom-right **resize handle** (sizes are saved with the board). The canvas is a
  4000×3000 grid that scrolls with the content. **打开 md**
  opens a large Markdown reader overlay.
- **New sticky** — the “新建便签” button opens the centred Markdown editor
  (resizable dialog); saving creates a note and places a sticky card.
- **Session notes are hyperlink stickies** — when the model writes a note through
  `timeback_note`, it is created as a Markdown file and appears on the board as a
  compact 🔗 **link sticky**; clicking it reveals the note.
- **Graph links (路径)** — every sticky has four anchor points (top/right/bottom/
  left). Pick the 🔗 **路径** tool, drag from one anchor to another sticky and the
  two notes become connected by a curved path; the same anchor pair always renders
  the same curve in both directions (A→B and B→A overlap exactly). Links are stored
  as board edges, roll back with rewinds, and can be deleted by clicking them (or
  with **清路径**).
- **Markdown below the canvas** — the bottom pane always shows the current board
  contents fully rendered with **larger typography** (H1 24px, H2 21px, body
  14.5px, code 13px…), with edit/delete/open actions, so the Markdown documents
  stay readable even when the canvas is full.
- **WYSIWYG Markdown editor (SiYuan-inspired)** — creating/editing a sticky opens
  a rich editing area where you **type directly into the formatted document**.
  Select 你好, press **B**, and it becomes **bold** immediately; the document is
  serialized back to Markdown as you type. Toolbar: H1–H3, bold/italic/strike,
  inline code, code block, bullet/numbered/task lists, quote, link, divider and
  **text colour** (common palette + custom picker, stored as safe
  `<span style="color:#rrggbb">…</span>` Markdown). Tabs switch between
  **富文本 / 源码 / 预览**; the preview is one continuous document with no block
  separators or line labels. Card notes (📝) use the same editor.

Every board change (notes, layout, drawings) is a numbered board revision and is
captured by checkpoints: rewinding restores the sticky layout and drawings at that
point together with the conversation and files. History lives under
`<DSH_HOME>/timeback/notes-history/`.

## Using it

1. Enable recording **for the workspace**: tick the “时间回溯记录” checkbox when the
   new Workspace's Session opens, use the Workspace's “⋯” menu, or tick
   **记录此工作区并保存文件快照** in the Timeback panel. Only enabled workspaces
   record; switching it off stops every Session in that workspace while keeping
   existing checkpoints rewindable.
2. Work normally; each following turn in that workspace adds a checkpoint row.
3. Notice a mistake.
4. Find the turn **before** the mistake → **回到这里** (rewind): a new branch is
   created, the files are restored, and the panel offers **打开新分支** to switch
   to it.
5. Continue in the new branch. The old branch is still listed in the tree for
   comparison.
6. Need to save a known-good point in the middle of a turn? **手动检查点**
   (`timeback_checkpoint`). In the default `capture: workspace` mode this also
   requires the workspace switch to be on; with the plugin configured as
   `capture: off` it stays available as an explicit action.

## Configuration

Set fields in the bundle row's `config` (profile `cordis.patch.yml` override):

| Field | Default | Meaning |
|---|---|---|
| `dataDir` | `<DSH_HOME>/timeback` | Snapshot repositories and the checkpoint registry |
| `capture` | `workspace` | `workspace`: only workspaces enabled from the panel record; `all`: every workspace records automatically; `off`: no automatic recording (manual checkpoints still work) |
| `exclude` | dependency/cache directories | Extra gitignore-style patterns kept out of snapshots |
| `timeoutMs` | `30000` | Deadline for one git command |
| `maxCheckpoints` | `400` | Retained checkpoints per Session (oldest are forgotten) |
| `restoreDeletesExtra` | `true` | Delete files created after the target checkpoint on restore |
| `maxFiles` | `20000` | Refuse snapshots of a workspace with more files (first-snapshot guard) |
| `probeTimeoutMs` | `8000` | Deadline for that size probe |
| `routePath` | `/timeback` | HTTP mount path for the panel API |

The data directory resolves to `<DSH_HOME>/timeback` when `DSH_HOME` is set,
otherwise to the directory beside the profile's `profiles/` folder (so
recreating a profile from a template does not orphan snapshots). Registry files
are `0600` inside a `0700` directory.

### Huge workspaces

Before the first snapshot of an **enabled** workspace, timeback runs
`git add --dry-run` to count what would be stored. More than `maxFiles` files
blocks snapshots for that workspace for the life of the Host process, with the
reason shown in the panel. This is what stops a session whose working directory
is your home directory from snapshotting gigabytes by accident. Raise
`maxFiles`, add `exclude` patterns, use the per-workspace folder/file selection,
or change the Session's working directory, then reload the plugin (config
changes remount it).

A probe that **fails transiently** (for example a stale `probe.index.lock` left
by a timed-out git on Windows) is retried once, all `probe.index.lock`,
`index.lock` and `index.filtered.lock` files are cleared before the next
attempt, and the failure is reported as `snapshot/probe-failed` instead of
being misclassified as an oversized workspace. If snapshots still fail with a
lock error after reloading, remove leftover `*.lock` files under
`<DSH_HOME>/timeback/repos/*/` and try again.

## Model tools

| Tool | Purpose |
|---|---|
| `timeback_tree` | List the current Session's branch tree and checkpoints, plus whether the workspace is enabled for recording (ids, turns, changed-file counts, snapshot availability) |
| `timeback_checkpoint` | Create a manual checkpoint (conversation position + workspace snapshot). In `capture: workspace` mode this requires the workspace to be enabled; with `capture: off` it stays available as an explicit action |
| `timeback_rewind` | Rewind: `branch-and-files` (default), `branch-only`, or `files-only` |
| `timeback_workspace` | `list` / `enable` / `disable` the recording switch for one workspace (or the current one). It is a user-only privacy decision: the agent may only change it after an explicit request |
| `timeback_note` | Read/write this workspace's Markdown notes board (`list`, `create`, `update`, `delete`); `create` accepts `kind: "doc"` for a full Markdown document page; rewinds restore the board with the conversation |

## Limitations

- The recording flag is stored against the **workspace directory path**, not a
  DSH Workspace id: deleting a Workspace keeps its directory flag, renaming or
  moving a directory requires enabling the new path, and a Session whose working
  directory leaves the enabled tree stops recording.
- Automatic recording is **off until enabled per workspace**. The model cannot
  enable a workspace (it is a user-only privacy decision); it can only report
  that recording is off.
- Snapshots are per **turn**, not per tool call. A rewind inside a turn restores
  the turn's boundary state.
- Sessions that were never captured (created before installation, in a workspace
  that was never enabled, or with `capture: off`) have conversation positions but
  no file snapshots; they can still be branched if a checkpoint exists.
- Branches made by *other* tools (the built-in chat branch action, other
  plugins) are ordinary Sessions without a timeback parent edge, so the tree lists
  them as separate roots until a timeback rewind creates the relation.
- Restoring deletes files created after the checkpoint by default. Files matching
  the exclude patterns are never snapshotted, so they are not restored either.
- **Delete-after** (prune) additionally moves ignored/untracked files created
  after the cut out of the work tree into `dataDir/restore-trash`, because git
  snapshots never contain them; this prevents a fresh branch from reading and
  reusing generated logs/data from discarded turns. The moved files remain
  recoverable and the move is bounded by a file-count/size cap. When surviving
  branches share the workspace, this move is skipped (ignored files have no
  per-Session attribution) so their generated files are not disturbed.
- Rewinding one branch never overwrites files that another recorded branch
  changed after the current branch’s latest snapshot. A safety snapshot still
  undoes the rewind on the same path-scoped basis.
- Snapshot data grows with the number of turns and changed files; git
  content-addressing deduplicates unchanged content. Old checkpoints are dropped
  from the registry at `maxCheckpoints`, but git objects are not garbage-collected
  by this version.
- Only top-level Sessions are recorded; subagent Sessions are skipped.
- A rewind while a turn is running is refused. A rewind does not stop shells or
  jobs the old branch started.
- Restore writes files directly through the Host (not through the agent's
  sandbox/approval path); treat the panel as a trusted owner action.
- Restore never deletes untracked or ignored content to make room: a non-empty
  directory blocking a restored file is reported as a failed path instead.
  Nested repositories appear as gitlinks and are left untouched.
- `.gitattributes` text/eol conversions can make a restored file differ from the
  bytes captured when the attribute forces conversion; binary files are exact.
- Snapshot directories are `0700`, but a snapshot can still contain secrets that
  were inside the workspace; exclude such paths if the profile is shared.
- Two Host processes sharing one `dataDir` are not coordinated; run one Host per
  data directory.

## Verification status

- Host + client tests (93 cases, `npm test`) cover snapshot/restore semantics
  (add/edit/delete/symlink/mode, delete-extra policy, nested repositories,
  file↔directory collisions, refusal to delete untracked content blocking a
  restore, excludes, missing trees), registry persistence/trimming, and a
  Host-plugin integration run that mounts `apply()` on a fake context and drives
  real turn events, HTTP routes, model tools, file restores and branch
  registration, and the opt-in workspace flow (nothing recorded before the switch
  is ticked, checkpoints start after enabling, disabling stops new checkpoints
  while keeping old ones), the Markdown notes board (versioned store, card notes,
  checkpoint board-version capture, and a rewind restoring the board to the
  checkpoint state). A separate client-contract test loads `client.js`
  through the Web module-loader protocol and checks the tab type, panel/header/
  composer/New-Session/workspace-menu registrations and zh/en dictionaries
  without a browser, and render the card canvas (two lanes, fork curve, current
  path highlight, lane labels) plus the selected-card detail actions from real
  payload shapes, the double-click jump, the quick branch request body, and
  drag-position persistence, and the delete-after flow (branch reuse + archive +
  hidden-from-map), the global board page (listing, Markdown render, create
  request), the card-note editor and Markdown helpers.
- Installed into the Web profile and exercised through the Host routes
  (`/timeback/api/health`, `/timeback/api/tree`, `/timeback/api/action`) against a
  real Session; the branch child Session is created through the Session
  controller and appears in the Session list.
- Installed live: the Host plugin's `timeback_tree`/`timeback_checkpoint` tools
  are visible to the agent, the tree/health/action routes are reachable, git runs
  through the Host subprocess capability, and the huge-workspace guard refused a
  real `/home/kali` snapshot after the configured probe deadline instead of
  writing anything.
- **Not verified live:** visual rendering of the panel/header button (no browser
  control in this environment), and a real `sessionController.fork` rewind while
  this Agent runs (a live turn is refused by design; the fork call is verified
  against the installed controller source and exercised with a test double).
  Slot registration, module syntax and locale/icon files were checked instead.
- An independent UI/UX review of the browser half was run and its findings were
  applied (confirm text names the checkpoint and the deletion effect, busy and
  sticky feedback states, “branch only” reachable on snapshot rows, disabled
  reasons, stale-data guard on session switch, persisted capture-failure reason,
  truncation indicators, localized checkpoint labels). Rendering itself remains
  unverified here.
  See docs/LICENSES-AND-PUBLISHING.md for the license/publishing research record.

## License

MIT. See [LICENSE](LICENSE) and [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md)
(related community plugins and the DSH engineering reference — all permissive,
no code copied).
