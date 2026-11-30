# 借鉴方许可证与插件市场发布调研

调研日期：2026-11-29。安装版本：DeepSeek Harness `@deepseek-ai/dsh@0.2.2-rc.5`。
完整证据与逐条 URL 见本包内的 `research/licenses-and-market.md`（调研原始记录，不随 npm 包发布；保留在源码仓库中可复核）。

## 结论（给着急的人）

1. **同类插件全部是宽松许可证**：MIT / BSD-3-Clause / Apache-2.0，未发现任何 GPL/AGPL/LGPL。
   因此 timeback 可以继续使用 MIT，并且**可以**发布到插件市场（包括闭源/收费，虽然本项目选择 MIT）。
2. **只借鉴思路不触发任何许可证义务**。著作权保护的是代码、文案、图标等表达，不保护功能、
   交互流程和 UX 思路（17 U.S.C. §102(b)）。本项目是独立实现，没有复制任何参考项目的代码、
   测试、locale 文案、README 散文或图标；`ACKNOWLEDGEMENTS.md` 里以 "ideas only" 标注参考项目。
3. **发布可行且免费，但没有官方中央商店**。DSH 自身不内置任何插件索引；GUI 的 Discover
   是格式 1（format-1）JSON 索引的阅读器，用户自行添加索引源。实际发布路径是：
   npm 发布 bundle + GitHub 仓库加 `dsh-plugin` topic + 向社区索引（awesome-dsh-plugin、
   dshbase、dshhub）提交。
4. **发布前必须处理两个现实问题**：
   - 命名：npm 包名 `timeback` 已被占用，且 "TimeBack" 是既有的 App 品牌（商标/混淆风险）。
     因此本包发布名为 **`dsh-timeback`**（调研时 npm 404 = 可用），README 已声明与
     DeepSeek / TimeBack 均无关联。
   - 兼容范围：`engines.dsh` 必须覆盖 `0.2.2-rc.5`。本包声明
     `">=0.2.2-rc.1 <0.3.0-0"`（DSH 的兼容检查对 prerelease 使用 `includePrerelease: true`，
     该范围包含 rc.5），`engines.node` 与 DSH 一致为 `>=24.9.0`。

## 借鉴方许可证表（核心项目）

| 项目 | 许可证 | 是否 copyleft | 本项目借鉴内容 |
|---|---|---|---|
| [PerryLink/dsh-checkpoint-rewind](https://github.com/PerryLink/dsh-checkpoint-rewind) | Apache-2.0（非 copyleft，含专利授权） | 否 | 思路：工作区/会话/配置三态检查点、变更前快照、回退事务、回退前安全快照 |
| [GeoSyntax/dsh-plugin-time-machine](https://github.com/GeoSyntax/dsh-plugin-time-machine) | MIT | 否 | 思路：会话 + 工作区检查点协同、DAG 分支（功能最接近的一个） |
| [Unintendedz/dsh-conversation-tree](https://github.com/Unintendedz/dsh-conversation-tree) / [orchivo/dsh-conversation-tree](https://github.com/orchivo/dsh-conversation-tree) | MIT | 否 | 思路：不可变子会话、消息级分支、侧栏树浏览 |
| [Serenity-2026/dsh-treecom](https://github.com/Serenity-2026/dsh-treecom) | MIT | 否 | 思路：一个主对话 + 独立树面板 |
| [dsh-plugins/dsh-session-tree](https://github.com/dsh-plugins/dsh-session-tree) / [lulaalu/dsh-session-tree](https://github.com/lulaalu/dsh-session-tree) | MIT | 否 | 思路：Host/Client 分层、消息分支模型 |
| [ANHANP/dsh-branch-tree](https://github.com/ANHANP/dsh-branch-tree) / [YB313/dsh-branch-tree](https://github.com/YB313/dsh-branch-tree) | MIT | 否 | 思路：会话级持久树抽屉 |
| [SpookySandwich/dsh-plugin-message-edit](https://github.com/SpookySandwich/dsh-plugin-message-edit) | MIT | 否 | 思路：版本树入口 |
| [helibeiqi/dsh-time-travel](https://github.com/helibeiqi/dsh-time-travel) | MIT | 否 | 思路：工具副作用快照 |
| [EmptyVessel-000/dsh-file-history](https://github.com/EmptyVessel-000/dsh-file-history) / [lire1131/dsh-undo-savepoint](https://github.com/lire1131/dsh-undo-savepoint) | MIT | 否 | 思路：文件历史/回滚 UX |
| `@deepseek-ai/dsh-workspace-changes`（DSH 自带） | MIT | 否 | 工程参考：逐轮 git tree 快照、subprocess 封装、turn 钩子。timeback 独立实现，并额外使用持久化私有对象库、`refs/timeback/*` 与 checkout-index 恢复路径 |

另有约 30 个相邻插件被抽查（`dsh-session-rewind`、`@anionex/dsh-turn-rewind`（BSD-3）、
`dsh-checkpoint-diff`（Apache-2.0）、`dsh-checkpoints`、多个 `dsh-rollback*`、`dsh-chat-tree`、
`dsh-fork-map` 等），均为 MIT/Apache-2.0/BSD-3。
**没有 GPL/AGPL/LGPL**。

**不可复制代码的项目**（无许可证 = 默认保留所有权利）：
`dsh-composer-rewind`、`DreamYuande/dsh-history-message-editor`。本项目未使用它们的代码。
另：`Moeblack/dsh-message-edit` 只在 package.json/npm 声明 MIT，仓库里没有 LICENSE 文件，
若未来要复用其代码应特别小心。

### 如果确实要复制代码，义务是什么

- **MIT**：保留上游版权声明与许可全文（放进 `LICENSE`/`ACKNOWLEDGEMENTS.md`，并在 `files` 里发布）。
- **BSD-3-Clause**：同 MIT，另加不得用上游作者名义推广。
- **Apache-2.0**：附许可副本、保留版权/专利/归属声明、标注被修改的文件；上游有 NOTICE 才需要转发 NOTICE
  （`dsh-checkpoint-rewind` 没有 NOTICE 文件）。
- **无许可证**：不得复制。

## 发布到 DSH 插件市场：规则与步骤

### 市场是什么

- DSH **没有官方中央商店，也没有官方提交审核**。官方文档明确："DSH ships no index source"，
  Discover 读取用户自行添加的 format-1 JSON 索引。官方唯一的分发方式是 npm 发布
  （包必须声明 `dsh.bundle.patch`），可发现性靠 GitHub 的 `dsh-plugin` topic。
- 事实上的"市场"是社区索引，它们都使用同一种 format-1 文档：
  - **awesome-dsh-plugin**：`data/plugins/<owner>__<repo>.yml` 一个 PR 一个文件；其索引
    `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`（npm 包 `dsh-plugin-catalog`，
    许可证 CC0-1.0，调研时收录 7,247 个插件）。要求：真实可用代码、仓库 ≥1 天、`dsh-plugin` topic、
    README 含安装命令、描述准确。
  - **dshbase**：Issue 表单提交，自动化 L1–L4 安装/启动验证（不是安全审计）。
  - **dshhub.dev**：submit 页 + topic 扫描；明确要求 **"License is stated. No license, no listing."**
  - **dshplugin.online**：只需 GitHub `dsh-plugin` topic，自动收录。
  - 自建索引：用官方 `apps/plugin-market-generator` 生成 `index.json` 放到任意静态托管，
    用户在 Discover 里添加 URL 即可。

### format-1 索引 schema（已核对官方文档 + 校验器 types.ts + 真实索引）

根对象：`format: 1`（必填）、`title`（必填，LocalizedText 且必须含 `en`）、`description?`、
`metadata.{categories,labels,sortKeys}?`、`plugins[]`（必填）。

插件对象：`name`（npm 包名，索引内唯一）、`title?`、`description?`、`icon?`（data: URL ≤32 KiB
或同源/https URL）、`author?`、`homepage?`、`repository?`、`metadata.{category?,labels?,keywords?,sortKeys}?`、
`versions[]`（至少 1 个，SemVer 降序）。

版本对象：`version`（精确 SemVer）、`publishTimestamp`（Unix 秒）、
`source: {type:"npm", registry?} | {type:"git", url, commit(40 hex), path?}`、
`engines.dsh?`（SemVer 范围；缺省=任意版本）。

托管要求：UTF-8 JSON ≤128 MiB、HTTP 2xx、**不跟随重定向**、远程网络必须 https。
**format-1 没有 license 字段**，DSH 校验器也不检查 license —— 但各目录要求仓库声明许可证，
所以 `LICENSE` + `package.json` 的 `"license": "MIT"` 必须随包发布。

### 本包的发布步骤

1. 推送公开仓库，加 `dsh-plugin` topic，README 写明安装命令与兼容范围。
2. `npm publish --access public`（当前包名 `dsh-timeback` @ `0.1.0`；发布前再确认 npm 可用性）。
3. 向 awesome-dsh-plugin 提 PR：`data/plugins/<owner>__dsh-timeback.yml`：
   ```yaml
   url: https://github.com/<owner>/dsh-timeback
   name: <owner>/dsh-timeback
   category: session
   description:
     en: 'Conversation tree with per-turn workspace snapshots: branch at any turn and restore the files of that turn.'
     zh: '带逐轮文件快照的对话树：在任意回合分支，并把文件恢复到该回合的状态。'
   ```
4. 提交 dshbase issue（声明无需外部账号）与 dshhub submit（声明 MIT 许可证）。
5. 维护索引条目里的 `engines.dsh`，与 `package.json` 保持一致。

## 竞品与差异化（功能风险，不是许可证风险）

- `dsh-checkpoint-rewind`（Apache-2.0，npm 活跃）已做 工作区/配置/会话 三态回退 + `/rewind`。
- `dsh-plugin-time-machine`（MIT，仅 GitHub）已做 会话+工作区检查点 + DAG 分支，但声明只支持
  DSH 0.1.5–0.2.0，在当前 rc.5 上大概率不可用。
- 对话树类有 6+ 个活跃插件。
- timeback 的差异点：**在本版本 DSH（0.2.2-rc.5）上把"回合级文件快照+恢复"与"对话分支"真正合成
  一次操作**（分支 + 恢复文件 + 安全快照），并提供 Web 面板、模型工具与三类操作模式；
  同时保留旧分支，上下文只带到回退点。

## 未验证 / 免责

- npmjs.com 网页对 curl 返回 403；npm 事实来自 registry API。
- 索引格式的 Agent Note 未随 npx 包发布；schema 由官方文档 + `types.ts` + 真实索引三处交叉确认。
- dshbase 数据里的 license 字段部分为空，不作为许可证证据；以仓库 LICENSE / npm 元数据为准。
- 未做正式的 TimeBack 商标检索；只用 `dsh-timeback` 包名并声明无关联。
- 社区目录收录不代表安全/兼容性背书。
