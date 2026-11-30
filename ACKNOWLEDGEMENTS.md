# Acknowledgements

Timeback is an **original implementation**. It shares no source code, tests,
locale strings, README prose, screenshots or icons with the projects below;
their UX and engineering approach informed the design. Ideas and workflows are
not copyrightable expression, so no license obligation attaches to this
relationship — the table is kept as honest attribution and as a map for readers
who want to compare implementations.

If code is ever adapted from one of these projects, this file must be updated
with the exact notice and license text, and the adapted files must carry the
upstream copyright line.

| Project | License | Relationship |
|---|---|---|
| [PerryLink/dsh-checkpoint-rewind](https://github.com/PerryLink/dsh-checkpoint-rewind) | Apache-2.0 | Ideas only: three-state checkpointing, capture-before-mutating-tool, guarded restore transaction, safety snapshot before rewind |
| [GeoSyntax/dsh-plugin-time-machine](https://github.com/GeoSyntax/dsh-plugin-time-machine) | MIT | Ideas only: coordinated session + workspace checkpoints, restore preview, branch as a DAG edge |
| [Unintendedz/dsh-conversation-tree](https://github.com/Unintendedz/dsh-conversation-tree) · [orchivo/dsh-conversation-tree](https://github.com/orchivo/dsh-conversation-tree) | MIT | Ideas only: immutable child sessions per branch point, sidebar tree browsing |
| [Serenity-2026/dsh-treecom](https://github.com/Serenity-2026/dsh-treecom) | MIT | Ideas only: one visible conversation plus a tree panel |
| [dsh-plugins/dsh-session-tree](https://github.com/dsh-plugins/dsh-session-tree) · [lulaalu/dsh-session-tree](https://github.com/lulaalu/dsh-session-tree) | MIT | Ideas only: branch-from-message model, host/client split |
| [ANHANP/dsh-branch-tree](https://github.com/ANHANP/dsh-branch-tree) · [YB313/dsh-branch-tree](https://github.com/YB313/dsh-branch-tree) | MIT | Ideas only: persistent tree drawer per Session |
| [SpookySandwich/dsh-plugin-message-edit](https://github.com/SpookySandwich/dsh-plugin-message-edit) | MIT | Ideas only: version tree entry points |
| [liangmianya/dsh-synapse](https://github.com/liangmianya/dsh-synapse) | MIT | Ideas only: card-based pannable/zoomable conversation map, lane layout, cubic connectors, selected-card detail panel. Timeback's canvas is an original card/lane implementation with turn-level checkpoint cards; no Synapse code or assets were copied |
| [helibeiqi/dsh-time-travel](https://github.com/helibeiqi/dsh-time-travel) | MIT | Ideas only: tool side-effect snapshots |
| [EmptyVessel-000/dsh-file-history](https://github.com/EmptyVessel-000/dsh-file-history) · [lire1131/dsh-undo-savepoint](https://github.com/lire1131/dsh-undo-savepoint) | MIT | Ideas only: file rollback UX |
| [@deepseek-ai/dsh-workspace-changes](https://github.com/deepseek-ai/deepseek-harness) | MIT (part of DeepSeek Harness) | Engineering reference: git plumbing for per-turn work-tree trees, subprocess sandboxing, turn hooks. Timeback's `src/snapshots.js` and `src/git-runner.js` are independently written, and additionally use a persistent private object store, `refs/timeback/*`, and a checkout-index restore path that package does not implement |

The DeepSeek Harness runtime itself is MIT-licensed. "DeepSeek", "DeepSeek
Harness" and related marks belong to their owners; this is an unofficial
community plugin and is not affiliated with or endorsed by DeepSeek.
"TimeBack" is a brand used by unrelated applications; this package is
`dsh-timeback` and is not related to them.
