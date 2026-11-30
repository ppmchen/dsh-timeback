# 对话树画布设计调研：dsh-synapse（2026-11-30）

研究对象：[liangmianya/dsh-synapse](https://github.com/liangmianya/dsh-synapse)，MIT License，
本地只读克隆研究版本 v0.5.13（仓库源文件：`app.js` / `client.js` / `styles.css` / `docs/architecture.md`）。
本次只借鉴 UX/交互思路，未复制任何代码、样式或资源；timeback 的实现为独立编写。

## 为什么它的树状图“好看” — 关键设计点

1. **卡片而不是小圆点**：每轮对话是一张固定尺寸的卡片（问题标题、回答预览、工具计数、
   折叠/分支/追问按钮），卡片有统一圆角、边框、阴影、focused/selected 状态；视觉重心在卡片上。
2. **world 层 + transform 平移缩放**：`.canvas-content` 用 `translate() scale()` 承载整张图；
   `.canvas-viewport` 只负责裁剪与手势，缩放围绕指针锚点（`zoomCanvas(viewport, zoom, dx, dy, anchor)`），
   有 log-space 的平滑动画。布局坐标与屏幕坐标解耦。
3. **车道式自动布局**：同一线程的轮次沿 x 轴依次排列（父卡片 x + 固定步进），
   分叉线程按 DFS 分配 lane（y 轴一条泳道），分叉卡片从 fork 轮次的卡片引出。
   `layoutConversationGraph` 即此逻辑：`laneByThread` + `positionFor`。
4. **贝塞尔连线**：`connectorPath` 从父卡片右边中点到子卡片左边中点，控制点间距按水平距离
   自适应（36–110px），保证不同距离下曲线形态一致。
5. **卡片可拖拽 + 位置记忆**：拖动卡片覆盖自动布局（positionLocked + localStorage），
   空白拖动平移画布；缩放/平移状态在视图切换间保持。
6. **右侧详情面板**：点卡片后右侧打开整轮详情（完整回答、工具过程、追问/分支/打开 DSH），
   画布保持上下文；卡片只放摘要，正文按需读取。
7. **聚焦/折叠**：只看选中会话及其派生、折叠子树，避免长历史膨胀。
8. **主题与状态色**：复用宿主 CSS 变量 + 每线程强调色（`--thread-color`），selected/current/
   pending 状态都有独立的边框/阴影表达。

## timeback 采纳了什么（独立实现）

- 卡片式回合节点（T1、T2…、分支起点），每分支一条彩色车道（DFS lane + 调色板循环）。
- x 轴：同分支回合链；分叉分支从 fork 回合卡片的右侧接入（立方贝塞尔，控制点间距自适应）。
- 可平移/缩放的 world 层（指针拖动平移、滚轮围绕指针缩放、工具栏 +/-/100%/适应画布）。
- 选中卡片在画布下方显示检查点详情（before/after/safety/manual），带“回到这里/仅恢复文件/仅分支”。
- 当前 root→当前会话路径高亮（卡片边框、车道标签、连线加粗）。
- 保留列表视图作为长历史兜底；卡片内折叠文件计数与手动检查点标记。

## 没有采纳的部分及原因

- 不引入 iframe/独立静态页架构：timeback 仍在 DSH 插槽内渲染，遵循宿主主题与 locale。
- 不引入第三方布局/画布库（synapse 使用自研世界层；timeback 同样零依赖）。
- 自由拖拽卡片与位置持久化已在 timeback v0.4.0 以独立实现补上（按 root Session 存 localStorage，
  工具栏「复位」清除），实现方式与 synapse 不同（React 状态 + 布局 override）。
- 未实现 Markdown 正文/工具过程渲染（timeback 只展示提示词摘要与检查点动作）。
- 未复制其 `thread-card` 样式或任何函数实现；仅参考“卡片 + 世界层 + 车道 + 贝塞尔”的组合方式。
