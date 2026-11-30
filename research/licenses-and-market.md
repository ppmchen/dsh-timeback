# Licenses of the “conversation tree + checkpoint rewind” plugins, and how to publish **timeback** to the DSH plugin market

Research date: **2026-11-29** (America/New_York). Read-only research: no packages installed, no DSH profile touched, nothing written outside this file.
Runtime reference: `@deepseek-ai/dsh` **0.2.2-rc.5** (local install, npm `latest`/`next`). Full source list in §G.

**Bottom line (for the impatient):**

1. **Every existing plugin in this space that I could inspect is permissive: MIT, BSD-3-Clause or Apache-2.0. I found no GPL/AGPL/LGPL plugin among ~40 checkpoint/rewind/branch/tree plugins.** Borrowing *ideas/UX* creates no license obligation; copying **code** requires keeping notices (MIT/BSD-3) or the license + change notices (Apache-2.0), but none forces timeback to be open-source.
2. **Publishing is feasible and free, but there is no official central “store submission”.** DSH itself ships no index source; the GUI “Discover” tab is a reader for format-1 JSON indexes that users add themselves. “Publishing to the market” = publish an npm bundle (or Git repo), add the GitHub topic `dsh-plugin`, and get listed in community format-1 indexes (awesome-dsh-plugin, dshbase, dshhub, dshplugin.online) and/or host your own index.
3. **Two real blockers to fix before publishing:** (a) the namespace — bare `timeback` is taken on npm and **TimeBack is an existing app brand**; pick a distinct package name such as `dsh-timeback` (available on npm as of this date); (b) **declare `engines.dsh` that includes `0.2.2-rc.5`** (current official runtime) — a declared range that excludes it makes installation refuse; an absent `engines.dsh` falls back to `@deepseek-ai/dsh*` peer ranges.
4. The field is **crowded**: `dsh-checkpoint-rewind` (Apache-2.0, active, npm) already does workspace+config+session rewinds, and `dsh-plugin-time-machine` (MIT) already combines session/workspace checkpoints with DAG forks — timeback needs a clear differentiator.

---

## A. License table

### A.1 The named reference projects

| Project (repo / package) | SPDX | Copyleft? | Evidence (license line) |
|---|---|---|---|
| **dsh-conversation-tree** — `Unintendedz/dsh-conversation-tree` (the one dshbase links; **GitHub-only**, not on npm) | **MIT** | No (permissive) | `LICENSE` starts `MIT License` / `Copyright (c) 2026 Unintended` — https://github.com/Unintendedz/dsh-conversation-tree/blob/main/LICENSE ; `package.json` `"license": "MIT"` — https://raw.githubusercontent.com/Unintendedz/dsh-conversation-tree/HEAD/package.json ; dshbase page shows “已验证 / 实测可装” and “GitHub 源码（未发 npm）” — https://dshbase.com/zh/plugins/dsh-conversation-tree/ |
| **dsh-conversation-tree** — `orchivo/dsh-conversation-tree` (**different product, same name**; the one in the indexes) | **MIT** | No | `LICENSE` starts `MIT License` / `Copyright (c) 2026 orchivo` — https://github.com/orchivo/dsh-conversation-tree/blob/main/LICENSE ; npm `dsh-conversation-tree@0.3.0` `license: MIT`, `engines.dsh: ">=0.2.1-rc.3"` — https://registry.npmjs.org/dsh-conversation-tree |
| **dsh-treecom** — `Serenity-2026/dsh-treecom` | **MIT** | No | `LICENSE` starts `MIT License` / `Copyright (c) 2026 Minchuan Deng` — https://github.com/Serenity-2026/dsh-treecom/blob/main/LICENSE ; `package.json` `"license": "MIT"`; npm `dsh-treecom@1.0.3` `license: MIT` — https://registry.npmjs.org/dsh-treecom |
| **dsh-session-tree** — `dsh-plugins/dsh-session-tree`, npm `@dsh-plugin/dsh-session-tree` | **MIT** | No | `LICENSE` starts `MIT License` / `Copyright (c) 2026 DSH Session Tree contributors` — https://github.com/dsh-plugins/dsh-session-tree/blob/main/LICENSE ; `"license": "MIT"` and `engines.dsh` explicitly lists `0.2.2-rc.1 … 0.2.2-rc.5` — https://raw.githubusercontent.com/dsh-plugins/dsh-session-tree/HEAD/package.json ; npm `latest` 0.0.1, `next` 0.1.0-dev.45574194865 — https://registry.npmjs.org/@dsh-plugin%2fdsh-session-tree |
| **dsh-session-tree** — `lulaalu/dsh-session-tree`, npm `@lulaalu/dsh-session-tree` | **MIT** | No | `LICENSE` starts `MIT License` / `Copyright (c) 2026 lulaalu` — https://github.com/lulaalu/dsh-session-tree/blob/main/LICENSE ; npm 0.1.3 `license: MIT`, `engines.dsh: ">=0.2.0 <0.3.0"` — https://registry.npmjs.org/@lulaalu%2fdsh-session-tree |
| **dsh-session-tree** — `ZhengQingJing/dsh-session-tree` (unscoped npm name owner; read-only lineage viewer, not a branching plugin) | **MIT** | No | GitHub API `license.spdx_id = MIT`; npm `dsh-session-tree@0.1.0-beta.1` `license: MIT` — https://registry.npmjs.org/dsh-session-tree |
| **dsh-branch-tree** — `ANHANP/dsh-branch-tree` (the one dshplugin.online links; distributed as a GitHub release tarball) | **MIT** | No | `LICENSE` starts `MIT License` / `Copyright (c) 2026 ANHANP (靳博睿 / Barry Jin)` — https://github.com/ANHANP/dsh-branch-tree/blob/main/LICENSE ; dshplugin.online lists the plugin as “MIT” — https://dshplugin.online/plugins/anhanp--dsh-branch-tree |
| **dsh-branch-tree** — `YB313/dsh-branch-tree` (**different product, same name**; owner of the npm name) | **MIT** | No | `LICENSE` starts `MIT License` / `Copyright (c) 2026 Yige Bao (YB313)` — https://github.com/YB313/dsh-branch-tree/blob/main/LICENSE ; npm `dsh-branch-tree@1.3.1` `license: MIT` — https://registry.npmjs.org/dsh-branch-tree |
| **dsh-checkpoint-rewind** — `PerryLink/dsh-checkpoint-rewind`, npm `dsh-checkpoint-rewind` | **Apache-2.0** | **No** — permissive, *not* copyleft (has an explicit patent grant) | `LICENSE` starts `Apache License / Version 2.0, January 2004` — https://github.com/PerryLink/dsh-checkpoint-rewind/blob/main/LICENSE ; README ends `[Apache License 2.0](LICENSE) © 2026 dsh-checkpoint-rewind contributors` — https://github.com/PerryLink/dsh-checkpoint-rewind/blob/main/README.md ; npm 0.6.38 `license: Apache-2.0` — https://registry.npmjs.org/dsh-checkpoint-rewind ; **no `NOTICE` file** (raw `NOTICE` → 404) |
| **dsh-plugin-message-edit** — `SpookySandwich/dsh-plugin-message-edit` | **MIT** | No | `LICENSE` starts `MIT License` / `Copyright (c) 2026 SpookySandwich` and then **explicitly attributes upstream**: “Portions of the host-side branching logic are derived from dsh-message-edit, Copyright (c) Moeblack, also released under the MIT License.” — https://github.com/SpookySandwich/dsh-plugin-message-edit/blob/master/LICENSE ; `"license": "MIT"` in `package.json`; npm 1.6.5 `license: MIT` — https://registry.npmjs.org/dsh-plugin-message-edit ; dshhub page shows “License MIT” — https://dshhub.dev/plugins/dsh-plugin-message-edit |
| (ancestor) **dsh-message-edit** — `Moeblack/dsh-message-edit` | **MIT (declared only)** | No | `package.json` `"license": "MIT"` — https://raw.githubusercontent.com/Moeblack/dsh-message-edit/HEAD/package.json ; npm 0.2.3 `license: MIT` — https://registry.npmjs.org/dsh-message-edit ; **no LICENSE file in the repo** (GitHub license API → none; root listing has no LICENSE) — https://api.github.com/repos/Moeblack/dsh-message-edit/contents/ |
| (fork) **@sh1robana/dsh-plugin-message-edit** | **MIT** | No | `LICENSE` starts `MIT License` / `Copyright (c) Moeblack` + `Copyright (c) 2026 DeepSeek…` + `Copyright (c) 2026 shirobana and contributors` — https://github.com/sh1robana/dsh-plugin-message-edit/blob/main/LICENSE |

### A.2 Other checkpoint / rewind / branching plugins found (feature-overlap set)

All rows verified from each repo’s `package.json` (`license` field) plus a LICENSE file where one exists; npm metadata where published. None is copyleft.

| Plugin (repo) | SPDX | Notes / evidence |
|---|---|---|
| `dsh-session-rewind` (2310770803) | MIT | LICENSE “Copyright (c) 2026 2310770803”; bundle |
| `@anionex/dsh-turn-rewind` (Anionex) | **BSD-3-Clause** | LICENSE “BSD 3-Clause License / Copyright (c) 2026, dsh-external”; package.json `BSD-3-Clause` |
| `dsh-plugin-time-machine` (GeoSyntax) | MIT | LICENSE “Copyright (c) 2026 dsh-plugin-time-machine contributors”; **closest combined feature** (session+workspace checkpoints, DAG forks); GitHub-only, README says DSH `>=0.1.5-rc.2 <0.2.0` |
| `dsh-time-travel` (helibeiqi) | MIT | dshbase “License MIT”; tool-side-effect snapshot + `rewindTo(turnId)`; targets DSH 0.1.0-rc.6 |
| `dsh-checkpoint-dock` (c10ck-p) | MIT | LICENSE “Copyright (c) 2026 dsh-checkpoint-dock contributors”; `engines.dsh: ">=0.2.2-rc.1 <0.2.3-0"` |
| `dsh-checkpoint-diff` (tmpdot) | **Apache-2.0** | LICENSE = Apache License 2.0 text; package.json `Apache-2.0` |
| `dsh-checkpoints` (tower666) | MIT | LICENSE “Copyright (c) 2026 fff”; `engines.dsh: "^0.2.1-rc.3"` |
| `dsh-plugin-checkpoint` (SSHOOTING) | MIT | `engines.dsh: ">=0.2.0-rc.2 <0.3.0"` |
| `dsh-snapshot-manager` (985451842) | MIT | LICENSE “Copyright (c) 2026 985451842” |
| `dsh-undo-savepoint` (lire1131) | MIT | LICENSE “Copyright (c) 2026 lire1131” |
| `dsh-file-history` (EmptyVessel-000) | MIT | “Copyright (c) the dsh-file-history authors”; file-history/rollback |
| `dsh-rollback` (Taler97), `@domitor-syh/dsh-rollback`, `@nianchu/dsh-rollback` (ZhaoZeW), `dsh-rollback-withdraw` (dyhyfjn), `dsh-rollback-visual` (QinLuza) | MIT | five same-purpose plugins, all MIT |
| `dsh-conversation-rewind` (DTSFO), `dsh-redo` (Imzl-zl), `dsh-rewind-plugin` (SiriLee), `dsh-rewind` (SiriLee), `dsh-composer-rewind` (QIUZAIYOU), `dsh-nonead-prompt-rewind` (NoneadChina), `dsh-message-ops` (240xu), `dsh-edit-message` (2648782102), `dsh-history-message-editor` (DreamYuande) | MIT **except** `dsh-composer-rewind` and `dsh-history-message-editor` | `dsh-composer-rewind`: package.json has **no `license` and no LICENSE file → unlicensed, do not copy**. `DreamYuande/dsh-history-message-editor`: **no license declared** (GitHub API license none, raw LICENSE 404) → do not copy |
| `dsh-chat-tree` (JRJRJPRO), `dsh-fork-map` (Hercules-debug), `dsh-cairn` (Saretheya), `@goodandready/dsh-time-machine`, `dsh-time-machine` (zjukop) | MIT | e.g. cairn LICENSE “Copyright (c) 2026 Leafstory (original work: context-checkpoint)” — an in-tree attribution example |
| `dsh-message-rewind` (xcCube007), `dsh-undo` (23swccp) | **UNVERIFIED** | listed in the catalog, but raw `HEAD/package.json` now returns **404** for both repos (renamed/removed?); GitHub API rate limit hit before the repo lookup could confirm |

**Copyleft audit result:** across every plugin inspected for this report (the six named + ~30 adjacent), **zero GPL/AGPL/LGPL/MPL/EPL/SSPL** licenses. The only non-MIT licenses are **Apache-2.0** (`dsh-checkpoint-rewind`, `dsh-checkpoint-diff`) and **BSD-3-Clause** (`@anionex/dsh-turn-rewind`) — all permissive, all compatible with a closed or differently-licensed timeback. (License taxonomy: MIT https://spdx.org/licenses/MIT.html ; Apache-2.0 https://spdx.org/licenses/Apache-2.0.html ; MIT conditions https://choosealicense.com/licenses/mit/ .)

---

## B. What timeback would “borrow”, and what that obliges

### B.1 Ideas are not licensed; expression is

Copyright protects the *expression* (code, comments, README text, UI art, tests, icons), not the *idea, function, workflow or UX pattern* (17 U.S.C. §102(b), https://www.copyright.gov/title17/92chap1.html ). Therefore:

- Re-implementing the **concepts** below — immutable child sessions per edit, `‹ n/m ›` version switchers, a tree/timeline tab, checkpoint-before-tool-write, restore-then-fork — creates **no license obligation**, even from an unlicensed plugin.
- Copying/adapting **source code, tests, locale strings, README prose, screenshots/icons, or a dataset** does create obligations under that project's license.
- Acknowledging inspirations in `ACKNOWLEDGEMENTS.md` is **not legally required for ideas**, but it is the ecosystem norm, reduces plagiarism accusations, and is the cheapest insurance. Several plugins already do it (e.g. `dsh-plugin-message-edit` attributes Moeblack; `dsh-branch-tree` README credits `dsh-synapse` for interaction inspiration; `dsh-cairn` records “original work: context-checkpoint” in its LICENSE).

### B.2 Project-by-project assessment

| Project | What timeback would plausibly borrow | Obligation if ideas only | Obligation if code adapted |
|---|---|---|---|
| dsh-conversation-tree (Unintendedz / orchivo) | Edit-prompt / edit-reply → immutable child session; inline version switcher; Turn Canvas tree; sidebar folding | None | MIT: keep `Copyright (c) 2026 Unintended` (or `orchivo`) notice + MIT permission text in the distribution; no copyleft |
| dsh-treecom | Pan/zoom canvas tree, node detail panel, grouping sessions under one tree | None | MIT: keep “Copyright (c) 2026 Minchuan Deng” + MIT text |
| dsh-session-tree (`@dsh-plugin/*` / `@lulaalu/*`) | Message-branch model, soft/hard withdraw, `‹ 2/2 ›` sibling switching, host/client split, loader-gated host rewriting | None | MIT: keep “Copyright (c) 2026 DSH Session Tree contributors” / “lulaalu” + MIT text |
| dsh-branch-tree (ANHANP / YB313) | Left-sidebar tree rows, fork-memory modes (full/summary/opening), empty-fork guard | None | MIT: keep “Copyright (c) 2026 ANHANP (靳博睿 / Barry Jin)” / “Yige Bao (YB313)” + MIT text |
| dsh-checkpoint-rewind | Three-state (workspace/config/session) checkpoints; git-first snapshot before mutating tools; guarded restore → files → config → **fork session**; `/rewind` command; timeline settings UI | None | **Apache-2.0 §4**: give recipients a copy of the License; retain all copyright/attribution notices; add prominent notices to modified files stating changes; include a NOTICE file only if the upstream has one (**it has none**); patent grant included. Not copyleft — timeback may stay MIT/closed |
| dsh-plugin-message-edit | Event-marker-based version tree; “edit = new seeded session before the target turn”; inline editor presets; marker with `ignorable` envelope flag | None | MIT as above **plus** the upstream attribution already present in its LICENSE (“Portions … derived from dsh-message-edit, Copyright (c) Moeblack”) — if timeback derives from it, carry that chain too |
| dsh-plugin-time-machine (GeoSyntax) | Coordinated session+workspace checkpoint model, safe-preview restore, DAG forks, failure reflection — the closest functional match | None | MIT: keep “Copyright (c) 2026 dsh-plugin-time-machine contributors” + MIT text |
| dsh-time-travel (helibeiqi) | Tool side-effect compensation (`tools/pre-execute` snapshot → restore/compensate), audit log | None | MIT: same |
| dsh-message-edit (Moeblack) | Original event-sourced message edit/regenerate model | None | MIT per its `package.json`/npm, **but its repo has no LICENSE file**; safest is to reproduce the npm-declared MIT notice and say it was adapted from the npm package version |
| dsh-composer-rewind, dsh-history-message-editor | UX only | None | **Unlicensed — do not copy code** (default “all rights reserved”) |

### B.3 License-family obligations (what “copying” concretely requires)

- **MIT** (the MIT text itself, e.g. https://github.com/Unintendedz/dsh-conversation-tree/blob/main/LICENSE ): *“The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.”* → ship the upstream `LICENSE` (or reproduce its notice) in the npm package (`files` must include it) and in `ACKNOWLEDGEMENTS.md`; keep the copyright line; no warranty.
- **BSD-3-Clause** (`@anionex/dsh-turn-rewind`): same as MIT **plus** the no-endorsement clause — do not use the upstream author's name to promote timeback.
- **Apache-2.0** (`dsh-checkpoint-rewind`, `dsh-checkpoint-diff`): per §4 of https://www.apache.org/licenses/LICENSE-2.0 — include a copy of the License; retain copyright/patent/trademark/attribution notices; mark modified files as changed; if upstream has a `NOTICE`, reproduce it (`dsh-checkpoint-rewind` has none — verified 404 on `NOTICE`); the patent grant is a benefit, not a restriction. Apache-2.0 is **not copyleft**.
- **No license**: no permission to reproduce; treat as read-only inspiration.

### B.4 Recommended safe practice for timeback

1. **Write an original implementation.** No code, test fixture, locale string, README prose, screenshot or icon copied from the reference plugins.
2. **Root `LICENSE`** for timeback: **MIT** (ecosystem default; maximises adoption and index acceptance) — or **Apache-2.0** if you want the explicit patent grant. Put the SPDX id in `package.json` (`"license": "MIT"`) and a short license header in source files.
3. **`ACKNOWLEDGEMENTS.md`**: a table of every project whose ideas/UX informed timeback, with repo URL, SPDX id and one of the two labels — `Ideas only; no code copied` or `Portions adapted from X, Copyright …, used under <license>` (plus license text link). This is exactly the pattern already used in `dsh-plugin-message-edit` (https://github.com/SpookySandwich/dsh-plugin-message-edit/blob/master/LICENSE ) and in `dsh-branch-tree`'s README acknowledgements (https://github.com/ANHANP/dsh-branch-tree ).
4. **If any code is copied**, keep the upstream notice block at the top of the adapted file, add your own copyright line, and add `CHANGES` notes (required for Apache-2.0; good practice for MIT).
5. Do not copy the competitors' **product names, icons or taglines** (see §D).

---

## C. Publishing to the DSH plugin market — feasibility and exact requirements

### C.1 What “the DSH plugin market” actually is

There is **no official central store and no official submission gate**. The official docs are explicit: “**DSH ships no index source.** Select Discover, choose *Add index source*, and enter the URL of an index file.” (https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md , lines 21–23; local copy: `/root/.npm/_npx/1e7f6d9597241db0/node_modules/@deepseek-ai/dsh/docs/user/guide/plugin-market.md`). The GUI “Discover” tab appears only after enabling the experimental **Custom plugin indexes** bundle (same doc, lines 19–21). An index is a single format-1 JSON file on any static host; DSH’s reader/validator is `@deepseek-ai/dsh-plugin-market` + `@deepseek-ai/dsh-plugin-market-index` (local packages, both MIT). The official “publish” path for a *plugin* is npm (`docs/user/develop/basic/publish.md`, lines 183–186), and the official discoverability path is the GitHub topic: “Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your plugin repository for discoverability.” (https://github.com/deepseek-ai/deepseek-harness/blob/master/README.md , line 46).

The de-facto “markets” are community indexes that reuse the same format-1 document:
- awesome-dsh-plugin — `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json` (also `https://awesome-dsh-plugin.com/index.json`), published as npm package `dsh-plugin-catalog` **CC0-1.0**, repo `awesome-dsh-plugin/awesome-dsh-plugin` (25883★), and mirrored at `https://dshmarket.com/index.json`. **The repo behind the CDN index is `awesome-dsh-plugin/awesome-dsh-plugin`, not `dsh-plugins/dsh-plugin-catalog`** (the latter does not exist — GitHub API 404). Observed counts on 2026-11-29: **7,247 plugins** in the jsDelivr document, 7,246 on awesome, 7,153 on dshmarket (snapshot skew).
- dshbase — directory site + `dshbase-catalog` plugin (MIT), data source `ylwl1997/dshbase/src/data/plugins.json`, its own submission issue form.
- dshhub.dev — independent catalog (“MIT-licensed catalog. Plugin copyright stays with authors.”), submit form + `dsh-plugin` topic scan.
- dshplugin.online — topic-scan directory (23,548 plugins indexed on the day observed), shows each plugin's license (e.g. MIT for `anhanp/dsh-branch-tree`).

### C.2 The format-1 index schema (verified, not guessed)

The format note referenced by the packages (`.agents/notes/.../2026-10-02-plugin-market-index-format.md`) is **not shipped** in the npx installation (verified: no `.agents` directory under `/root/.npm/_npx/1e7f6d9597241db0/`). The schema below is verified from three first-party artifacts: the official human reference (https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md , lines 104–139), the validator's TypeScript types (`/root/.npm/_npx/1e7f6d9597241db0/node_modules/@deepseek-ai/dsh-plugin-market-index/src/types.ts`), and a real 5.9 MB index (`https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`).

**Root object**

| Field | Req. | Meaning |
|---|---|---|
| `format` | **yes** | literal `1` |
| `title` | **yes** | `LocalizedText` (string, or object keyed by lowercase language ids that **must contain `en`**) |
| `description` | no | `LocalizedText` |
| `metadata.categories` | no | map id → `{ "title": LocalizedText }` |
| `metadata.labels` | no | map id → `{ "title": LocalizedText }` |
| `metadata.sortKeys` | no | map id → `{ "title", "order": "asc"\|"desc" }`; recommended keys `github_stars`, `npm_weekly_downloads` |
| `plugins` | **yes** | array in publisher's default order (array type is enforced; an empty array passes validation) |

**Plugin object**

| Field | Req. | Meaning |
|---|---|---|
| `name` | **yes** | npm package name, unique within the index |
| `title`, `description` | no | `LocalizedText` |
| `icon` | no | inline `data:` URL (base64 SVG/PNG/JPEG/WebP, **≤ 32 KiB** decoded) **or** a URL reference that resolves to `https:` or to the index's own origin (a relative `icons/foo.svg` resolves against the index URL) |
| `author` | no | display text |
| `homepage` | no | absolute `http(s)` URL of a page about the plugin |
| `repository` | no | `{ "url": https-url, "directory"?: posix-relative-path }`, display only |
| `metadata.category` | no | one declared category id |
| `metadata.labels` | no | declared label ids |
| `metadata.keywords` | no | free strings (conventionally package keywords) |
| `metadata.sortKeys` | no | map declared key → finite number or `null` |
| `versions` | **yes** | ≥1, sorted descending by SemVer after validation |

**Version object**

| Field | Req. | Meaning |
|---|---|---|
| `version` | **yes** | exact SemVer (`SEMVER` regex), unique within plugin |
| `publishTimestamp` | **yes** | integer Unix **seconds** in `[0, 10^11)` |
| `source` | **yes** | `{ "type": "npm", "registry"?: url }` **or** `{ "type": "git", "url": https-url, "commit": <40-hex sha>, "path"?: dir }` |
| `engines.dsh` | no | SemVer range; **absent means “any DSH version”** for the index's compatibility badge |

Install target: npm → `name@version` (asking `registry` first when present); git → `git+<url>.git#<commit>` (+ `&path:/<dir>`). Sources: `dsh-plugin-market-index/src/index.ts` (`marketInstallTarget`), docs lines 132–139.

**Hosting rules (enforced by the reader):** UTF-8 JSON, ≤128 MiB default (`maxBytes`), HTTP 2xx, **no redirects**, served over `https:` for remote networks (docs lines 39–41; `dsh-plugin-market/README.md` line 128). Unknown object fields are ignored; known fields are validated strictly, and a violation rejects the whole document with the JSON path.

**There is no `license` field anywhere in format 1** — verified in `types.ts` (no license member in `MarketIndex`/`MarketPlugin`) and in the real index (the string `"license"` does not appear; top-level keys are only `format`, `title`, `description`, `metadata`, `plugins`). The validator also does not check that `name`/`version`/`publishTimestamp`/`engines.dsh`/display fields match the package they describe (`dsh-plugin-market-index/README.md`, lines 63–66).

### C.3 How a developer actually submits / gets listed

| Channel | What you do | Exact URL | Gate / rules |
|---|---|---|---|
| **npm** (primary distribution) | Build `lib/`, publish the bundle publicly (`npm publish --access public`; scoped packages need `--access public`). Users then `dsh plugin --profile web add <pkg>` | https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md (npm/GitHub/tarball trade-offs, lines 161–191) | Package must declare `dsh.bundle` (`{ "patch": "./cordis.patch.yml" }`); a package without it “still installs, but only as a plain dependency … activates no layer” (same doc, line 64) |
| **GitHub topic** | Add the `dsh-plugin` topic to the repo | https://github.com/topics/dsh-plugin | Official discovery path (official README line 46); drives dshplugin.online auto-indexing (“Tag your repository dsh-plugin on GitHub and it shows up in this directory.” — https://dshplugin.online/ ) and dshhub's topic scan (https://dshhub.dev/submit ) |
| **awesome-dsh-plugin** (the format-1 index most users add) | Open **one PR adding one YAML file** `data/plugins/<owner>__<repo>.yml` with `url`, `name: owner/repo`, `category`, `description.en` (and optional `description.zh`, `icon`, `tarball`) | https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md | Repo: declares `dsh.bundle`; real working code (no placeholder/squat); **repo ≥ 1 day old**; topic `dsh-plugin`; accurate non-marketing description; monorepos point at the subdirectory. Maintainer reads the repo; CI checks filename/url/category/description/icon. Their index is generated from these YAML files → jsDelivr `dsh-plugin-catalog` |
| **dshbase** | Open a “Plugin submission” issue | https://github.com/ylwl1997/dshbase/issues/new?template=plugin-submission.yml | Template asks name, GitHub repo, optional npm name, one-line description, category, external-account needs, and a checklist including **“仓库已加 dsh-plugin topic”**. Site separately runs automated L1 install → L2 boot → L3 headless runtime → L4 Web CDP verification (“Verified” = CI `dsh plugin add` in a clean profile + boot, **not** a security audit) — https://github.com/ylwl1997/dshbase/blob/main/docs/dshbase-catalog.md |
| **dshhub.dev** | Submit page/issue (or get picked up by its `dsh-plugin` topic scan) | https://dshhub.dev/submit ; publish guide https://dshhub.dev/docs/publish | Public repo with `dsh-plugin` topic; README contains a `dsh plugin --profile … add` install command; **“License is stated. No license, no listing.”**; “A listing is still not a compatibility or security endorsement.” |
| **dshplugin.online** | Only tag the repo `dsh-plugin` (no form found) | https://github.com/topics/dsh-plugin | Auto-indexed directory; shows license from the repo (e.g. MIT badge on the branch-tree page) |
| **Self-hosted format-1 index** (optional, full control) | Generate/serve your own `index.json` + `icons/` on any static host; users add the URL in Discover | Official docs §“Publish an index” (lines 36–102) + reference generator `apps/plugin-market-generator` | Same format rules; an example in the wild: `https://cdn.jsdelivr.net/gh/orchivo/dsh-plugins-index@main/index.json` (referenced by orchivo's README) |

All of these channels are **free**; I found no paid placement, and no official paid tier.

### C.4 Does the index require an explicit license field?

**No.** Format 1 has no license field and the DSH validator never reads one (§C.2). However, **individual directories do**: dshhub states “No license, no listing”; dshbase stores a `license` field in its data (some populated, many empty — see caveat in §F); dshplugin.online displays it; awesome's review reads the repo (license not an explicit gate in the published rules, but an unlicensed repo is a practical red flag). So: **always ship a root `LICENSE` + `package.json` `license`**, even though the index JSON won't contain it.

### C.5 Compatibility: must `engines.dsh` cover 0.2.2-rc.5?

- Current official DSH: local install is **0.2.2-rc.5** (`/root/.npm/_npx/1e7f6d9597241db0/node_modules/@deepseek-ai/dsh/package.json`) and npm `dist-tags` `latest` = `next` = **0.2.2-rc.5**, `alpha` = 0.2.3-alpha.3 (https://registry.npmjs.org/@deepseek-ai%2fdsh , observed 2026-11-29).
- DSH's installation check: if `engines.dsh` is declared, **that range alone decides**; otherwise every `@deepseek-ai/dsh`/`@deepseek-ai/dsh-*` peer range must match; “**Prereleases participate in range matching**” (`/root/.npm/_npx/1e7f6d9597241db0/node_modules/@deepseek-ai/dsh-app-boot/README.md`, line 54). The implementation is `semver.satisfies(runtimeVersion, range, { includePrerelease: true })` (`dsh-app-boot/lib/index.js:1099–1100`), so a range like `">=0.2.2-rc.1 <0.3.0-0"` **does** admit `0.2.2-rc.5`.
- The index's compatibility badge is computed **only from the index entry's `engines.dsh`**, using the same evaluator (`dsh-plugin-market/src/index.ts:513–521`, `compatibilityOf`), and absent = any. But the **install** re-checks the package's own manifest (`dsh-plugin-manager/README.md` §“Version compatibility and exemptions”, lines 75–83), so a mismatch between index `engines.dsh` and `package.json` `engines.dsh` can show “compatible” then fail.
- The installed DSH requires **Node.js ≥ 24.9.0** (`@deepseek-ai/dsh/package.json` `engines.node`); declare the same in timeback.
- **Recommendation:** `"engines": { "dsh": ">=0.2.2-rc.1 <0.3.0-0", "node": ">=24.9.0" }` (mirror it in the index entry), and actually smoke-test on `0.2.2-rc.5` before publishing. Enumerating exact versions (as `@dsh-plugin/dsh-session-tree` does: `0.2.2-rc.1 || … || 0.2.2-rc.5 || >=0.2.3-alpha.2`) is the most conservative pattern used by a plugin that targets the current RC line.

### C.6 Review / moderation / trust rules stated by the platforms

- **awesome-dsh-plugin**: CI checks form (manifest, repo age, filename, category, description shape); a human then reads the repo and checks that the description is accurate, code is real, category fits, and it isn't a duplicate. “Being on this list is not a security review”; entries are removed when repos vanish, are archived, or go dormant; duplicate-feature plugins are judged “whichever is better”, not first-come (contributing.md). The catalog data is CC0-1.0 (https://registry.npmjs.org/dsh-plugin-catalog ).
- **dshbase**: automated verification only (“Verified” = `dsh plugin add` in a clean profile + boot; L3 headless Q&A; L4 Web CDP for GUI plugins). Page states explicitly: “This is not a security audit and not an endorsement of third-party code.”
- **dshhub**: topic + README install command + license check; “A listing is still not a compatibility or security endorsement.”
- **DSH reader**: “Indexes are third-party content … DSH checks the file format but not those claims.” (plugin-market docs, line 34); “Unsigned indexes — index content … is the index's claim; the installed manifest decides what is installed.” (`dsh-plugin-market/README.md`, line 126).

---

## D. Risk notes

### D.1 The namespace in this niche is already messy

| Name | Who holds it | Collision consequence |
|---|---|---|
| `dsh-conversation-tree` | **Two unrelated projects**: `Unintendedz/…` (GitHub-only, MIT, immutable branches + Turn Canvas) and `orchivo/…` (npm 0.3.0, MIT, workspace/topic tree). The index and npm carry **orchivo**; dshbase lists **Unintendedz** under the same name | The index requires `name` unique; an npm name can be owned by someone else, which locks a GitHub-only same-named project out of the main index |
| `dsh-branch-tree` | **Two projects**: `ANHANP/…` (MIT, GitHub-release tarball) and `YB313/…` (MIT, npm 1.3.1). dshplugin.online lists ANHANP; npm/index carry YB313 | same trap |
| `dsh-session-tree` | **Four+**: unscoped npm `dsh-session-tree` (ZhengQingJing), `@dsh-plugin/dsh-session-tree` (dsh-plugins, npm `next`), `@lulaalu/dsh-session-tree`, plus forks (`robiteame/dsh-session-tree-extension`, `orphiczhou`, `minhaoli`) | users cannot tell them apart |
| `dsh-message-edit` / `dsh-plugin-message-edit` | `Moeblack/dsh-message-edit`, `SpookySandwich/dsh-plugin-message-edit`, `@sh1robana/…`, `chisaalter/…` | deliberately similar names with explicit “we are a different plugin” notes |
| `dsh-rollback`, `dsh-time-machine`, `dsh-rewind*` | `dsh-rollback` (Taler97), `@domitor-syh/dsh-rollback`, `@nianchu/dsh-rollback`; `dsh-plugin-time-machine` (GeoSyntax) vs `dsh-time-machine` (zjukop) | same |

**Consequence for timeback:** the index `name` must be the **npm package name** and must be unique; npm names are first-come. Pick a name that is available on npm *and* not already used by a GitHub-only plugin in the same indexes.

### D.2 “timeback” itself

- **npm `timeback` is taken**: `timeback@0.2.3` (dist-tag `latest`), created 2025-12-17, maintainers `hbauer`, `eli-gooding`, **no license field**, no repository — unrelated to DSH (https://registry.npmjs.org/timeback ). `dsh-timeback`, `dsh-plugin-timeback`, `@timeback/dsh` all returned **404 = available** on 2026-11-29 (https://registry.npmjs.org/dsh-timeback etc.).
- **“TimeBack” is an existing app brand**: e.g. App Store “TimeBack: Screen Time Blocker” (© 2026 Hominexis, https://apps.apple.com/br/app/timeback-screen-time-blocker/id6759700323 ) and “TimeBack: Block Addictive Apps” (© 2025 TimeBack, https://apps.apple.com/us/app/timeback-block-addictive-apps/id6748564790 ), plus a developer platform at https://docs.timeback.com/ . That is a **trademark/confusion risk**, not a copyright issue; I did not run a formal trademark search (USPTO/EUIPO) — treat that as required due diligence.
- No `timeback*` entry exists in the catalog (name search over the 7,247-plugin index found none).

**Naming advice:** keep `timeback` as the internal/project name if you like, but ship under a **distinct, prefixed identifier**, e.g. `dsh-timeback` (available) or a scope you control, `@yourorg/dsh-timeback`; name the GitHub repo likewise; put “unofficial community plugin, not affiliated with DeepSeek or with TimeBack” in the README; do not reuse the TimeBack logo/wordmark styling; register the npm scope before announcing. A coined name (e.g. `dsh-timebranch`, `dsh-turnback`, `dsh-snapfork`) would further reduce trademark and squatter risk.

### D.3 Is using the same plugin-market index free?

Yes for the main index: the awesome-dsh-plugin catalog package is **CC0-1.0** (public-domain dedication, https://registry.npmjs.org/dsh-plugin-catalog ), the DSH reader/format itself is part of MIT-licensed DSH, and the listing process is free. Caveats: (a) community listings are editorial and can be removed (awesome contributing.md); (b) dshbase's own site/JSON reuse is less clear — `ylwl1997/dshbase` has **no license** on GitHub (repo license = None), so use its submission form rather than scraping its data; (c) dshhub and dshplugin.online are independent sites with their own terms; (d) **being listed is not a security/compatibility endorsement** on any of them.

### D.4 Competitive overlap (feature risk, not license risk)

- `dsh-checkpoint-rewind` (**Apache-2.0**, npm **0.6.38**, active, `>=0.2.1 <0.3.0`, verified on `0.2.3-alpha.1`) already implements workspace + config + session three-state checkpoints, a guarded restore transaction, and `/rewind`.
- `dsh-plugin-time-machine` (MIT, GitHub-only) explicitly promises “coordinated session/workspace checkpoints, safe rewind, DAG branching, and reflection” — i.e. **(a) + (b) in one plugin** — but its README declares DSH `>=0.1.5-rc.2 <0.2.0`; its manifest has no `engines.dsh` and no `@deepseek-ai/dsh*` peers, so DSH imposes **no** version gate while the code was only claimed to work on 0.1.5–0.2.0 — runtime breakage on 0.2.2-rc.5 is plausible and it is GitHub-only (no npm).
- `dsh-time-travel` (MIT) does tool-side-effect snapshot/compensation + `rewindTo(turnId)`, but targets DSH 0.1.0-rc.6.
- Branching/tree: 6+ active plugins (§A). **timeback's differentiator must be real** — the obvious gap is a polished *combined* Web UX (inline message tree + per-message file/workspace checkpoint, one-click “restore this branch”), plus verified support for **0.2.2-rc.5**. Check `dsh-plugin-time-machine`'s feature set and `dsh-checkpoint-rewind`'s UX before finalising scope.

---

## E. Recommended publishing plan for timeback

### E.1 Name & namespace
1. Decide the public name: **`dsh-timeback`** (npm-available) or `@yourscope/dsh-timeback`; avoid bare `timeback`.
2. Check availability of the GitHub repo/org name; claim the npm scope/package with a `0.0.1` placeholder (or first real publish).
3. Add the disclaimer: unofficial community plugin; not affiliated with DeepSeek; “TimeBack” brand belongs to its owners.

### E.2 License
- Root `LICENSE` = **MIT** (recommended) or Apache-2.0; `package.json` `"license"` matching the SPDX id; `"files"` includes `LICENSE`, `ACKNOWLEDGEMENTS.md`, `README.md`, `lib/`, `cordis.patch.yml`, locales/icons.
- Original implementation; `ACKNOWLEDGEMENTS.md` listing every reference project from §B (repo URL + license + ideas/code label).

### E.3 `package.json` (skeleton)
```jsonc
{
  "name": "dsh-timeback",
  "version": "0.1.0",
  "description": "Conversation tree with message-level backtracking and workspace checkpoints for DeepSeek Harness",
  "type": "module",
  "license": "MIT",
  "repository": { "type": "git", "url": "git+https://github.com/<you>/dsh-timeback.git" },
  "homepage": "https://github.com/<you>/dsh-timeback#readme",
  "keywords": ["dsh", "dsh-plugin", "deepseek-harness", "session-tree", "branch", "checkpoint", "rewind", "rollback"],
  "engines": { "dsh": ">=0.2.2-rc.1 <0.3.0-0", "node": ">=24.9.0" },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web" }
  },
  "files": ["lib", "cordis.patch.yml", "locale", "icon.svg", "README.md", "LICENSE", "ACKNOWLEDGEMENTS.md"],
  // list the ACTUAL host packages you import, at the host's exact version (the harness
  // convention is exact pins; peers are what lets DSH fall back when engines.dsh is absent):
  "peerDependencies": { "@deepseek-ai/dsh": "0.2.2-rc.5", "@deepseek-ai/dsh-session": "0.2.2-rc.5" }
}
```
(`engines.dsh` semantics: `dsh-app-boot/README.md` line 54 + `lib/index.js:1099`; bundle manifest: `docs/user/develop/basic/publish.md` lines 41–66; peer/dev dependency discipline: same doc line 105.)

### E.4 Build & verify
1. Build `lib/` at publish time (no `prepare` needed if you publish built artifacts; git install would need `prepare` + user `allowBuilds`, see publish.md lines 161–186).
2. Smoke test on the current runtime: `npx @deepseek-ai/dsh@0.2.2-rc.5 web` in a clean profile; `dsh plugin --profile web add dsh-timeback`; restart; exercise edit/regenerate → branch, checkpoint → restore, child-session inheritance.
3. `npm pack --dry-run` to confirm `LICENSE`/`README`/`lib` are included; `npm publish --access public`.

### E.5 Market listings
1. **GitHub**: push public repo, add topic **`dsh-plugin`**, write README with the exact install command, compatibility table, screenshots, security notes.
2. **awesome-dsh-plugin PR**: add `data/plugins/<owner>__dsh-timeback.yml`:
```yaml
url: https://github.com/<owner>/dsh-timeback
name: <owner>/dsh-timeback
category: session
description:
  en: 'Conversation tree with message-level backtracking plus workspace checkpoints: branch, regenerate, and restore files to any turn.'
  zh: '对话树 + 工作区检查点：按消息回溯、重新生成，并把文件恢复到任意轮次。'
```
Run `npm ci && node scripts/generate-readme.mjs` locally as the pre-check (contributing.md). After merge, the catalog index updates and appears at `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`.
3. **dshbase**: submit via https://github.com/ylwl1997/dshbase/issues/new?template=plugin-submission.yml (declare external accounts = none; add the `dsh-plugin`-topic checkbox); once its CI verifies L1–L4 you get the “Verified” badge.
4. **dshhub**: https://dshhub.dev/submit with license stated (MIT) and the `dsh plugin … add` command.
5. **dshplugin.online**: no action beyond the topic.
6. **Optional own index**: generate `site/index.json` with `@deepseek-ai/dsh-plugin-market-generator` (official docs lines 84–102), publish `index.json` + `icons/` on GitHub Pages/jsDelivr, and link it in the README (like orchivo's `https://cdn.jsdelivr.net/gh/orchivo/dsh-plugins-index@main/index.json`). This gives users a Discover source that always lists your newest version.
7. Keep every index entry's `engines.dsh` in sync with `package.json`; on each release bump `version` + `publishTimestamp`, add the `versions[]` entry (or let the awesome generator do it).

### E.6 Acknowledgement section (template)
```markdown
## Acknowledgements
Ideas and UX in this project were informed by the following community plugins.
No source code is copied unless explicitly marked.

| Project | License | Relationship |
|---|---|---|
| PerryLink/dsh-checkpoint-rewind | Apache-2.0 | ideas only (workspace/config/session checkpoint model) |
| Unintendedz/dsh-conversation-tree | MIT | ideas only (immutable branch edits, version switcher) |
| Serenity-2026/dsh-treecom | MIT | ideas only (canvas tree UX) |
| dsh-plugins/dsh-session-tree, lulaalu/dsh-session-tree | MIT | ideas only (message branch model) |
| SpookySandwich/dsh-plugin-message-edit | MIT | ideas only (inline edit/version tree) |
| GeoSyntax/dsh-plugin-time-machine | MIT | ideas only (session+workspace checkpoint coordination) |
```
(If you do adapt any code, replace the row with the exact notice + license text and mark the modified files.)

---

## F. Unverified / caveats

- **npmjs.com web pages return HTTP 403 to curl**; all npm facts above come from the registry API (`https://registry.npmjs.org/<pkg>`) or jsDelivr.
- The format Agent Note (`.agents/notes/implemented/feature/2026-10-02-plugin-market-index-format.md`) is **not shipped** with the npx package (no `.agents` dir); the schema is reconstructed from official docs + `types.ts` + a real index, which agree.
- **dshbase's `license` field is unreliable**: many rows are `""` even for MIT repos (e.g. `dsh-conversation-tree` row has `license: ""` while the repo LICENSE is MIT), while others (checkpoint-rewind → Apache-2.0) are filled. Do not use dshbase as license evidence; read the repo/npm.
- GitHub's license detector reports `NOASSERTION` for `SpookySandwich/dsh-plugin-message-edit` even though its LICENSE is MIT with an added attribution paragraph — human-readable license text is authoritative.
- `Moeblack/dsh-message-edit` declares MIT only in `package.json`/npm (no LICENSE file); `dsh-composer-rewind` and `DreamYuande/dsh-history-message-editor` declare **no license at all**.
- dshplugin.online's per-plugin license badges appear to be synced from the repo and can lag (its `anhanp/dsh-branch-tree` page says “synced last month”); dshhub's catalog (“MIT-licensed catalog”) is independent. Neither site exposes a format-1 `index.json` (both `/index.json` → 404), so they cannot be added as Discover sources.
- trademark search for “TimeBack” was **not** performed (only app-store/docs evidence of use recorded in §D.2); legal advice not produced here.
- `dshbase` repo has no license, so its data reuse terms are unknown; use the submission form instead.

---

## G. Source list (every URL/path cited above)

Official DSH
- https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/guide/plugin-market.md (local: `/root/.npm/_npx/1e7f6d9597241db0/node_modules/@deepseek-ai/dsh/docs/user/guide/plugin-market.md`)
- https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md (local `…/docs/user/develop/basic/publish.md`)
- https://github.com/deepseek-ai/deepseek-harness/blob/master/README.md (line 46: dsh-plugin topic)
- https://github.com/topics/dsh-plugin
- Local packages: `/root/.npm/_npx/1e7f6d9597241db0/node_modules/@deepseek-ai/dsh-plugin-market/{README.md,src/index.ts,src/types.ts}`, `…/dsh-plugin-market-index/{README.md,src/types.ts,src/index.ts}`, `…/dsh-app-boot/{README.md,lib/index.js}`, `…/dsh-plugin-manager/README.md`, `…/dsh-package-manifest/README.md`, `…/@deepseek-ai/dsh/package.json`
- https://registry.npmjs.org/@deepseek-ai%2fdsh

Indexes / catalogs
- https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json
- https://awesome-dsh-plugin.com/index.json
- https://dshmarket.com/index.json
- https://registry.npmjs.org/dsh-plugin-catalog
- https://github.com/awesome-dsh-plugin/awesome-dsh-plugin
- https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md
- https://github.com/ylwl1997/dshbase ; https://github.com/ylwl1997/dshbase/blob/main/docs/dshbase-catalog.md ; https://github.com/ylwl1997/dshbase/issues/new?template=plugin-submission.yml ; https://raw.githubusercontent.com/ylwl1997/dshbase/main/src/data/plugins.json
- https://dshhub.dev/submit ; https://dshhub.dev/docs/publish ; https://dshhub.dev/plugins/dsh-plugin-message-edit
- https://dshplugin.online/ ; https://dshplugin.online/plugins/anhanp--dsh-branch-tree
- https://dshbase.com/zh/plugins/dsh-conversation-tree/ ; https://dshbase.com/plugins/dsh-time-travel/
- https://cdn.jsdelivr.net/gh/orchivo/dsh-plugins-index@main/index.json (example self-hosted index)

Referenced plugins
- https://github.com/Unintendedz/dsh-conversation-tree ; https://github.com/orchivo/dsh-conversation-tree
- https://github.com/Serenity-2026/dsh-treecom
- https://github.com/dsh-plugins/dsh-session-tree ; https://github.com/lulaalu/dsh-session-tree ; https://github.com/ZhengQingJing/dsh-session-tree
- https://github.com/ANHANP/dsh-branch-tree ; https://github.com/YB313/dsh-branch-tree
- https://github.com/PerryLink/dsh-checkpoint-rewind
- https://github.com/SpookySandwich/dsh-plugin-message-edit ; https://github.com/Moeblack/dsh-message-edit ; https://github.com/sh1robana/dsh-plugin-message-edit
- https://github.com/GeoSyntax/dsh-plugin-time-machine ; https://github.com/helibeiqi/dsh-time-travel ; https://github.com/2310770803/dsh-session-rewind ; https://github.com/Anionex/dsh-turn-rewind ; https://github.com/985451842/dsh-snapshot-manager ; https://github.com/Taler97/dsh-rollback ; https://github.com/c10ck-p/dsh-checkpoint-dock ; https://github.com/tmpdot/dsh-checkpoint-diff ; https://github.com/tower666/dsh-checkpoints ; https://github.com/SSHOOTING/dsh-plugin-checkpoint ; https://github.com/lire1131/dsh-undo-savepoint ; https://github.com/EmptyVessel-000/dsh-file-history ; https://github.com/JRJRJPRO/dsh-chat-tree ; https://github.com/Hercules-debug/dsh-fork-map ; https://github.com/Saretheya/dsh-cairn ; https://github.com/QIUZAIYOU/dsh-composer-rewind ; https://github.com/DreamYuande/dsh-history-message-editor
- npm: https://registry.npmjs.org/dsh-conversation-tree , /dsh-treecom , /@dsh-plugin%2fdsh-session-tree , /@lulaalu%2fdsh-session-tree , /dsh-session-tree , /dsh-branch-tree , /dsh-checkpoint-rewind , /dsh-plugin-message-edit , /dsh-message-edit , /timeback , /dsh-timeback (404 = free)

Legal reference
- https://spdx.org/licenses/MIT.html ; https://spdx.org/licenses/Apache-2.0.html ; https://www.apache.org/licenses/LICENSE-2.0 ; https://choosealicense.com/licenses/mit/ ; https://www.copyright.gov/title17/92chap1.html
- TimeBack brand evidence: https://apps.apple.com/br/app/timeback-screen-time-blocker/id6759700323 ; https://apps.apple.com/us/app/timeback-block-addictive-apps/id6748564790 ; https://docs.timeback.com/beta/build-on-timeback/clients/overview
