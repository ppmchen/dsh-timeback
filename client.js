/**
 * Timeback — browser half.
 *
 * Registers a right-sidebar tab that draws the conversation/checkpoint tree of
 * the current Session, plus a conversation-header button that opens it. Every
 * read and action goes through the Host route `/timeback/api/*`; the panel
 * never folds Session events itself, so it stays correct across branches and
 * cold Sessions.
 */
window.__ModuleLoader__.load({
  id: 'dsh-timeback',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const ID = 'dsh-timeback'
    const KIND = 'timeback'
    const BOARD_ID = 'dsh-timeback-board'
    const BOARD_KIND = 'timeback-board'
    const NS = 'timeback'
    /** Document-relative on purpose: the GUI may be mounted under a path prefix. */
    const API = 'timeback/api'
    const REFRESH_MS = 3000
    const MAX_ROWS = 240
    /** Bump together with package.json so a stale browser bundle is obvious. */
    const BUILD = '0.7.12+desktop'
    /** Set by apply(): opens another Session in the main column. */
    let openSessionBridge = null
    /** Set by apply(): opens the Timeback tab in the right sidebar. */
    let openPanelBridge = null
    let openBoardBridge = null
    let sessionApi = null

    const DICT = {
      zh: {
        'type.title': '时间回溯',
        'guide.title': '时间回溯',
        'guide.description': '对话树 + 文件快照：回到任意一轮并恢复工作区文件',
        'header.open': '时间回溯：分支与文件回退',
        'pill.open': '时间回溯',
        'panel.title': '时间回溯',
        'panel.current': '当前',
        'panel.branch': '分支',
        'panel.running': '运行中',
        'panel.loading': '加载中…',
        'panel.empty': '还没有快照。发送一条消息后，timeback 会在回合边界记录对话位置与文件快照。',
        'panel.emptyWithError': '还没有快照，最近一次记录失败：',
        'panel.noSession': '请先选择一个会话',
        'panel.refresh': '刷新',
        'panel.checkpoint': '手动检查点',
        'panel.noGit': 'git 不可用：只能分支会话，无法保存或恢复文件',
        'panel.branchCount': '{sessions} 分支 · {checkpoints} 检查点',
        'panel.rewind': '回到这里',
        'panel.rewindFiles': '仅恢复文件',
        'panel.branchOnly': '仅分支',
        'panel.safety': '回退前安全快照',
        'panel.inherited': '分支起点',
        'panel.before': '开始前',
        'panel.after': '结束后',
        'panel.manual': '手动',
        'panel.warning': '回退会按快照覆盖工作区文件，并删除快照之后新增的文件；回退前会自动保存安全快照。',
        'panel.confirmRewind': '将创建新分支并恢复工作区到：{who}\n\n{warning}\n\n确定继续？',
        'panel.confirmFiles': '将把工作区文件恢复为：{who}\n\n{warning}\n\n确定继续？',
        'panel.branchNamePrompt': '输入新分支会话的名称：',
        'panel.constraintsTitle': '约束',
        'panel.constraintsHint': '工作区约束作用于该工作区所有会话；本会话约束只作用于当前会话。',
        'panel.workspaceConstraints': '工作区约束',
        'panel.sessionConstraints': '本会话约束',
        'panel.workspaceConstraintHint': '注入该工作区（含子目录）所有会话的下一轮模型上下文。',
        'panel.sessionConstraintHint': '只注入当前会话的下一轮模型上下文，不影响其他会话。',
        'panel.addConstraint': '添加工作区约束',
        'panel.editConstraint': '编辑工作区约束',
        'panel.addWorkspaceConstraint': '添加工作区约束',
        'panel.addSessionConstraint': '添加本会话约束',
        'panel.editWorkspaceConstraint': '编辑工作区约束',
        'panel.editSessionConstraint': '编辑本会话约束',
        'panel.constraintPlaceholder': '例如：所有实验必须打印日志；不要修改 xxx 文件。',
        'panel.constraintEmpty': '还没有工作区约束',
        'panel.constraintSaved': '工作区约束已保存，将在下一轮注入所有该工作区会话',
        'panel.constraintDeleted': '工作区约束已删除',
        'panel.deleteConstraintConfirm': '删除这条约束？',
        'panel.constraintCount': '{count} 条约束',
        'panel.constraintInherited': '继承',
        'panel.branchNameTitle': '新分支名称',
        'panel.confirm': '确定',
        'panel.cancel': '取消',
        'panel.close': '关闭',
        'panel.branchNameHint': '输入新分支会话的名称；留空则使用默认名称。',
        'panel.createBranch': '创建分支',
        'panel.save': '保存',
        'panel.confirmBranchOnly': '将在该检查点创建新分支，不修改工作区文件：{who}\n\n确定继续？',
        'panel.confirmCheckpoint': '将记录当前对话位置与工作区快照。确定继续？',
        'panel.deleteWarning': '快照之后新增的文件会被删除，之后修改的文件会被覆盖。回退前会自动保存安全快照，可用它撤销本次恢复。',
        'panel.acting': '执行中…',
        'panel.doneCheckpoint': '检查点已创建',
        'panel.doneRestore': '文件恢复完成：+{restored} / -{deleted}',
        'panel.doneBranch': '新分支已创建并切换',
        'panel.openBranch': '打开新分支',
        'panel.openChildFailed': '分支已创建，但自动切换失败；请点击“打开新分支”',
        'panel.safetySaved': '安全快照已保存，可用它撤销本次恢复',
        'panel.scopedRestore': '已按当前会话的修改选择性回退，未覆盖其他分支的文件',
        'panel.scopedProtected': '保留了其他分支改过的 {count} 个文件',
        'panel.scopedUnavailable': '无法可靠区分本会话修改，已跳过自动文件回退以避免破坏其他分支',
        'panel.pruneIgnoredOtherBranches': '存在其他分支，未移动忽略文件以免影响它们',
        'panel.undoRestore': '用安全快照恢复',
        'panel.undoUnavailable': '该安全快照不在当前列表里，请先刷新',
        'panel.noSnapshot': '无文件快照',
        'panel.seq': 'seq',
        'panel.error': '操作失败',
        'panel.errorCode': '{error}（{code}）',
        'panel.captureError': '最近一次快照失败',
        'panel.failedPaths': '有 {count} 个路径未能恢复（原因见 README 的恢复限制）',
        'panel.keptFiles': '{count} 个新增文件被保留（restoreDeletesExtra=false）',
        'panel.rowTruncated': '仅显示最近 {count} 条检查点',
        'panel.noBranchHint': '这一行只能恢复文件；若要从此处分支，请用上一回合的「结束后」检查点。',
        'panel.filesCapped': '文件计数最多显示 100 条',
        'panel.reasonNotCurrent': '只能在当前打开的会话上操作',
        'panel.reasonRunning': '会话正在运行，请等本轮结束或先停止',
        'panel.reasonGit': 'git 不可用，无法恢复文件',
        'panel.reasonBusy': '正在执行其他操作',
        'panel.notes': '记录板',
        'panel.note': '卡片记录',
        'note.title': '卡片文字记录',
        'note.hint': 'Markdown 文本，显示在卡片上；只修改当前卡片。',
        'note.placeholder': '记录这一步的思路、结论、命令…（支持 Markdown）',
        'note.save': '保存',
        'note.delete': '删除记录',
        'note.cancel': '取消',
        'note.empty': '（暂无记录）',
        'note.saved': '卡片记录已保存',
        'note.removed': '卡片记录已删除',
        'board.title': '记录板',
        'board.subtitle': '全局 Markdown 记录板 · 回溯时一起恢复',
        'md.bold': '加粗',
        'md.italic': '斜体',
        'md.strike': '删除线',
        'md.inlineCode': '行内代码',
        'md.codeBlock': '代码块',
        'md.heading': '标题',
        'md.bullet': '无序列表',
        'md.numbered': '有序列表',
        'md.task': '任务列表',
        'md.quote': '引用',
        'md.link': '链接',
        'md.hr': '分隔线',
        'md.rich': '富文本',
        'md.source': '源码',
        'md.preview': '预览',
        'md.color': '文字颜色',
        'md.customColor': '自定义',
        'md.linkPrompt': '链接地址',
        'md.empty': '空文档，直接输入即可',
        'md.hint': '直接打字即可：选中文字后点工具栏按钮会立即格式化（例如选中“你好”按 B 立即加粗）；也可切换源码/预览。',
        'board.newSticky': '新建便签',
        'board.newDoc': '新建完整 md',
        'board.addText': '文本',
        'board.newText': '添加文本',
        'board.editText': '编辑文本',
        'board.textPlaceholder': '输入文本…',
        'board.fontColor': '字体颜色',
        'board.fontSize': '字号',
        'board.deleteText': '删除文本',
        'board.insert': '插入',
        'board.clear': '清理',
        'board.insertHint': '添加表格、导入表格或导入图片窗口',
        'board.clearHint': '清理背景笔迹、路径或选中便签的笔迹',
        'board.table': '表格',
        'board.importTable': '导入表格',
        'board.importImage': '导入图片',
        'board.tableHint': '窗口可拖动；右下角可缩放。表格内容每行一行、单元格用 Tab 分隔，也支持 CSV 和 Markdown 表格。',
        'board.addRow': '加行',
        'board.addCol': '加列',
        'board.tableTitle': '表格标题',
        'board.fromFile': '从文件导入',
        'board.chooseImage': '选择图片',
        'board.imageHint': '图片窗口可拖动，右下角可缩放；大小上限约 1.5MB。',
        'board.windowTitle': '窗口标题',
        'board.tableTooLarge': '表格文件过大（上限约 2MB）',
        'board.tableReadFailed': '表格读取失败',
        'board.tableLimited': '表格超过 50 行 × 20 列或单元格 500 字符，超出部分已截断。',
        'board.imageType': '请选择图片文件',
        'board.imageTooLarge': '图片过大（上限约 1.5MB）',
        'board.imageReadFailed': '图片读取失败',
        'board.docHint': '完整 Markdown 文档页：默认展开预览，可拖动右下角调整大小。',
        'board.stickyColor': '便签颜色',
        'board.stickyHint': '便签可拖动；画笔可在方格纸背景或便签上绘制，橡皮擦除笔画。',
        'board.resizeNote': '拖动缩放便签',
        'board.drawOnSticky': '便签可画',
        'board.drawOnStickyOn': '便签可画：开',
        'board.drawOnStickyOff': '便签可画：关',
        'board.drawOnStickyHint': '开启后画笔/图形可直接画在便签上；关闭则只画在方格纸背景。',
        'board.drawOnStickyNotice': '便签可画当前为关：先在工具栏打开「便签可画：开」才能在便签上绘制。',
        'board.center': '自动调整',
        'board.zoomIn': '放大画布',
        'board.zoomOut': '缩小画布',
        'board.zoomReset': '重置为 100%',
        'board.reader': '阅读 md',
        'board.close': '关闭',
        'board.toolSelect': '拖动',
        'board.shapeRect': '矩形',
        'board.shapeEllipse': '圆形',
        'board.shapeLine': '直线',
        'board.shapeArrow': '箭头',
        'board.shapeTriangle': '三角形',
        'board.toolLink': '路径',
        'board.commonShapes': '常用图形',
        'board.brushSize': '粗细',
        'board.anchorsHint': '路径工具：从便签四角的吸附点拖到另一张便签，形成图结构；点路径可删除。',
        'board.clearEdges': '清路径',
        'board.edgeDeleteConfirm': '删除这条路径？',
        'board.panHint': '拖动工具下按住空白方格纸可平移画布',
        'board.toolPen': '画笔',
        'board.toolEraser': '橡皮',
        'board.clearBg': '清背景笔迹',
        'board.clearNote': '清便签笔迹',
        'board.linkSticky': '超链接便签',
        'board.openMd': '打开 md',
        'board.mdBelow': '记录板内容（Markdown）',
        'board.canvasVersion': '便签板 v{version}',
        'board.color': '颜色',
        'board.colorTitle': '选择颜色',
        'board.commonColors': '常用颜色',
        'board.recentColors': '近期使用',
        'board.customColor': '自定义颜色',
        'board.rgb': 'RGB',
        'board.eyedropper': '屏幕取色',
        'board.eyedropperHint': '从屏幕任意位置吸取颜色（需要 Chrome/Edge 等支持 EyeDropper 的浏览器）',
        'board.eyedropperUnsupported': '当前浏览器不支持屏幕取色，请使用「自定义颜色」里的系统取色器或手动输入 HEX。',
        'board.eyedropperInsecure': '屏幕取色需要 https 或 localhost 环境；当前页面不是安全上下文。',
        'board.eyedropperFailed': '取色被取消或失败：{error}',
        'board.new': '新建记录',
        'board.edit': '编辑',
        'board.delete': '删除',
        'board.save': '保存',
        'board.cancel': '取消',
        'board.preview': '预览',
        'board.editMode': '编辑',
        'board.titlePlaceholder': '记录标题',
        'board.bodyPlaceholder': '用 Markdown 记录分析、决策、进展…',
        'board.empty': '还没有记录。可以点「新建记录」，或让会话调用 timeback_note 写入。',
        'board.sourceUser': '我',
        'board.sourceAgent': '会话',
        'board.deleteConfirm': '删除这条记录？',
        'board.refresh': '刷新',
        'board.saved': '记录已保存',
        'board.deleted': '记录已删除',
        'board.count': '{count} 条记录 · 版本 v{version}',
        'board.resetSize': '默认大小',
        'board.autosaveHint': '点击弹窗外会自动保存',
        'board.resizeHint': '可拖拽弹框右边缘、下边缘或右下角调整大小',
        'board.error': '记录板操作失败：{error}',
        'board.agentHint': '提示：让会话调用 timeback_note 工具即可把结论写进记录板；回溯时记录板会一起回退。',
        'guide.boardTitle': '记录板',
        'guide.boardDescription': '全局 Markdown 记录板：手动添加或让会话记录，回溯时一起回退。',
        'panel.recording': '记录设置',
        'panel.recordThis': '全选',
        'panel.recordThisHint': '勾选“全选”记录整个工作区；取消下面文件夹/文件即可只记录选中的部分。',
        'panel.recordOff': '未开启记录',
        'panel.recordOn': '记录中',
        'panel.recordAll': '插件配置 capture=all：所有工作区自动记录',
        'panel.recordFixedOff': '插件配置 capture=off：自动记录已关闭，仍可手动创建检查点',
        'panel.recordDisabledNoGit': 'git 不可用，无法记录文件快照',
        'panel.recordMissing': '当前会话没有可用工作目录，无法记录',
        'panel.enabledWorkspaces': '已开启记录的工作区',
        'panel.excludedWorkspaces': '已单独关闭记录的子目录',
        'panel.restoreThis': '恢复继承',
        'panel.disableThis': '关闭',
        'panel.workspaceEnabled': '已开启此工作区的自动记录',
        'panel.workspaceDisabled': '已关闭此工作区的自动记录',
        'panel.workspaceStillOn': '操作已提交，但该目录仍被其它记录设置覆盖；请在上方已开启列表里取消对应路径。',
        'panel.selectAllHint': '只记录勾选的文件夹和文件',
        'panel.workspaceSectionTitle': '工作区文件快照',
        'panel.expandWorkspaceSection': '展开工作区记录设置',
        'panel.collapseWorkspaceSection': '收起工作区记录设置',
        'panel.expandFolder': '展开文件夹',
        'panel.collapseFolder': '收起文件夹',
        'panel.selectedCount': '已选择 {selected} / {total} 项（文件夹包含其内部文件）',
        'panel.selectNothing': '没有选择任何路径，不会创建文件快照',
        'panel.pathsLoading': '正在读取工作区文件…',
        'panel.pathsFailed': '读取工作区文件失败：{error}',
        'panel.emptyNotRecording': '此工作区尚未开启记录。勾选上方的「记录此工作区并保存文件快照」后，之后的回合才会保存检查点。',
        'view.tree': '树视图',
        'view.list': '列表视图',
        'tree.legend.turn': '回合',
        'tree.legend.manual': '手动',
        'tree.legend.branch': '分支',
        'tree.legend.current': '当前路径',
        'tree.empty': '还没有可视化节点。发送消息或创建检查点后会出现在这里。',
        'tree.truncated': '树中仅显示前 {count} 个回合；完整记录请切换到列表视图。',
        'tree.hint': '点击节点查看该回合的检查点操作；连线表示分支从哪个回合分出。',
        'tree.branchStart': '起点',
        'tree.noPrompt': '（本轮没有提示词记录）',
        'tree.zoomIn': '放大',
        'tree.zoomOut': '缩小',
        'tree.resetZoom': '重置缩放',
        'tree.fit': '适应画布',
        'tree.fitShort': '适应',
        'tree.panHint': '拖动空白处平移，滚轮缩放；点击卡片查看详情',
        'tree.dragHint': '拖动卡片可自由摆放；双击卡片或车道名跳回对应的会话',
        'tree.openHint': '双击跳回该会话',
        'tree.branch': '分支',
        'tree.branchHint': '在此检查点创建一个新分支（不修改文件）',
        'tree.resetLayout': '复位',
        'tree.resetLayoutHint': '清除拖动过的卡片位置，恢复自动布局',
        'tree.prune': '删后续',
        'tree.pruneHint': '删除该节点之后的会话（创建截断分支并归档旧会话）',
        'tree.expandHint': '展开/收起画布高度',
        'tree.autoPanOn': '自动平移',
        'tree.autoPanOff': '自动平移(关)',
        'tree.autoPanHint': '拖动卡片到画布边缘时自动平移画布；可一键关闭',
        'tree.panSpeedSlow': '慢速',
        'tree.panSpeedNormal': '标准',
        'tree.panSpeedFast': '快速',
        'tree.panSpeedHint': '点击切换边缘自动平移速度（慢速 45 / 标准 90 / 快速 170 px/s）',
        'panel.confirmPrune': '删除「{who}」之后的所有会话内容？\n\n将创建到该节点为止的截断分支（沿用原会话名称）并恢复工作区文件，然后归档原会话及其之后的后续分支。DSH 会话日志只追加、无法物理删除，删除以「归档」实现（可在侧栏归档列表恢复旧会话）。\n\n如果该节点已经是分支的最后一个节点，操作会被拒绝。\n\n确定继续？',
        'panel.donePrune': '已删除该节点之后的会话',
        'panel.pruneOld': '删除旧会话之后的记录',
        'panel.pruneArchived': '已归档 {count} 个旧会话',
        'panel.pruneFailed': '{count} 个旧会话未能归档（可能正在运行）',
        'panel.pruneIgnoredMoved': '已移出 {count} 个检查点之后新增的忽略文件（已备份到 timeback 恢复区）',
        'panel.pruneIgnoredSkipped': '{count} 个检查点之后新增的忽略文件未自动移出（数量或体积过大）',
        'panel.staleBuild': '检测到插件已更新（页面运行 {client}，服务端 {server}）。请刷新页面以加载新版本。',
        'panel.reloadPage': '立即刷新页面',


        'detail.title': '检查点详情',
        'detail.empty': '点击树上的节点查看可执行的回退操作。',
        'detail.turn': '第 {turn} 回合',
        'detail.start': '分支起点',
        'detail.manual': '手动检查点',
        'detail.before': '回合开始前',
        'detail.after': '回合结束后',
        'detail.safety': '回退前安全快照',
        'detail.noSnapshot': '无文件快照',
        'detail.beforeHint': '“开始前”节点只支持恢复文件；如需分支请用同一回合的“结束后”节点。',
        'detail.notCurrent': '只能在当前打开的会话上操作',
        'detail.running': '会话正在运行，请等本轮结束',

        'menu.enable': '时间回溯：开启此工作区记录',
        'menu.disable': '时间回溯：关闭此工作区记录',
        'menu.stateOn': '时间回溯记录：已开启',
        'menu.stateOff': '时间回溯记录：未开启',
        'menu.notifyOn': '已开启此工作区的文件记录',
        'menu.notifyOff': '已关闭此工作区的文件记录',
        'menu.failure': '切换时间回溯记录失败',
        'menu.unavailable': '时间回溯状态暂不可用',
        'hero.record': '时间回溯记录',
        'hero.recordHint': '为该工作区保存文件快照（按工作区生效，所有会话共用）',
        'hero.recordAll': '插件配置已对所有工作区开启记录',
        'hero.recordOff': '插件配置已关闭自动记录',
        'hero.recordError': '记录状态读取失败：{error}',
      },
      en: {
        'type.title': 'Timeback',
        'guide.title': 'Timeback',
        'guide.description': 'Conversation tree with file snapshots: return to any turn and restore the workspace',
        'header.open': 'Timeback: branches and file rollback',
        'pill.open': 'Timeback',
        'panel.title': 'Timeback',
        'panel.current': 'current',
        'panel.branch': 'branch',
        'panel.running': 'running',
        'panel.loading': 'Loading…',
        'panel.empty': 'No snapshots yet. After you send a message, timeback records a checkpoint at each turn boundary.',
        'panel.emptyWithError': 'No snapshots yet; the latest record failed:',
        'panel.noSession': 'Select a session first',
        'panel.refresh': 'Refresh',
        'panel.checkpoint': 'Checkpoint now',
        'panel.noGit': 'git is unavailable: branching works, file snapshots do not',
        'panel.branchCount': '{sessions} branches · {checkpoints} checkpoints',
        'panel.rewind': 'Rewind here',
        'panel.rewindFiles': 'Restore files',
        'panel.branchOnly': 'Branch only',
        'panel.safety': 'Pre-rewind safety snapshot',
        'panel.inherited': 'Branch start',
        'panel.before': 'before',
        'panel.after': 'after',
        'panel.manual': 'manual',
        'panel.warning': 'Rewinding overwrites workspace files from the snapshot and deletes files created after it. A safety snapshot is taken first.',
        'panel.confirmRewind': 'Create a new branch and restore the workspace to: {who}\n\n{warning}\n\nContinue?',
        'panel.confirmFiles': 'Restore workspace files to: {who}\n\n{warning}\n\nContinue?',
        'panel.branchNamePrompt': 'Name for the new branch session:',
        'panel.constraintsTitle': 'Constraints',
        'panel.constraintsHint': 'Workspace constraints apply to every Session in this workspace; this-Session constraints apply only to the current Session.',
        'panel.workspaceConstraints': 'Workspace constraints',
        'panel.sessionConstraints': 'This-session constraints',
        'panel.workspaceConstraintHint': 'Injected into the next model context of every Session in this workspace, including subdirectories.',
        'panel.sessionConstraintHint': 'Injected only into the next model context of the current Session.',
        'panel.addConstraint': 'Add workspace constraint',
        'panel.editConstraint': 'Edit workspace constraint',
        'panel.addWorkspaceConstraint': 'Add workspace constraint',
        'panel.addSessionConstraint': 'Add this-session constraint',
        'panel.editWorkspaceConstraint': 'Edit workspace constraint',
        'panel.editSessionConstraint': 'Edit this-session constraint',
        'panel.constraintPlaceholder': 'e.g. all experiments must print logs; do not modify xxx file.',
        'panel.constraintEmpty': 'No workspace constraints yet',
        'panel.constraintSaved': 'Workspace constraint saved; it will enter every Session in this workspace on the next turn',
        'panel.constraintDeleted': 'Workspace constraint deleted',
        'panel.deleteConstraintConfirm': 'Delete this constraint?',
        'panel.constraintCount': '{count} constraints',
        'panel.constraintInherited': 'inherited',
        'panel.branchNameTitle': 'New branch name',
        'panel.confirm': 'Confirm',
        'panel.cancel': 'Cancel',
        'panel.close': 'Close',
        'panel.branchNameHint': 'Name the new branch session; leave blank to use the default.',
        'panel.createBranch': 'Create branch',
        'panel.save': 'Save',
        'panel.confirmBranchOnly': 'Create a new branch at this checkpoint without touching files: {who}\n\nContinue?',
        'panel.confirmCheckpoint': 'Record the current conversation position and a workspace snapshot?',
        'panel.deleteWarning': 'Files created after the snapshot are deleted and files changed later are overwritten. A safety snapshot is taken first; it can undo this restore.',
        'panel.acting': 'Working…',
        'panel.doneCheckpoint': 'Checkpoint created',
        'panel.doneRestore': 'Files restored: +{restored} / -{deleted}',
        'panel.doneBranch': 'Branch created; switched to it',
        'panel.openBranch': 'Open new branch',
        'panel.openChildFailed': 'Branch created, but automatic switching failed; use “Open new branch”',
        'panel.safetySaved': 'Safety snapshot saved; it can undo this restore',
        'panel.scopedRestore': 'Restored only this session’s changes; files from other branches were kept',
        'panel.scopedProtected': 'Kept {count} file(s) changed by other branches',
        'panel.scopedUnavailable': 'Could not reliably attribute this session’s files; skipped automatic file rollback to avoid breaking other branches',
        'panel.pruneIgnoredOtherBranches': 'Other branches exist; ignored files were not moved to avoid affecting them',
        'panel.undoRestore': 'Restore the safety snapshot',
        'panel.undoUnavailable': 'That safety snapshot is not in the current list; refresh first',
        'panel.noSnapshot': 'No file snapshot',
        'panel.seq': 'seq',
        'panel.error': 'Action failed',
        'panel.errorCode': '{error} ({code})',
        'panel.captureError': 'Latest snapshot failed',
        'panel.failedPaths': '{count} path(s) could not be restored (see the README restore limits)',
        'panel.keptFiles': '{count} new file(s) kept (restoreDeletesExtra=false)',
        'panel.rowTruncated': 'Showing the newest {count} checkpoints only',
        'panel.noBranchHint': 'This row can restore files only; to branch here, use the previous turn’s “after” checkpoint.',
        'panel.filesCapped': 'File counts show at most 100 entries',
        'panel.reasonNotCurrent': 'Only available on the session on screen',
        'panel.reasonRunning': 'The session is running; wait for this turn or stop it first',
        'panel.reasonGit': 'git is unavailable, so files cannot be restored',
        'panel.reasonBusy': 'Another action is running',
        'panel.notes': 'Notes board',
        'panel.note': 'Card note',
        'note.title': 'Card note',
        'note.hint': 'Markdown text shown on the card; only this card is changed.',
        'note.placeholder': 'Capture the reasoning, result or command of this step… (Markdown supported)',
        'note.save': 'Save',
        'note.delete': 'Delete note',
        'note.cancel': 'Cancel',
        'note.empty': '(no note)',
        'note.saved': 'Card note saved',
        'note.removed': 'Card note deleted',
        'board.title': 'Notes board',
        'board.subtitle': 'This workspace’s Markdown notes · rewinds restore them too',
        'md.bold': 'Bold',
        'md.italic': 'Italic',
        'md.strike': 'Strikethrough',
        'md.inlineCode': 'Inline code',
        'md.codeBlock': 'Code block',
        'md.heading': 'Heading',
        'md.bullet': 'Bullet list',
        'md.numbered': 'Numbered list',
        'md.task': 'Task list',
        'md.quote': 'Quote',
        'md.link': 'Link',
        'md.hr': 'Divider',
        'md.rich': 'Rich',
        'md.source': 'Source',
        'md.preview': 'Preview',
        'md.color': 'Text colour',
        'md.customColor': 'Custom',
        'md.linkPrompt': 'Link URL',
        'md.empty': 'Empty document — just start typing',
        'md.hint': 'Type directly: select text and press a toolbar button to format it immediately (e.g. select 你好 and press B). Source and preview tabs are still available.',
        'board.newSticky': 'New sticky',
        'board.newDoc': 'New full MD',
        'board.addText': 'Text',
        'board.newText': 'Add text',
        'board.editText': 'Edit text',
        'board.textPlaceholder': 'Type text…',
        'board.fontColor': 'Font colour',
        'board.fontSize': 'Font size',
        'board.deleteText': 'Delete text',
        'board.insert': 'Insert',
        'board.clear': 'Clear',
        'board.insertHint': 'Add a table, import a table, or import an image window',
        'board.clearHint': 'Clear background drawings, links, or the selected note drawing',
        'board.table': 'Table',
        'board.importTable': 'Import table',
        'board.importImage': 'Import image',
        'board.tableHint': 'Windows can be dragged and resized from the bottom-right. Each table line is a row; separate cells with Tab. CSV and Markdown tables are accepted.',
        'board.addRow': 'Add row',
        'board.addCol': 'Add column',
        'board.tableTitle': 'Table title',
        'board.fromFile': 'Import from file',
        'board.chooseImage': 'Choose image',
        'board.imageHint': 'Image windows can be dragged and resized from the bottom-right; max about 1.5MB.',
        'board.windowTitle': 'Window title',
        'board.tableTooLarge': 'Table file is too large (max about 2MB)',
        'board.tableReadFailed': 'Could not read the table file',
        'board.tableLimited': 'Table exceeds 50 rows × 20 columns or a 500-character cell; extra content was truncated.',
        'board.imageType': 'Please choose an image file',
        'board.imageTooLarge': 'Image is too large (max about 1.5MB)',
        'board.imageReadFailed': 'Could not read the image file',
        'board.docHint': 'Full Markdown document page: expanded preview by default, resize from the bottom-right corner.',
        'board.stickyColor': 'Sticky colour',
        'board.stickyHint': 'Sticky notes are draggable; draw on the grid or on a note, erase strokes with the eraser. Clicking outside the editor auto-saves.',
        'board.resizeNote': 'Drag to resize the sticky',
        'board.drawOnSticky': 'Draw on stickies',
        'board.drawOnStickyOn': 'Sticky drawing: on',
        'board.drawOnStickyOff': 'Sticky drawing: off',
        'board.drawOnStickyHint': 'When on, pen/shape tools draw directly on sticky notes; when off they only draw on the grid.',
        'board.drawOnStickyNotice': 'Sticky drawing is off: turn on “Sticky drawing: on” in the toolbar before drawing on a sticky.',
        'board.center': 'Auto fit',
        'board.zoomIn': 'Zoom in',
        'board.zoomOut': 'Zoom out',
        'board.zoomReset': 'Reset to 100%',
        'board.reader': 'Read md',
        'board.close': 'Close',
        'board.toolSelect': 'Move',
        'board.shapeRect': 'Rectangle',
        'board.shapeEllipse': 'Ellipse',
        'board.shapeLine': 'Line',
        'board.shapeArrow': 'Arrow',
        'board.shapeTriangle': 'Triangle',
        'board.toolLink': 'Link',
        'board.commonShapes': 'Shapes',
        'board.brushSize': 'Size',
        'board.anchorsHint': 'Link tool: drag from a sticky anchor to another sticky to build a graph; click a link to delete it.',
        'board.clearEdges': 'Clear links',
        'board.edgeDeleteConfirm': 'Delete this link?',
        'board.panHint': 'With the Move tool, drag on empty grid to pan the canvas',
        'board.toolPen': 'Pen',
        'board.toolEraser': 'Eraser',
        'board.clearBg': 'Clear drawings',
        'board.clearNote': 'Clear note drawing',
        'board.linkSticky': 'Link sticky',
        'board.openMd': 'Open md',
        'board.mdBelow': 'Board contents (Markdown)',
        'board.canvasVersion': 'Board v{version}',
        'board.color': 'Colour',
        'board.colorTitle': 'Pick a colour',
        'board.commonColors': 'Common colours',
        'board.recentColors': 'Recent',
        'board.customColor': 'Custom colour',
        'board.rgb': 'RGB',
        'board.eyedropper': 'Pick from screen',
        'board.eyedropperHint': 'Sample any colour from the screen (Chrome/Edge and other EyeDropper-capable browsers)',
        'board.eyedropperUnsupported': 'This browser does not support screen sampling; use the system picker under Custom colour or type a HEX value.',
        'board.eyedropperInsecure': 'Screen sampling needs https or localhost; this page is not a secure context.',
        'board.eyedropperFailed': 'Colour picking was cancelled or failed: {error}',
        'board.new': 'New note',
        'board.edit': 'Edit',
        'board.delete': 'Delete',
        'board.save': 'Save',
        'board.cancel': 'Cancel',
        'board.preview': 'Preview',
        'board.editMode': 'Edit',
        'board.titlePlaceholder': 'Note title',
        'board.bodyPlaceholder': 'Write analysis, decisions and progress in Markdown…',
        'board.empty': 'No notes yet. Create one, or let the session call timeback_note.',
        'board.sourceUser': 'Me',
        'board.sourceAgent': 'Session',
        'board.deleteConfirm': 'Delete this note?',
        'board.refresh': 'Refresh',
        'board.saved': 'Note saved',
        'board.deleted': 'Note deleted',
        'board.count': '{count} notes · version v{version}',
        'board.resetSize': 'Default size',
        'board.autosaveHint': 'Clicking outside the dialog saves automatically',
        'board.resizeHint': 'Drag the right edge, bottom edge or bottom-right corner to resize',
        'board.error': 'Notes board failed: {error}',
        'board.agentHint': 'Tip: ask the session to use the timeback_note tool; rewinds roll the board back with the conversation.',
        'guide.boardTitle': 'Notes board',
        'guide.boardDescription': 'Global Markdown notes: write manually or from the session; rewinds roll them back too.',
        'panel.recording': 'Recording',
        'panel.recordThis': 'Select all',
        'panel.recordThisHint': 'Check Select all to record the whole workspace; uncheck folders/files below to record only the selected parts.',
        'panel.recordOff': 'Not recording',
        'panel.recordOn': 'Recording',
        'panel.recordAll': 'Plugin config capture=all records every workspace automatically',
        'panel.recordFixedOff': 'Plugin config capture=off disables automatic capture; manual checkpoints still work',
        'panel.recordDisabledNoGit': 'git is unavailable, so file snapshots cannot be recorded',
        'panel.recordMissing': 'This session has no usable working directory',
        'panel.enabledWorkspaces': 'Workspaces with recording enabled',
        'panel.excludedWorkspaces': 'Subdirectories opted out of recording',
        'panel.restoreThis': 'Restore inherited',
        'panel.disableThis': 'Turn off',
        'panel.workspaceEnabled': 'Recording enabled for this workspace',
        'panel.workspaceDisabled': 'Recording disabled for this workspace',
        'panel.selectAllHint': '只记录勾选的文件夹和文件',
        'panel.workspaceSectionTitle': '工作区文件快照',
        'panel.expandWorkspaceSection': '展开工作区记录设置',
        'panel.collapseWorkspaceSection': '收起工作区记录设置',
        'panel.expandFolder': '展开文件夹',
        'panel.collapseFolder': '收起文件夹',
        'panel.selectedCount': '已选择 {selected} / {total} 项（文件夹包含其内部文件）',
        'panel.selectNothing': '没有选择任何路径，不会创建文件快照',
        'panel.pathsLoading': '正在读取工作区文件…',
        'panel.pathsFailed': '读取工作区文件失败：{error}',
        'panel.selectAllHint': 'Only selected folders/files are recorded',
        'panel.workspaceSectionTitle': 'Workspace file snapshots',
        'panel.expandWorkspaceSection': 'Expand workspace recording settings',
        'panel.collapseWorkspaceSection': 'Collapse workspace recording settings',
        'panel.expandFolder': 'Expand folder',
        'panel.collapseFolder': 'Collapse folder',
        'panel.selectedCount': '{selected} / {total} selected (a folder includes its contents)',
        'panel.selectNothing': 'No paths selected; no file snapshots will be created',
        'panel.pathsLoading': 'Reading workspace files…',
        'panel.pathsFailed': 'Cannot read workspace files: {error}',
        'panel.emptyNotRecording': 'Recording is off for this workspace. Check “Record this workspace and keep file snapshots” above to save checkpoints from later turns.',
        'view.tree': 'Tree',
        'view.list': 'List',
        'tree.legend.turn': 'turn',
        'tree.legend.manual': 'manual',
        'tree.legend.branch': 'branch',
        'tree.legend.current': 'current path',
        'tree.empty': 'No visual nodes yet. Send a message or create a checkpoint and it appears here.',
        'tree.truncated': 'The tree shows the first {count} turns; switch to List for the complete record.',
        'tree.hint': 'Click a node to see its checkpoint actions; lines show which turn a branch came from.',
        'tree.branchStart': 'start',
        'tree.noPrompt': '(no prompt recorded for this turn)',
        'tree.zoomIn': 'Zoom in',
        'tree.zoomOut': 'Zoom out',
        'tree.resetZoom': 'Reset zoom',
        'tree.fit': 'Fit to canvas',
        'tree.fitShort': 'Fit',
        'tree.panHint': 'Drag empty space to pan, wheel to zoom; click a card for details',
        'tree.dragHint': 'Drag cards to arrange them; double-click a card or lane name to jump to that conversation',
        'tree.openHint': 'Double-click to jump to this conversation',
        'tree.branch': 'Branch',
        'tree.branchHint': 'Create a new branch at this checkpoint (files untouched)',
        'tree.resetLayout': 'Reset',
        'tree.resetLayoutHint': 'Clear dragged card positions and restore the automatic layout',
        'tree.prune': 'Delete after',
        'tree.pruneHint': 'Delete the conversation after this node (truncated branch + archived old sessions)',
        'tree.expandHint': 'Expand/collapse the canvas height',
        'tree.autoPanOn': 'Edge pan',
        'tree.autoPanOff': 'Edge pan (off)',
        'tree.autoPanHint': 'Auto-pan the canvas while dragging a card near an edge; turn it off here',
        'tree.panSpeedSlow': 'Slow',
        'tree.panSpeedNormal': 'Normal',
        'tree.panSpeedFast': 'Fast',
        'tree.panSpeedHint': 'Click to cycle the edge auto-pan speed (slow 45 / normal 90 / fast 170 px/s)',
        'panel.confirmPrune': 'Delete every conversation turn after “{who}”?\n\nA truncated branch up to this node (keeping the original conversation name, files restored) replaces the session, then the old session and branches forked after it are archived. DSH session logs are append-only, so deletion is implemented as archival (recoverable from the sidebar archive list).\n\nIf this is already the last node of the branch the operation is refused.\n\nContinue?',
        'panel.donePrune': 'Deleted the conversation after this node',
        'panel.pruneOld': 'Delete the old session tail',
        'panel.pruneArchived': '{count} old session(s) archived',
        'panel.pruneFailed': '{count} old session(s) could not be archived (possibly running)',
        'panel.pruneIgnoredMoved': 'Moved {count} ignored file(s) created after the cut to the timeback recovery area',
        'panel.pruneIgnoredSkipped': '{count} ignored file(s) created after the cut were not moved (count/size limit)',
        'panel.staleBuild': 'The plugin was updated (page runs {client}, server serves {server}). Refresh the page to load it.',
        'panel.reloadPage': 'Reload now',


        'detail.title': 'Checkpoint details',
        'detail.empty': 'Click a node in the tree to see its rewind actions.',
        'detail.turn': 'Turn {turn}',
        'detail.start': 'Branch start',
        'detail.manual': 'Manual checkpoint',
        'detail.before': 'Before turn',
        'detail.after': 'After turn',
        'detail.safety': 'Pre-rewind safety snapshot',
        'detail.noSnapshot': 'No file snapshot',
        'detail.beforeHint': 'A “before turn” node can restore files only; use the “after turn” node of the same turn to branch.',
        'detail.notCurrent': 'Only available on the session on screen',
        'detail.running': 'The session is running; wait for this turn',

        'menu.enable': 'Timeback: record this workspace',
        'menu.disable': 'Timeback: stop recording this workspace',
        'menu.stateOn': 'Timeback recording: on',
        'menu.stateOff': 'Timeback recording: off',
        'menu.notifyOn': 'File recording enabled for this workspace',
        'menu.notifyOff': 'File recording disabled for this workspace',
        'menu.failure': 'Could not change Timeback recording',
        'menu.unavailable': 'Timeback state unavailable',
        'hero.record': 'Timeback recording',
        'hero.recordHint': 'Keep file snapshots for this workspace (workspace-wide, shared by every session)',
        'hero.recordAll': 'Plugin config already records every workspace',
        'hero.recordOff': 'Plugin config disables automatic recording',
        'hero.recordError': 'Recording state unavailable: {error}',
      },
    }

    /* ---------------------------------------------------------------- */
    /* styles                                                            */
    /* ---------------------------------------------------------------- */

    const CSS = `
.tb-panel{display:flex;flex-direction:column;height:100%;min-height:100%;width:100%;font-size:12.5px;color:var(--dsw-alias-label-primary,#e6e6e6);background:var(--dsw-alias-bg-base,#16181d)}
.tb-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));flex-wrap:wrap}
.tb-title{font-weight:600;font-size:13.5px;white-space:nowrap}
.tb-muted{color:var(--dsw-alias-label-secondary,#9aa0a6)}
.tb-small{font-size:11px}
.tb-chip{display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);white-space:nowrap}
.tb-chip.ok{color:var(--dsw-alias-state-success-primary,#3ecf8e);border-color:var(--dsw-alias-state-success-primary,rgba(62,207,142,.45))}
.tb-chip.warn{color:var(--dsw-alias-state-warning-primary,#f0b23e);border-color:var(--dsw-alias-state-warning-primary,rgba(240,178,62,.45))}
.tb-chip.run{color:var(--dsw-alias-label-secondary,#9aa0a6);border-style:dashed}
.tb-btn{appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.04));color:var(--dsw-alias-label-primary,#e6e6e6);border-radius:6px;padding:4px 9px;font-size:12px;cursor:pointer;line-height:1.4}
.tb-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1))}
.tb-btn:disabled{opacity:.5;cursor:default}
.tb-btn.primary{border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff)}
.tb-btn.on{border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff)}
.tb-btn.danger{border-color:var(--dsw-alias-state-warning-primary,rgba(240,178,62,.5));color:var(--dsw-alias-state-warning-primary,#f0b23e)}
.tb-body{flex:1;min-height:120px;overflow:auto;padding:10px 12px 28px;display:flex;flex-direction:column;gap:8px}
.tb-ws-select{display:flex;flex-direction:column;gap:5px;margin:3px 0 4px}
.tb-ws-master{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-ws-count{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.tb-ws-tree{max-height:230px;overflow:auto;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:6px;padding:3px;background:var(--dsw-alias-bg-base,#16181d)}
.tb-ws-node{display:flex;align-items:center;gap:5px;padding:2px 5px;border-radius:4px;font-size:11.5px;color:var(--dsw-alias-label-primary,#e6e6e6);cursor:pointer;white-space:nowrap;user-select:none}
.tb-ws-node:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.07))}
.tb-ws-node.disabled{opacity:.45;cursor:not-allowed}
.tb-ws-node .tb-ws-folder{opacity:.85}
.tb-ws-caret{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);width:14px;height:16px;padding:0;font-size:10px;line-height:1;cursor:pointer;flex:0 0 auto}
.tb-ws-caret:hover{color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-ws-caret-space{width:14px;flex:0 0 auto}
.tb-ws-name{cursor:default}
.tb-ws-node.dir .tb-ws-name{cursor:pointer}
.tb-constraints{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:9px;padding:8px 10px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02));display:flex;flex-direction:column;gap:6px}
.tb-constraints-head{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.tb-constraint-list{display:flex;flex-direction:column;gap:4px;max-height:190px;overflow:auto}
.tb-constraint-row{display:flex;align-items:flex-start;gap:6px;padding:4px 6px;border-radius:6px;background:var(--dsw-alias-bg-base,rgba(0,0,0,.14));border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.08))}
.tb-constraint-index{color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:11px;flex:0 0 auto;padding-top:1px}
.tb-constraint-text{flex:1;min-width:0;font-size:11.5px;line-height:1.5;white-space:pre-wrap;word-break:break-word;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.tb-constraint-actions{display:flex;gap:3px;flex:0 0 auto}
.tb-constraint-actions .tb-btn{padding:2px 6px;font-size:11px}
.tb-constraints-empty{opacity:.75}
.tb-constraint-dialog{width:min(620px,92vw);height:auto;min-height:0;display:flex;flex-direction:column;gap:8px}
.tb-constraint-dialog textarea{min-height:120px}
.tb-ws{}
.tb-ws{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:9px;padding:8px 10px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03));display:flex;flex-direction:column;gap:6px}
.tb-ws-row{display:flex;align-items:flex-start;gap:8px;cursor:pointer}
.tb-ws-row.disabled{cursor:default;opacity:.65}
.tb-ws-row input{margin:3px 0 0;flex:none;accent-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-ws-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.tb-ws-title{font-weight:600;font-size:12.5px}
.tb-ws-path{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.tb-ws-hint{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);line-height:1.5}
.tb-ws-list{display:flex;flex-direction:column;gap:4px;border-top:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.08));padding-top:6px}
.tb-ws-item{display:flex;align-items:center;gap:6px;font-size:11.5px}
.tb-ws-item .tb-ws-path{flex:1}
.tb-note{margin:0;padding:7px 9px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:11px;line-height:1.5}
.tb-feedback{position:relative;padding:7px 9px;border-radius:7px;font-size:11.5px;line-height:1.55;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));background:var(--dsw-alias-bg-layer-1,rgba(28,32,40,.96));display:flex;flex-direction:column;gap:6px}
.tb-feedback.ok{color:var(--dsw-alias-state-success-primary,#3ecf8e);border-color:var(--dsw-alias-state-success-primary,rgba(62,207,142,.4))}
.tb-feedback.warn{color:var(--dsw-alias-state-warning-primary,#f0b23e);border-color:var(--dsw-alias-state-warning-primary,rgba(240,178,62,.45))}
.tb-feedback.err{color:var(--dsw-alias-state-error-primary,#ff7a59);border-color:var(--dsw-alias-state-error-primary,rgba(255,122,89,.45))}
.tb-feedback .tb-actions{display:flex;gap:6px;flex-wrap:wrap}
.tb-session{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:9px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03));overflow:hidden}
.tb-session.current{border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);box-shadow:0 0 0 1px rgba(65,118,230,.2)}
.tb-session-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.08))}
.tb-session-title{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:240px}
.tb-turn{display:flex;flex-direction:column;gap:4px;padding:7px 10px;border-top:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.06))}
.tb-turn:first-child{border-top:0}
.tb-turn-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tb-turn-label{font-weight:600;font-size:12px;white-space:nowrap}
.tb-prompt{color:var(--dsw-alias-label-secondary,#9aa0a6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;font-size:11.5px}
.tb-delta{display:inline-flex;gap:5px;font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);flex-wrap:wrap}
.tb-delta .add{color:var(--dsw-alias-state-success-primary,#3ecf8e)}.tb-delta .mod{color:var(--dsw-alias-state-warning-primary,#f0b23e)}.tb-delta .del{color:var(--dsw-alias-state-error-primary,#ff7a59)}
.tb-actions{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}
.tb-viewtabs{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.tb-viewtab{appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);border-radius:6px;padding:3px 8px;font-size:11.5px;cursor:pointer;line-height:1.4}
.tb-viewtab.on{background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.08));color:var(--dsw-alias-label-primary,#e6e6e6);border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-canvas{position:relative;overflow:hidden;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:12px;background:radial-gradient(circle at 1px 1px, var(--dsw-alias-border-l2,rgba(255,255,255,.10)) 1px, transparent 0) 0 0/22px 22px, var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02));height:clamp(320px,66vh,720px);min-height:240px;cursor:grab;touch-action:none;user-select:none}
.tb-canvas.expanded{height:min(88vh,1100px);min-height:420px}
.tb-canvas:active{cursor:grabbing}
.tb-canvas-toolbar{position:absolute;top:8px;right:8px;z-index:3;display:flex;gap:4px;align-items:center;background:var(--dsw-alias-bg-layer-2,rgba(24,28,36,.85));border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:8px;padding:3px;backdrop-filter:blur(4px)}
.tb-canvas-btn{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);border-radius:6px;min-width:22px;height:22px;padding:0 6px;font-size:11.5px;cursor:pointer;line-height:1}
.tb-canvas-btn.off{opacity:.5}
.tb-canvas-hint{font-size:10.5px;line-height:20px;color:var(--dsw-alias-label-tertiary,#8a919c);margin-left:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:300px}
.tb-canvas-btn.on{color:var(--dsw-alias-state-success-primary,#3ecf8e)}
.tb-canvas-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1));color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-world{position:absolute;left:0;top:0;transform-origin:0 0}
.tb-tree-doodles{position:absolute;left:0;top:0;overflow:visible;z-index:50}
.tb-tree-doodles polyline,.tb-tree-doodles path{fill:none;stroke-linecap:round;stroke-linejoin:round}
.tb-world-links{position:absolute;left:0;top:0;pointer-events:none;overflow:visible}
.tb-link{fill:none;stroke-width:1.6;opacity:.55}
.tb-link.fork{stroke-width:2;opacity:.75}
.tb-link.current{stroke-width:2.6;opacity:1;filter:drop-shadow(0 0 3px currentColor)}
.tb-lane-label{position:absolute;transform:translateY(-50%);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10.5px;line-height:16px;border:1px solid;border-radius:999px;padding:0 8px;background:var(--dsw-alias-bg-base,#16181d);color:var(--dsw-alias-label-secondary,#9aa0a6);opacity:.85}
.tb-lane-label.current{opacity:1;font-weight:600}
.tb-card{position:absolute;width:246px;height:116px;animation:tb-card-fade .15s ease-out;box-sizing:border-box;border-radius:12px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));background:var(--dsw-alias-bg-layer-2,rgba(28,32,40,.96));box-shadow:0 2px 8px rgba(0,0,0,.18);padding:8px 10px;display:flex;flex-direction:column;gap:5px;cursor:pointer;overflow:hidden;transition:box-shadow .12s, border-color .12s, transform .12s;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.tb-card:before{content:"";position:absolute;left:0;top:0;bottom:0;width:3px;background:var(--tb-color,#4d7cfe);opacity:.55;border-radius:12px 0 0 12px}
.tb-card:hover{transform:translateY(-1px);box-shadow:0 6px 16px rgba(0,0,0,.26)}
.tb-folder-slot{position:absolute;z-index:0;border:2px dashed var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);border-radius:14px;background:color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6) 10%, transparent);display:flex;align-items:center;justify-content:center;pointer-events:none;animation:tb-slot-in .16s ease-out}
.tb-folder-slot span{font-size:10.5px;color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff);background:var(--dsw-alias-bg-base,#16181d);border-radius:999px;padding:2px 8px;white-space:nowrap}
.tb-card.tb-drop-target{z-index:2;transform:scale(.9);opacity:.42;filter:blur(.8px);border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6) 45%, transparent)}
.tb-card.tb-folding{z-index:3;transform:scale(.42);opacity:0;filter:blur(1.4px);transition:transform .22s cubic-bezier(.4,0,.6,1),opacity .22s ease,filter .22s ease}
.tb-card.folder{animation:tb-folder-pop .24s cubic-bezier(.2,.9,.25,1.25)}
.tb-card.folder .tb-folder-member{animation:tb-folder-member-in .22s ease-out both}
@keyframes tb-slot-in{from{opacity:0;transform:scale(.94)}to{opacity:1;transform:scale(1)}}
@keyframes tb-folder-pop{from{opacity:0;transform:scale(.72);filter:blur(1px)}to{opacity:1;transform:scale(1);filter:blur(0)}}
@keyframes tb-folder-member-in{from{opacity:0;transform:translateX(-4px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion: reduce){.tb-folder-slot,.tb-card.folder,.tb-card.folder .tb-folder-member{animation:none}.tb-card.tb-folding{transition:none}}
.tb-card.onpath{border-color:color-mix(in srgb, var(--tb-color,#4d7cfe) 55%, transparent)}
.tb-card.current{border-color:var(--tb-color,#4d7cfe);box-shadow:0 0 0 2px color-mix(in srgb, var(--tb-color,#4d7cfe) 32%, transparent), 0 6px 16px rgba(0,0,0,.24)}
.tb-card.selected{border-color:var(--tb-color,#4d7cfe);box-shadow:0 0 0 3px color-mix(in srgb, var(--tb-color,#4d7cfe) 42%, transparent), 0 8px 20px rgba(0,0,0,.3)}
.tb-card-head{display:flex;align-items:center;gap:6px;min-height:18px}
.tb-card-branch{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:96px;line-height:16px}
.tb-card-badge{font-size:11px;font-weight:700;line-height:16px;border-radius:999px;padding:0 7px;color:var(--tb-color,#4d7cfe);border:1px solid color-mix(in srgb, var(--tb-color,#4d7cfe) 55%, transparent);background:color-mix(in srgb, var(--tb-color,#4d7cfe) 12%, transparent);white-space:nowrap}
.tb-card-spacer{flex:1}
.tb-card-time{font-size:10px;color:var(--dsw-alias-label-tertiary,#8a919c);white-space:nowrap}
.tb-card-dot{width:7px;height:7px;border-radius:50%;background:var(--tb-color,#4d7cfe);box-shadow:0 0 0 3px color-mix(in srgb, var(--tb-color,#4d7cfe) 25%, transparent)}
.tb-card-prompt{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary,#9aa0a6);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;flex:1;word-break:break-word}
.tb-card-foot{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:10px;min-height:16px}
.tb-card-chip{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:4px;padding:0 4px;line-height:14px;color:var(--dsw-alias-label-tertiary,#8a919c)}
.tb-card-chip.manual{border-style:dashed}
.tb-card-chip.warn{color:var(--dsw-alias-state-warning-primary,#f0b23e);border-color:currentColor}
.tb-card-action{margin-left:auto;appearance:none;border:1px solid color-mix(in srgb, var(--tb-color,#4d7cfe) 45%, transparent);background:color-mix(in srgb, var(--tb-color,#4d7cfe) 12%, transparent);color:var(--tb-color,#4d7cfe);border-radius:4px;padding:0 5px;line-height:15px;font-size:10px;cursor:pointer;white-space:nowrap}
.tb-card-action:hover{background:color-mix(in srgb, var(--tb-color,#4d7cfe) 24%, transparent)}
.tb-card.folder{border-style:dashed;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.05))}
.tb-card.folder:not(.expanded){height:172px}
.tb-card.folder>.tb-card-head,.tb-card.folder>.tb-card-prompt,.tb-card.folder>.tb-card-foot{flex:0 0 auto}
.tb-card.folder:not(.expanded)>.tb-folder-members{flex:1;min-height:0}
.tb-card.folder.expanded{width:370px;height:auto;min-height:116px;max-height:460px;z-index:6;overflow:auto;cursor:grab;background:var(--dsw-alias-bg-layer-2,rgba(28,32,40,.98))}
.tb-folder-expanded{display:flex;flex-direction:column;gap:3px;overflow:auto;min-height:0}
.tb-folder-hint{font-size:10px;line-height:1.4;color:var(--dsw-alias-label-tertiary,#8a919c);margin-bottom:1px}
.tb-folder-row{display:flex;gap:7px;align-items:flex-start;padding:3px 6px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:5px;background:var(--dsw-alias-bg-base,rgba(0,0,0,.18));cursor:grab;touch-action:none}
.tb-folder-row:hover{border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-folder-row:active{cursor:grabbing}
.tb-folder-row-label{flex:0 0 auto;font-size:10.5px;font-weight:600;color:var(--dsw-alias-label-primary,#e6e6e6);line-height:1.45}
.tb-folder-row-prompt{flex:1;min-width:0;font-size:10.5px;line-height:1.45;color:var(--dsw-alias-label-secondary,#9aa0a6);white-space:normal;word-break:break-word}
.tb-folder-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700}
.tb-folder-name-input{flex:1;min-width:0;box-sizing:border-box;background:var(--dsw-alias-bg-base,#16181d);color:var(--dsw-alias-label-primary,#e6e6e6);border:1px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);border-radius:4px;padding:1px 5px;font:inherit;outline:none}
.tb-folder-rename{appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);border-radius:4px;padding:0 5px;line-height:15px;font-size:10px;cursor:pointer;flex:0 0 auto}
.tb-folder-rename:hover{color:var(--dsw-alias-label-primary,#e6e6e6);border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-folder-ghost{position:fixed;z-index:10000;pointer-events:none;max-width:320px;padding:5px 8px;border-radius:8px;border:1px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);background:var(--dsw-alias-bg-layer-2,rgba(28,32,40,.98));box-shadow:0 10px 26px rgba(0,0,0,.4);display:flex;gap:6px;font-size:11px}
.tb-folder-ghost-label{font-weight:700;color:var(--dsw-alias-label-primary,#e6e6e6);white-space:nowrap}
.tb-folder-ghost-prompt{color:var(--dsw-alias-label-secondary,#9aa0a6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tb-folder-ghost.dropping{animation:tb-ghost-drop .2s ease-in forwards}
@keyframes tb-card-fade{from{opacity:0}to{opacity:1}}
@keyframes tb-ghost-drop{to{opacity:0;transform:scale(.18) translateY(2px);filter:blur(1px)}}
.tb-folder-members{display:flex;flex-direction:column;gap:2px;overflow:hidden;flex:1;min-height:0}
.tb-folder-member{font-size:10.5px;line-height:1.35;color:var(--dsw-alias-label-secondary,#9aa0a6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:4px;padding:1px 4px;background:var(--dsw-alias-bg-base,rgba(0,0,0,.18))}
.tb-card-action.danger{border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary,#ff7a59) 55%, transparent);background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#ff7a59) 10%, transparent);color:var(--dsw-alias-state-error-primary,#ff7a59)}
.tb-card-action.danger:hover{background:color-mix(in srgb, var(--dsw-alias-state-error-primary,#ff7a59) 22%, transparent)}
.tb-card:active{cursor:grabbing}
.tb-card-note{font-size:11px;line-height:1.35;color:var(--dsw-alias-label-primary,#d7dbe2);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;word-break:break-word;border-left:2px solid color-mix(in srgb, var(--tb-color,#4d7cfe) 65%, transparent);padding-left:6px}
.tb-card-prompt.withnote{-webkit-line-clamp:1;font-size:11px}
.tb-card-rewind{margin-left:auto;appearance:none;border:1px solid color-mix(in srgb, var(--tb-color,#4d7cfe) 55%, transparent);background:color-mix(in srgb, var(--tb-color,#4d7cfe) 14%, transparent);color:var(--tb-color,#4d7cfe);border-radius:4px;padding:0 5px;line-height:15px;font-size:10px;cursor:pointer;white-space:nowrap}
.tb-card-editnote{margin-left:auto;appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.05));color:var(--dsw-alias-label-secondary,#9aa0a6);border-radius:4px;padding:0 5px;line-height:15px;font-size:10px;cursor:pointer;white-space:nowrap}
.tb-card-editnote:hover{color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-card-editnote.has{color:var(--tb-color,#4d7cfe);border-color:color-mix(in srgb, var(--tb-color,#4d7cfe) 50%, transparent)}
.tb-overlay{position:fixed;top:var(--dsh-frame-overlay-top,0px);right:0;bottom:0;left:0;z-index:60;background:rgba(0,0,0,.35);display:flex;justify-content:flex-end;align-items:stretch}
.tb-overlay.center{justify-content:center;align-items:center;padding:16px}
.tb-board-dialog.tb-branch-dialog{width:min(470px,92vw);height:auto;min-height:0;display:flex;flex-direction:column;gap:8px}
.tb-board-dialog.tb-branch-dialog input{font-family:inherit;font-size:13px}
.tb-branch-message{white-space:pre-wrap;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-primary,#e6e6e6);background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.05));border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:7px;padding:7px 9px;max-height:180px;overflow:auto}
.tb-note-dialog.tb-chat-dialog{width:min(640px,94vw);height:100%;display:flex;flex-direction:column;gap:8px}
.tb-note-dialog.tb-chat-dialog .tb-chat-composer textarea{min-height:64px;max-height:180px;font-family:inherit}
.tb-chat-messages{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding:2px 2px 4px}
.tb-chat-msg{border-radius:8px;padding:7px 9px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));background:var(--dsw-alias-bg-base,#1b1d22)}
.tb-chat-msg.user{background:rgba(77,124,254,.13);border-color:rgba(77,124,254,.4)}
.tb-chat-msg.assistant{background:rgba(62,207,142,.1);border-color:rgba(62,207,142,.3)}
.tb-chat-role{font-size:10px;font-weight:700;opacity:.65;margin-bottom:4px}
.tb-chat-text{white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.55}
.tb-chat-composer{display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));padding-top:8px}
.tb-chat-composer textarea{box-sizing:border-box;width:100%;min-height:64px;max-height:180px;resize:vertical;background:var(--dsw-alias-bg-base,#16181d);color:var(--dsw-alias-label-primary,#e6e6e6);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:6px;padding:7px 8px;font:inherit;font-size:13px;line-height:1.5;outline:none}
.tb-chat-composer textarea:focus{border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff)}
.tb-chat-actions{display:flex;align-items:center;gap:8px}
.tb-note-dialog{width:min(520px,92vw);height:100%;background:var(--dsw-alias-bg-base,#16181d);border-left:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));padding:12px;display:flex;flex-direction:column;gap:8px;overflow:auto;box-shadow:-8px 0 24px rgba(0,0,0,.28)}
.tb-note-dialog textarea,.tb-board-dialog textarea,.tb-board-dialog input{width:100%;box-sizing:border-box;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.04));color:var(--dsw-alias-label-primary,#e6e6e6);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:7px;padding:7px 9px;font-size:12px;line-height:1.5;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;resize:vertical}
.tb-note-dialog textarea{min-height:180px}
.tb-note-actions{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;margin-top:auto}
.tb-board-dialog{box-sizing:border-box;position:relative;min-width:340px;min-height:260px;background:var(--dsw-alias-bg-layer-2,rgba(28,32,40,.98));border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:8px;max-width:94vw;max-height:90vh;overflow:auto;box-shadow:0 18px 48px rgba(0,0,0,.38)}
.tb-board-dialog textarea{min-height:120px;flex:1;resize:none}
.tb-board-dialog .tb-md{flex:1;min-height:120px;overflow:auto;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:7px;padding:8px 10px}
.tb-resize-handle{position:absolute;z-index:6;background:transparent}
.tb-resize-handle.e{top:10px;right:0;bottom:10px;width:8px;cursor:ew-resize}
.tb-resize-handle.s{left:10px;right:10px;bottom:0;height:8px;cursor:ns-resize}
.tb-resize-handle.se{right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize}
.tb-resize-handle.se:after{content:"";position:absolute;right:3px;bottom:3px;width:8px;height:8px;border-right:2px solid var(--dsw-alias-label-secondary,#9aa0a6);border-bottom:2px solid var(--dsw-alias-label-secondary,#9aa0a6);opacity:.55}
.tb-board-testid{display:none}
.tb-board-toast{position:absolute;top:88px;left:50%;transform:translateX(-50%);z-index:60;max-width:min(520px,86vw);padding:8px 14px;border-radius:999px;background:#f7f3e8;color:#3a3326;border:1px solid rgba(0,0,0,.12);box-shadow:0 8px 22px rgba(0,0,0,.28);font-size:12px;line-height:1.45;text-align:center;pointer-events:none}
.tb-board-toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 12px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.08))}
.tb-tool{appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);border-radius:6px;padding:3px 8px;font-size:11.5px;cursor:pointer;line-height:1.4}
.tb-shape-wrap{position:relative;display:inline-flex}
.tb-shape-menu{position:absolute;top:calc(100% + 4px);left:0;z-index:40;display:flex;flex-direction:column;gap:2px;min-width:148px;padding:4px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:var(--dsw-alias-bg-layer-2,rgba(24,28,36,.98));box-shadow:0 10px 24px rgba(0,0,0,.35)}
.tb-shape-menu button{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-primary,#e6e6e6);text-align:left;padding:5px 8px;border-radius:5px;font-size:11.5px;cursor:pointer;white-space:nowrap}
.tb-shape-menu button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1))}
.tb-size-range{width:82px;accent-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-tool.on{color:var(--dsw-alias-label-primary,#e6e6e6);border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.08))}
.tb-color-wrap{position:relative;display:inline-flex}
.tb-color-btn{width:26px;height:22px;border-radius:6px;border:2px solid var(--dsw-alias-border-l2,rgba(255,255,255,.3));cursor:pointer;padding:0;box-shadow:inset 0 0 0 1px rgba(0,0,0,.25)}
.tb-color-panel{position:absolute;top:calc(100% + 4px);left:0;z-index:45;width:248px;padding:8px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:var(--dsw-alias-bg-layer-2,rgba(24,28,36,.99));box-shadow:0 12px 30px rgba(0,0,0,.4);display:flex;flex-direction:column;gap:7px}
.tb-color-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.tb-color-label{font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa0a6);min-width:56px}
.tb-color-grid{display:grid;grid-template-columns:repeat(8,1fr);gap:4px}
.tb-color-grid button{width:100%;aspect-ratio:1;border-radius:4px;border:1px solid rgba(255,255,255,.22);cursor:pointer;padding:0}
.tb-rgb-row{display:flex;align-items:center;gap:4px;font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.tb-rgb-row input[type=range]{flex:1;min-width:40px;accent-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-hex-row{display:flex;align-items:center;gap:5px}
.tb-hex-row input[type=text]{flex:1;min-width:0;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.05));color:var(--dsw-alias-label-primary,#e6e6e6);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:5px;padding:3px 6px;font-size:11px;font-family:ui-monospace,monospace}
.tb-swatch{width:18px;height:18px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0}
.tb-swatch.on{border-color:var(--dsw-alias-label-primary,#e6e6e6);box-shadow:0 0 0 2px rgba(0,0,0,.3)}
.tb-board-canvas{position:relative;touch-action:none;flex:1;min-height:240px;overflow:auto;scrollbar-gutter:stable;overscroll-behavior:contain;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));background:var(--dsw-alias-bg-base,#16181d);cursor:crosshair}
.tb-board-canvas.select{cursor:grab}
.tb-board-canvas.draw,.tb-board-canvas.draw .tb-sticky{cursor:crosshair}
.tb-board-canvas.link,.tb-board-canvas.link .tb-sticky{cursor:crosshair}
.tb-anchor{position:absolute;width:9px;height:9px;border-radius:50%;background:var(--dsw-alias-bg-base,#16181d);border:2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);z-index:7;display:none;box-sizing:border-box;transform:translate(-50%,-50%)}
.tb-board-stage.show-anchors .tb-anchor{display:block}
.tb-anchor:hover{background:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-board-edges{position:absolute;left:0;top:0;pointer-events:none;overflow:visible;z-index:1}
.tb-board-edge-path{fill:none;stroke-width:2;opacity:.7;pointer-events:stroke}
.tb-board-edge-path:hover{opacity:1;stroke-width:3}
.tb-board-edge-dot{fill:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);stroke:none}
.tb-board-edge-preview{fill:none;stroke-dasharray:6 5;stroke-width:2;opacity:.7}
.tb-board-canvas.draw .tb-sticky-resize{cursor:nwse-resize}
.tb-board-canvas.select:active{cursor:grabbing}
.tb-board-world{position:relative;flex:none;contain:layout paint}
.tb-board-stage{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform;backface-visibility:hidden;background-color:var(--dsw-alias-bg-base,#16181d);background-image:linear-gradient(to right,var(--dsw-alias-border-l2,rgba(255,255,255,.07)) 1px,transparent 1px),linear-gradient(to bottom,var(--dsw-alias-border-l2,rgba(255,255,255,.07)) 1px,transparent 1px),linear-gradient(to right,var(--dsw-alias-border-l2,rgba(255,255,255,.12)) 1px,transparent 1px),linear-gradient(to bottom,var(--dsw-alias-border-l2,rgba(255,255,255,.12)) 1px,transparent 1px);background-size:22px 22px,22px 22px,110px 110px,110px 110px}
.tb-board-bgdraw{position:absolute;left:0;top:0;pointer-events:none;overflow:visible}
.tb-window-insert{position:relative;display:inline-flex}
.tb-insert-menu{left:0;top:calc(100% + 4px);min-width:180px}
.tb-clear-menu{left:0;top:calc(100% + 4px);min-width:160px}
.tb-clear-menu button:disabled{opacity:.4;cursor:default}
.tb-board-window{position:absolute;display:flex;flex-direction:column;box-sizing:border-box;border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-elevated,#22252b);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.18));box-shadow:0 8px 24px rgba(0,0,0,.3);color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-board-window.selected{outline:2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff);outline-offset:1px}
.tb-board-window-head{display:flex;align-items:center;gap:6px;padding:4px 6px;background:rgba(255,255,255,.05);cursor:grab;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));flex:0 0 auto;user-select:none}
.tb-board-window-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;font-weight:600}
.tb-board-window-actions{display:flex;gap:2px}
.tb-board-window-actions button{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#c9ced6);border-radius:3px;font-size:10px;line-height:15px;padding:0 4px;cursor:pointer}
.tb-board-window-actions button:hover{background:rgba(255,255,255,.12);color:#fff}
.tb-board-window-body{flex:1;min-height:0;overflow:auto;position:relative}
.tb-board-window-body table{border-collapse:collapse;width:100%;background:rgba(255,255,255,.02);font-size:12px;color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-board-window-body th,.tb-board-window-body td{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));padding:4px 6px;text-align:left;vertical-align:top;white-space:pre-wrap;word-break:break-word;min-width:48px}
.tb-board-window-body th{background:rgba(255,255,255,.07);font-weight:600;position:sticky;top:0;z-index:1}
.tb-board-window-body img{display:block;width:100%;height:100%;object-fit:contain;background:rgba(0,0,0,.14)}
.tb-board-window-resize{position:absolute;right:0;bottom:0;width:14px;height:14px;cursor:nwse-resize;z-index:5;opacity:.55;background:linear-gradient(135deg,transparent 45%,rgba(255,255,255,.55) 45%,rgba(255,255,255,.55) 55%,transparent 55%)}
.tb-window-editor-dialog{width:min(760px,94vw);height:auto;max-height:92vh;display:flex;flex-direction:column;gap:8px}
.tb-window-editor-dialog .tb-text-input{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px}
.tb-window-editor-body{display:flex;flex-direction:column;gap:6px;min-height:0}
.tb-table-editor-preview{max-height:150px;overflow:auto;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:6px;background:rgba(255,255,255,.02)}
.tb-table-editor-preview table{border-collapse:collapse;width:100%;font-size:12px}
.tb-table-editor-preview td{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));padding:3px 5px;white-space:pre-wrap}
.tb-table-editor-preview img{display:block;max-width:100%;max-height:140px;object-fit:contain;margin:auto}
.tb-board-text{position:absolute;box-sizing:border-box;padding:5px 7px;border-radius:6px;line-height:1.45;white-space:pre-wrap;word-break:break-word;cursor:grab;user-select:none;border:1px solid transparent;text-shadow:0 1px 0 rgba(0,0,0,.12)}
.tb-board-text:hover{border-color:rgba(122,162,255,.5)}
.tb-board-text.selected{outline:2px dashed var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff);outline-offset:2px}
.tb-board-text:active{cursor:grabbing}
.tb-board-text-content{white-space:pre-wrap;word-break:break-word;pointer-events:none}
.tb-board-text-actions{position:absolute;right:-1px;top:-24px;display:none;gap:2px;padding:1px;border-radius:5px;background:var(--dsw-alias-bg-elevated,#2a2d34);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));z-index:4}
.tb-board-text:hover .tb-board-text-actions,.tb-board-text.selected .tb-board-text-actions{display:flex}
.tb-board-text-actions button{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary,#c9ced6);border-radius:3px;font-size:11px;line-height:16px;padding:0 4px;cursor:pointer}
.tb-board-text-actions button:hover{background:rgba(255,255,255,.12);color:#fff}
.tb-text-dialog{width:min(700px,94vw);height:auto;max-height:90vh;display:flex;flex-direction:column;gap:8px}
.tb-text-input{box-sizing:border-box;width:100%;min-height:110px;resize:vertical;background:var(--dsw-alias-bg-base,#16181d);color:var(--dsw-alias-label-primary,#e6e6e6);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:6px;padding:8px;font:inherit;font-size:14px;line-height:1.55;outline:none}
.tb-board-dialog .tb-text-input{font-family:inherit;font-size:13px;line-height:1.55}
.tb-board-dialog input{font-family:inherit;font-size:13px}
.tb-text-input:focus{border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff)}
.tb-text-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.tb-text-swatches{display:flex;gap:4px;flex-wrap:wrap}
.tb-text-swatch{width:24px;height:24px;border-radius:5px;border:2px solid transparent;box-shadow:inset 0 0 0 1px rgba(0,0,0,.2);cursor:pointer;padding:0}
.tb-text-swatch.on{border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff)}
.tb-text-preview{flex:1;min-height:64px;max-height:140px;overflow:auto;padding:8px;border:1px dashed var(--dsw-alias-border-l2,rgba(255,255,255,.2));border-radius:6px;background:var(--dsw-alias-bg-base,#16181d);white-space:pre-wrap;word-break:break-word}
.tb-sticky{position:absolute;width:232px;height:176px;min-width:160px;min-height:120px;box-sizing:border-box;border-radius:5px;padding:8px 9px;display:flex;flex-direction:column;gap:5px;color:#2a2418;box-shadow:0 6px 16px rgba(0,0,0,.28);border:1px solid rgba(0,0,0,.18);overflow:hidden;cursor:grab;user-select:none}
.tb-sticky:active{cursor:grabbing}
.tb-sticky.selected{outline:2px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);outline-offset:1px}
.tb-sticky.link{border-style:dashed;cursor:pointer}
.tb-sticky-head{display:flex;align-items:center;gap:5px;font-size:12px;font-weight:700;line-height:1.3}
.tb-sticky-title{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tb-sticky-actions{display:flex;gap:3px;opacity:.65}
.tb-sticky-actions button{appearance:none;border:0;background:rgba(0,0,0,.08);border-radius:4px;font-size:10px;line-height:16px;padding:0 4px;cursor:pointer;color:#2a2418}
.tb-sticky-actions button:hover{background:rgba(0,0,0,.16)}
.tb-sticky-body{flex:1;min-height:0;overflow:hidden;font-size:11px;line-height:1.45;color:#3a3326;word-break:break-word;position:relative;z-index:2;pointer-events:none;display:flex;flex-direction:column;gap:4px}
.tb-sticky-md{flex:1;min-height:0;overflow:hidden;color:#2a2418;font-size:11.5px;line-height:1.42;word-break:break-word}
.tb-sticky-md>*:first-child{margin-top:0}
.tb-sticky-md>*:last-child{margin-bottom:0}
.tb-sticky-md h1,.tb-sticky-md h2,.tb-sticky-md h3,.tb-sticky-md h4,.tb-sticky-md h5,.tb-sticky-md h6{margin:3px 0 1px;line-height:1.25;font-weight:700}
.tb-sticky-md h1{font-size:16px}.tb-sticky-md h2{font-size:14px}.tb-sticky-md h3{font-size:12.5px}.tb-sticky-md h4,.tb-sticky-md h5,.tb-sticky-md h6{font-size:11.5px}
.tb-sticky-md p{margin:2px 0}
.tb-sticky-md ul,.tb-sticky-md ol{margin:2px 0;padding-left:16px}
.tb-sticky-md li{margin:1px 0}
.tb-sticky-md blockquote{margin:2px 0;padding-left:6px;border-left:2px solid rgba(0,0,0,.25);opacity:.8}
.tb-sticky-md code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:rgba(0,0,0,.08);border-radius:3px;padding:0 2px;font-size:10.5px}
.tb-sticky-md pre{margin:3px 0;padding:4px 6px;background:rgba(0,0,0,.1);border-radius:4px;font-size:10px;line-height:1.35;overflow:hidden;white-space:pre-wrap}
.tb-sticky-md a{color:#1c4d8f;text-decoration:underline}
.tb-sticky-md hr{border:0;border-top:1px solid rgba(0,0,0,.2);margin:4px 0}
.tb-sticky.tb-doc{background:#ffffff;color:#2a2418;box-shadow:0 8px 24px rgba(0,0,0,.32);border-color:rgba(0,0,0,.22)}
.tb-sticky.tb-doc .tb-sticky-head{flex:0 0 auto;cursor:grab}
.tb-doc-body{flex:1;min-height:0;overflow:auto;pointer-events:auto;user-select:text;cursor:text;color:#2a2418;background:#ffffff;border-radius:0 0 4px 4px;padding:2px 2px 4px}
.tb-doc-body .tb-md{font-size:13px;line-height:1.6;color:#2a2418}
.tb-doc-body .tb-md h1{font-size:21px}.tb-doc-body .tb-md h2{font-size:18px}.tb-doc-body .tb-md h3{font-size:16px}.tb-doc-body .tb-md h4{font-size:14px}
.tb-doc-body .tb-md pre{background:rgba(0,0,0,.07);color:#2a2418}
.tb-doc-body .tb-md code{background:rgba(0,0,0,.08)}
.tb-sticky-linkline{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#1c4d8f;text-decoration:underline;cursor:pointer;background:rgba(255,255,255,.35);border-radius:5px;padding:6px 8px;pointer-events:auto;flex:0 0 auto}
.tb-sticky-src{font-size:9.5px;font-weight:600;opacity:.6;white-space:nowrap}
.tb-sticky-draw{position:absolute;inset:0;pointer-events:none;z-index:3}
.tb-sticky-head{position:relative;z-index:4}
.tb-sticky-resize{position:absolute;right:0;bottom:0;width:16px;height:16px;cursor:nwse-resize;z-index:6;opacity:.55}
.tb-sticky-color-row{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;padding:4px 5px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:7px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03))}
.tb-sticky-color-btn{width:26px;height:26px;min-width:26px;min-height:26px;padding:0;border-radius:5px;border:2px solid transparent;box-shadow:inset 0 0 0 1px rgba(0,0,0,.18);cursor:pointer;flex:0 0 auto;box-sizing:border-box}
.tb-sticky-color-btn.on{border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff);box-shadow:0 0 0 1px var(--dsw-alias-bg-base,#16181d),inset 0 0 0 1px rgba(0,0,0,.18)}
.tb-sticky-color-input{width:30px;height:26px;min-width:30px;min-height:26px;padding:2px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.24));border-radius:5px;background:transparent;cursor:pointer;flex:0 0 auto}
.tb-sticky-color-preview{width:26px;height:26px;min-width:26px;border-radius:5px;border:1px solid rgba(0,0,0,.25);box-shadow:inset 0 0 0 1px rgba(255,255,255,.18)}
.tb-sticky-resize:after{content:"";position:absolute;right:3px;bottom:3px;width:8px;height:8px;border-right:2px solid rgba(0,0,0,.45);border-bottom:2px solid rgba(0,0,0,.45)}
.tb-sticky:hover .tb-sticky-resize{opacity:.9}
.tb-sticky-linkline,.tb-sticky-actions{position:relative;z-index:4}
.tb-board-bgdraw rect,.tb-board-bgdraw ellipse,.tb-board-bgdraw polygon,.tb-board-bgdraw line,.tb-sticky-draw rect,.tb-sticky-draw ellipse,.tb-sticky-draw polygon,.tb-sticky-draw line,.tb-board-bgdraw polyline,.tb-sticky-draw polyline{vector-effect:non-scaling-stroke}
.tb-board-md-pane{flex:0 0 36%;min-height:140px;overflow:auto;padding:8px 12px 20px;display:flex;flex-direction:column;gap:8px;background:var(--dsw-alias-bg-base,#16181d)}
.tb-board-md-head{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);position:sticky;top:0;background:var(--dsw-alias-bg-base,#16181d);padding:2px 0;z-index:1}
.tb-board-md-item{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:5px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03))}
.tb-board-md-item.selected{border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-board-md-item-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tb-board-md-item-title{font-weight:600;font-size:12px}
.tb-board-md-empty{padding:10px;text-align:center;color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:12px}
.tb-md-rich{flex:1;min-height:0;overflow:auto;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:8px;padding:10px 12px;font-size:15px;line-height:1.65;color:var(--dsw-alias-label-primary,#e6e6e6);background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.04));outline:none;box-sizing:border-box}
.tb-md-rich:empty:before{content:attr(data-placeholder);color:var(--dsw-alias-label-tertiary,#8a919c)}
.tb-md-rich h1,.tb-md-rich h2,.tb-md-rich h3,.tb-md-rich h4,.tb-md-rich h5,.tb-md-rich h6{margin:10px 0 5px;line-height:1.35}
.tb-md-rich h1{font-size:23px}.tb-md-rich h2{font-size:20px}.tb-md-rich h3{font-size:18px}.tb-md-rich h4{font-size:16px}.tb-md-rich h5{font-size:15px}.tb-md-rich h6{font-size:14px}
.tb-md-rich p{margin:5px 0}
.tb-md-rich ul,.tb-md-rich ol{margin:5px 0;padding-left:22px}
.tb-md-rich blockquote{margin:6px 0;padding:2px 10px;border-left:3px solid var(--dsw-alias-border-l2,rgba(255,255,255,.3));color:var(--dsw-alias-label-secondary,#9aa0a6)}
.tb-md-rich pre{margin:7px 0;padding:9px 11px;border-radius:7px;background:rgba(0,0,0,.35);font-size:13px;line-height:1.55;overflow:auto}
.tb-md-rich code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:rgba(255,255,255,.08);border-radius:4px;padding:0 3px;font-size:13.5px}
.tb-md-rich pre code{background:transparent;padding:0}
.tb-md-rich hr{border:0;border-top:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.2));margin:10px 0}
.tb-md-rich a{color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff)}
.tb-md-readonly{flex:1;min-height:0;overflow:auto;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:8px;padding:12px 14px;background:var(--dsw-alias-bg-base,#16181d)}
.tb-md-color{width:21px;height:21px;padding:0;border-radius:4px;border:1px solid rgba(255,255,255,.32);cursor:pointer;flex:0 0 auto}
.tb-md-color:hover{transform:scale(1.12)}
.tb-md-color-custom{margin-left:auto;display:flex;align-items:center;gap:4px;flex:0 0 auto}
.tb-md-color-input{width:30px;height:24px;min-width:30px;box-sizing:border-box;padding:2px;border:1px solid rgba(255,255,255,.28);border-radius:5px;background:rgba(255,255,255,.04);cursor:pointer;flex:0 0 auto}
.tb-md-editor{display:flex;flex-direction:column;gap:6px;flex:1;min-height:0}
.tb-md-toolbar{display:flex;align-items:flex-start;gap:6px;flex-wrap:wrap;padding:5px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03))}
.tb-md-tools{display:flex;align-items:center;gap:3px;flex-wrap:wrap;flex:1;min-width:0}
.tb-md-tool{appearance:none;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary,#c3c9d2);border-radius:5px;min-width:30px;height:28px;padding:0 8px;font-size:13px;line-height:1;cursor:pointer;white-space:nowrap;flex:0 0 auto}
.tb-md-tool:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1));color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-md-tool.on{color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff);border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-md-mode{margin-left:auto;display:flex;gap:2px;flex:0 0 auto}
.tb-md-linkbar{display:flex;align-items:center;gap:6px;padding:4px 5px;border:1px solid var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);border-radius:7px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.04))}
.tb-md-link-input{flex:1;min-width:120px;box-sizing:border-box;background:var(--dsw-alias-bg-base,#16181d);color:var(--dsw-alias-label-primary,#e6e6e6);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:5px;padding:4px 7px;font-size:12px;outline:none}
.tb-md-colorbar{display:flex;align-items:center;gap:5px;flex-wrap:nowrap;overflow:hidden;padding:3px 5px;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.10));border-radius:7px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02))}
.tb-md-color-label{font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6);margin-right:1px}
.tb-md-body{display:flex;gap:8px;flex:1;min-height:0;overflow:hidden}
.tb-md-source{flex:1;min-width:0;resize:none;box-sizing:border-box;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.04));color:var(--dsw-alias-label-primary,#e6e6e6);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));border-radius:8px;padding:10px 12px;font-size:14px;line-height:1.7;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.tb-md-preview{flex:1;min-width:0;overflow:auto;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:8px;padding:8px 10px;background:var(--dsw-alias-bg-base,#16181d)}
.tb-md-block{padding:3px 7px 5px;border-left:2px solid transparent;border-radius:5px;margin-bottom:5px;cursor:text}
.tb-md-block:hover{background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.04))}
.tb-md-block.active{border-left-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.06))}
.tb-md-line{display:block;font-size:10px;line-height:1.4;color:var(--dsw-alias-label-tertiary,#8a919c);margin-bottom:1px}
.tb-md-empty{padding:12px;text-align:center;color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:13px}
@media (max-width: 760px){.tb-md-body{flex-direction:column}}
.tb-board-panel{position:relative;display:flex;flex-direction:column;height:100%;min-height:100%;width:100%;font-size:12.5px;color:var(--dsw-alias-label-primary,#e6e6e6);background:var(--dsw-alias-bg-base,#16181d)}
.tb-board-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));flex-wrap:wrap}
.tb-board-title{font-weight:600;font-size:13.5px}
.tb-board-sub{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.tb-board-body{flex:1;min-height:120px;overflow:auto;padding:10px 12px 28px;display:flex;flex-direction:column;gap:10px}
.tb-board-hint{margin:0;padding:7px 9px;border-radius:7px;border:1px dashed var(--dsw-alias-border-l2,rgba(255,255,255,.16));font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.tb-board-empty{margin:0;padding:18px 10px;text-align:center;color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:12px;line-height:1.6}
.tb-board-note{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:9px;padding:9px 11px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03));display:flex;flex-direction:column;gap:6px}
.tb-board-note-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tb-board-note-title{font-weight:600;font-size:12.5px;word-break:break-word}
.tb-board-meta{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a919c);white-space:nowrap}
.tb-board-actions{margin-left:auto;display:flex;gap:4px;flex-wrap:wrap}
.tb-md{font-size:14.5px;line-height:1.75;color:var(--dsw-alias-label-primary,#d7dbe2);word-break:break-word}
.tb-md>*:first-child{margin-top:0}
.tb-md>*:last-child{margin-bottom:0}
.tb-md h1,.tb-md h2,.tb-md h3,.tb-md h4,.tb-md h5,.tb-md h6{margin:12px 0 6px;line-height:1.35;font-weight:700}
.tb-md h1{font-size:24px}.tb-md h2{font-size:21px}.tb-md h3{font-size:18.5px}.tb-md h4{font-size:16.5px}.tb-md h5{font-size:15px}.tb-md h6{font-size:14px;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.tb-md p{margin:7px 0}
.tb-md ul,.tb-md ol{margin:7px 0;padding-left:24px}
.tb-md li{margin:4px 0}
.tb-md blockquote{margin:6px 0;padding:2px 10px;border-left:3px solid var(--dsw-alias-border-l2,rgba(255,255,255,.24));color:var(--dsw-alias-label-secondary,#9aa0a6)}
.tb-md code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.08));border-radius:4px;padding:1px 4px}
.tb-md pre{margin:9px 0;padding:10px 12px;font-size:13px;line-height:1.6;border-radius:7px;background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.28));overflow:auto;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1))}
.tb-md pre code{background:transparent;padding:0}
.tb-md a{color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff)}
.tb-md hr{border:0;border-top:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));margin:8px 0}
.tb-md strong{font-weight:700}
.tb-lane-label{cursor:pointer}
.tb-canvas-hint{font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a919c)}
.tb-tree-section{display:flex;flex-direction:column;gap:8px}
.tb-legend{display:flex;gap:10px;flex-wrap:wrap;align-items:center;font-size:10.5px;color:var(--dsw-alias-label-tertiary,#8a919c)}
.tb-legend i{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#8a919c);margin-right:4px;vertical-align:-1px}
.tb-legend i.manual{background:transparent;border:1.5px dashed var(--dsw-alias-label-tertiary,#8a919c);border-radius:2px;transform:rotate(45deg)}
.tb-legend i.current{background:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-tree-wrap{position:relative;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:9px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02));overflow:auto;max-height:min(52vh,460px);min-height:140px}
.tb-tree-canvas{position:relative}
.tb-tree-svg{position:absolute;left:0;top:0;pointer-events:none}
.tb-link{fill:none;stroke:var(--dsw-alias-border-l3,rgba(255,255,255,.22));stroke-width:1.4}
.tb-link.current{stroke:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);stroke-width:2.2}
.tb-band{position:absolute;border-radius:10px;border:1px solid transparent;background:transparent;pointer-events:none}
.tb-band.current{border-color:rgba(65,118,230,.35);background:rgba(65,118,230,.06)}
.tb-branch-pill{position:absolute;transform:translate(-50%,-50%);max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa0a6);border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:999px;padding:1px 8px;background:var(--dsw-alias-bg-layer-1,rgba(20,23,29,.9))}
.tb-branch-pill.current{color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#7aa2ff);border-color:currentColor}
.tb-node{position:absolute;transform:translate(-50%,-50%);appearance:none;border-radius:999px;border:1px solid var(--dsw-alias-border-l3,rgba(255,255,255,.3));background:var(--dsw-alias-bg-layer-2,rgba(40,45,55,.95));color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:10px;line-height:1;padding:4px 7px;cursor:pointer;white-space:nowrap;z-index:1}
.tb-node:hover{border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-node.onpath{color:var(--dsw-alias-label-primary,#e6e6e6);border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-node.current{box-shadow:0 0 0 2px rgba(65,118,230,.35)}
.tb-node.selected{background:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6);color:#fff;border-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-node.manual{border-style:dashed;border-radius:5px;transform:translate(-50%,-50%) rotate(45deg)}
.tb-node.manual span{display:inline-block;transform:rotate(-45deg)}
.tb-node.start{border-radius:4px}
.tb-detail{border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:9px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.03));padding:8px 10px;display:flex;flex-direction:column;gap:6px}
.tb-detail-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.tb-detail-title{font-weight:600;font-size:12.5px}
.tb-detail-prompt{color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:11.5px;line-height:1.5;word-break:break-word}
.tb-cp-row{border-top:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.08));padding-top:6px;display:flex;flex-direction:column;gap:4px}
.tb-cp-row:first-of-type{border-top:0}
.tb-cp-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px}
.tb-cp-phase{font-weight:600;color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-hero{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#9aa0a6);cursor:pointer;white-space:nowrap;line-height:1.6}
.tb-hero:hover{color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-hero input{margin:0;flex:none;accent-color:var(--dsw-alias-brand-primary-new-colorprimary-new-color,#4176e6)}
.tb-hero input:disabled{cursor:default}
.tb-hero-err{font-size:11px;color:var(--dsw-alias-state-error-primary,#e5484d);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:180px}
.tb-hero-name{max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#8a919c)}
.tb-pill{appearance:none;border:1px solid var(--dsw-alias-border-l2,rgba(255,255,255,.16));background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.04));color:var(--dsw-alias-label-secondary,#9aa0a6);border-radius:999px;padding:2px 9px;font-size:11.5px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;line-height:1.5;white-space:nowrap}
.tb-pill:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1));color:var(--dsw-alias-label-primary,#e6e6e6)}
.tb-iconbtn{appearance:none;border:0;background:transparent;color:inherit;display:inline-flex;align-items:center;justify-content:center;padding:4px;border-radius:6px;cursor:pointer}
.tb-iconbtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1))}
.tb-empty{padding:16px 10px;color:var(--dsw-alias-label-secondary,#9aa0a6);line-height:1.6}
.tb-inline{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
`

    /** One-time style installation owned by the plugin context. */
    function installStyles() {
      if (typeof document === 'undefined') return () => {}
      const attribute = 'data-plugin-css'
      const marker = `${ID}/panel.css`
      if (document.querySelector(`style[${attribute}=${JSON.stringify(marker)}]`) !== null) return () => {}
      const tag = document.createElement('style')
      tag.dataset.plugin = ID
      tag.setAttribute(attribute, marker)
      tag.textContent = CSS
      document.head.appendChild(tag)
      return () => {
        tag.remove()
      }
    }

    /* ---------------------------------------------------------------- */
    /* icons                                                             */
    /* ---------------------------------------------------------------- */

    function TimebackIcon(props) {
      const size = (props && props.size) || 16
      return h(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: size,
          height: size,
          'aria-hidden': true,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        },
        h('circle', { cx: 12, cy: 12.5, r: 7.6 }),
        h('path', { d: 'M12 8.2v4.4l2.8 1.7' }),
        h('path', { d: 'M4.2 6.4v4.1h4.1' }),
        h('path', { d: 'M4.6 10.4A8.4 8.4 0 0 1 9.6 4.6' }),
      )
    }

    function GuideIcon(props) {
      return TimebackIcon({ size: (props && props.size) || 18 })
    }

    /* ---------------------------------------------------------------- */
    /* helpers                                                           */
    /* ---------------------------------------------------------------- */

    /** Replace `{name}` placeholders in one localized template. */
    function format(template, values) {
      return String(template).replace(/\{(\w+)\}/g, (_match, key) => (key in values ? String(values[key]) : `{${key}}`))
    }

    /** Last path component of an absolute directory, for compact labels. */
    function baseName(value) {
      const cleaned = String(value || '').replace(/[\\/]+$/, '')
      const parts = cleaned.split(/[\\/]/)
      return parts[parts.length - 1] || cleaned
    }

    /** Flatten Markdown into one plain-text line for compact card previews. */
    function stripMarkdown(value) {
      return String(value ?? '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
        .replace(/[*_~]{1,3}/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    }

    /** Parse inline Markdown (bold/italic/code/link) into React children. */
    function inlineMarkdown(text, keyPrefix) {
      const nodes = []
      const pattern = /(<span style="[^"]*color:\s*(?:#[0-9a-f]{3,8}|rgba?\([^)]*\))[^"]*">[\s\S]*?<\/span>|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*[^*\n]+\*|_[^\n_]+_)/gi
      let last = 0
      let match
      let index = 0
      while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) nodes.push(text.slice(last, match.index))
        const token = match[0]
        const key = `${keyPrefix}-i${index++}`
        if (token.startsWith('<span')) {
          const match = /^<span style="[^"]*color:\s*([^";]+)[^"]*">([\s\S]*?)<\/span>$/i.exec(token)
          const color = match ? normalizeCssColor(match[1]) : ''
          if (color) nodes.push(h('span', { key, style: { color } }, ...inlineMarkdown(match[2], `${keyPrefix}-c${index}`)))
          else nodes.push(token)
        } else if (token.startsWith('`')) nodes.push(h('code', { key }, token.slice(1, -1)))
        else if (token.startsWith('**') || token.startsWith('__')) nodes.push(h('strong', { key }, token.slice(2, -2)))
        else if (token.startsWith('[')) {
          const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token)
          nodes.push(h('a', { key, href: link[2], target: '_blank', rel: 'noreferrer noopener' }, link[1]))
        } else nodes.push(h('em', { key }, token.slice(1, -1)))
        last = match.index + token.length
      }
      if (last < text.length) nodes.push(text.slice(last))
      return nodes
    }

    /** Render a line-oriented Markdown subset as React nodes (escaping by construction). */
    function renderMarkdown(source, keyPrefix) {
      const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n')
      const blocks = []
      const prefix = keyPrefix ?? 'md'
      let index = 0
      const keyOf = () => `${prefix}-b${blocks.length}`
      while (index < lines.length) {
        const line = lines[index]
        if (/^\s*$/.test(line)) {
          index += 1
          continue
        }
        if (/^```/.test(line)) {
          const code = []
          index += 1
          while (index < lines.length && !/^```/.test(lines[index])) code.push(lines[index++])
          index += 1
          blocks.push(h('pre', { key: keyOf() }, h('code', null, code.join('\n'))))
          continue
        }
        const heading = /^(#{1,6})\s+(.*)$/.exec(line)
        if (heading) {
          const level = Math.min(6, heading[1].length)
          blocks.push(h(`h${level}`, { key: keyOf() }, ...inlineMarkdown(heading[2], `${prefix}-h${blocks.length}`)))
          index += 1
          continue
        }
        if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
          blocks.push(h('hr', { key: keyOf() }))
          index += 1
          continue
        }
        if (/^\s*>/.test(line)) {
          const inner = []
          while (index < lines.length && /^\s*>/.test(lines[index])) inner.push(lines[index++].replace(/^\s*>\s?/, ''))
          blocks.push(h('blockquote', { key: keyOf() }, renderMarkdown(inner.join('\n'), `${prefix}-q${blocks.length}`)))
          continue
        }
        if (/^\s*[-*+]\s+/.test(line)) {
          const items = []
          while (index < lines.length) {
            const item = /^\s*[-*+]\s+(.*)$/.exec(lines[index])
            if (!item) break
            items.push(h('li', { key: `li${items.length}` }, ...inlineMarkdown(item[1], `${prefix}-l${blocks.length}-${items.length}`)))
            index += 1
          }
          blocks.push(h('ul', { key: keyOf() }, ...items))
          continue
        }
        if (/^\s*\d+[.)]\s+/.test(line)) {
          const items = []
          while (index < lines.length) {
            const item = /^\s*\d+[.)]\s+(.*)$/.exec(lines[index])
            if (!item) break
            items.push(h('li', { key: `li${items.length}` }, ...inlineMarkdown(item[1], `${prefix}-o${blocks.length}-${items.length}`)))
            index += 1
          }
          blocks.push(h('ol', { key: keyOf() }, ...items))
          continue
        }
        const paragraph = [line]
        index += 1
        while (
          index < lines.length &&
          !/^\s*$/.test(lines[index]) &&
          !/^```|^#{1,6}\s|^\s*>|^\s*[-*+]\s|^\s*\d+[.)]\s|^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[index])
        ) {
          paragraph.push(lines[index++])
        }
        blocks.push(h('p', { key: keyOf() }, ...inlineMarkdown(paragraph.join(' '), `${prefix}-p${blocks.length}`)))
      }
      return blocks.length > 0 ? blocks : [h('p', { key: `${prefix}-empty` }, '')]
    }

    /** One bounded JSON request to the Host route. */
    async function request(path, options) {
      const response = await fetch(`${API}/${path}`, {
        credentials: 'same-origin',
        headers: { accept: 'application/json', ...(options?.body ? { 'content-type': 'application/json' } : {}) },
        ...options,
        ...(options?.body ? { body: JSON.stringify(options.body) } : {}),
      })
      let body
      try {
        body = await response.json()
      } catch {
        throw new Error(`HTTP ${response.status}`)
      }
      if (!response.ok || body?.ok === false) {
        const error = new Error(body?.error || `HTTP ${response.status}`)
        error.code = body?.code
        throw error
      }
      return body
    }

    /** Format a checkpoint time; today keeps HH:MM, older adds the date. */
    function clock(value) {
      if (!Number.isFinite(value)) return ''
      try {
        const date = new Date(value)
        const sameDay = date.toDateString() === new Date().toDateString()
        return date.toLocaleString(undefined, sameDay ? { hour: '2-digit', minute: '2-digit' } : { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      } catch {
        return ''
      }
    }

    /** Localized phase label for one checkpoint. */
    function phaseLabel(checkpoint, t) {
      if (checkpoint.phase === 'before') return t('panel.before')
      if (checkpoint.phase === 'after') return t('panel.after')
      if (checkpoint.phase === 'manual') return checkpoint.label || t('panel.manual')
      if (checkpoint.phase === 'inherited') return checkpoint.label || t('panel.inherited')
      if (checkpoint.phase === 'safety') return checkpoint.label || t('panel.safety')
      return checkpoint.label || checkpoint.phase
    }

    /** A checkpoint's user-facing identity: `T3 · 结束后`. */
    function checkpointName(checkpoint, t) {
      const phase = phaseLabel(checkpoint, t)
      return checkpoint.turn === null || checkpoint.turn === undefined ? phase : `T${checkpoint.turn} · ${phase}`
    }

    /** Group one session's checkpoints into newest-first rows. */
    function turnRows(checkpoints, t) {
      const order = { after: 3, before: 1, manual: 4, inherited: 0, safety: 5 }
      const rows = checkpoints.map((checkpoint) => ({ key: checkpoint.id, checkpoint }))
      rows.sort((left, right) => {
        const leftCheckpoint = left.checkpoint
        const rightCheckpoint = right.checkpoint
        // A manual checkpoint created between turns has no turn number; order it
        // by creation time instead of forcing it below every turn.
        if (!Number.isInteger(leftCheckpoint.turn) || !Number.isInteger(rightCheckpoint.turn)) {
          const timeDelta = (rightCheckpoint.createdAt ?? 0) - (leftCheckpoint.createdAt ?? 0)
          if (timeDelta !== 0) return timeDelta
          return (rightCheckpoint.seq ?? 0) - (leftCheckpoint.seq ?? 0)
        }
        const turnDelta = leftCheckpoint.turn - rightCheckpoint.turn
        if (turnDelta !== 0) return -turnDelta
        const phaseDelta = (order[leftCheckpoint.phase] ?? 2) - (order[rightCheckpoint.phase] ?? 2)
        if (phaseDelta !== 0) return -phaseDelta
        return (rightCheckpoint.createdAt ?? 0) - (leftCheckpoint.createdAt ?? 0)
      })
      return {
        rows: rows.slice(0, MAX_ROWS),
        total: rows.length,
        truncated: rows.length > MAX_ROWS,
        label: (checkpoint) => checkpointName(checkpoint, t),
      }
    }


    /* ---------------------------------------------------------------- */
    /* tree canvas: layout + rendering (card canvas, inspired by          */
    /* node-link conversation maps; original implementation)              */
    /* ---------------------------------------------------------------- */

    /** Card dimensions and spacing of the conversation canvas. */
    const CARD_WIDTH = 246
    const CARD_HEIGHT = 116
    /** Collapsed folder cards are taller so member rows and the footer never clip. */
    const FOLDER_CARD_HEIGHT = 172
    const CARD_GAP_X = 54
    const CARD_GAP_Y = 38
    const CANVAS_PAD = 46
    /** Maximum turns one canvas renders before pointing at list view. */
    const MAX_TREE_TURNS = 120
    /** Lane accents; one branch keeps one colour. */
    const LANE_COLORS = ['#4d7cfe', '#3ecf8e', '#f0b23e', '#c084fc', '#f472b6', '#38bdf8']

    /**
     * The part of an element actually visible after every clipping scroll
     * container above it. Edge auto-pan must use this instead of the element's
     * geometric box: the canvas can extend below/right of the panel viewport,
     * which made some edges unreachable and asymmetric.
     * @param {Element} element - element to measure.
     * @returns {{left:number,top:number,right:number,bottom:number}|null}
     */
    function visibleRect(element) {
      try {
        const box = element.getBoundingClientRect()
        let rect = { left: box.left, top: box.top, right: box.right, bottom: box.bottom }
        const view = element.ownerDocument?.defaultView ?? window
        const doc = element.ownerDocument
        let node = element.parentElement
        while (node && node !== doc?.body && node !== doc?.documentElement) {
          const style = view.getComputedStyle(node)
          const overflow = `${style.overflow} ${style.overflowX} ${style.overflowY}`
          if (/hidden|auto|scroll|clip/.test(overflow)) {
            const parent = node.getBoundingClientRect()
            rect = {
              left: Math.max(rect.left, parent.left + node.clientLeft),
              top: Math.max(rect.top, parent.top + node.clientTop),
              right: Math.min(rect.right, parent.left + node.clientLeft + node.clientWidth),
              bottom: Math.min(rect.bottom, parent.top + node.clientTop + node.clientHeight),
            }
          }
          node = node.parentElement
        }
        rect = {
          left: Math.max(rect.left, 0),
          top: Math.max(rect.top, 0),
          right: Math.min(rect.right, view.innerWidth ?? rect.right),
          bottom: Math.min(rect.bottom, view.innerHeight ?? rect.bottom),
        }
        if (rect.right <= rect.left || rect.bottom <= rect.top) return null
        return rect
      } catch {
        return null
      }
    }

    /**
     * Edge auto-pan intensity for one pointer position.
     * @param {{x:number,y:number}} pointer - viewport-relative pointer.
     * @param {{left:number,top:number,right:number,bottom:number}} bounds - viewport box.
     * @param {number} band - edge band width in CSS px.
     * @returns {{x:number,y:number}} -1..1 per axis, positive means reveal content
     *   beyond that edge (left/top positive camera movement).
     */
    function edgePanVector(pointer, bounds, band) {
      const depth = (distanceInside) => (band - Math.min(band, Math.max(0, distanceInside))) / band
      const leftDepth = pointer.x - bounds.left < band ? depth(pointer.x - bounds.left) : 0
      const rightDepth = bounds.right - pointer.x < band ? depth(bounds.right - pointer.x) : 0
      const topDepth = pointer.y - bounds.top < band ? depth(pointer.y - bounds.top) : 0
      const bottomDepth = bounds.bottom - pointer.y < band ? depth(bounds.bottom - pointer.y) : 0
      return { x: leftDepth - rightDepth, y: topDepth - bottomDepth }
    }

    /** Remove one card from a folder; a folder with <2 members dissolves. */
    function removeFolderMember(folders, folderId, memberKey) {
      if (!Array.isArray(folders)) return folders
      let changed = false
      const next = []
      for (const folder of folders) {
        if (folder.id !== folderId) {
          next.push(folder)
          continue
        }
        const members = uniqueKeys(folder.members ?? []).filter((key) => key !== memberKey)
        changed = changed || members.length !== (folder.members?.length ?? 0)
        if (members.length >= 2) next.push({ ...folder, members })
      }
      return changed ? next : folders
    }

    /** Rename one folder; empty names fall back to the default label. */
    function renameCardFolder(folders, folderId, name) {
      if (!Array.isArray(folders)) return folders
      const nextName = String(name ?? '').trim().slice(0, 40) || '卡片夹'
      let changed = false
      const next = folders.map((folder) => {
        if (folder.id !== folderId || folder.name === nextName) return folder
        changed = true
        return { ...folder, name: nextName }
      })
      return changed ? next : folders
    }

    /** Unique keys in order. */
    function uniqueKeys(values) {
      const seen = new Set()
      return values.filter((value) => {
        if (typeof value !== 'string' || seen.has(value)) return false
        seen.add(value)
        return true
      })
    }

    /**
     * Merge a dragged card/folder into a drop target underneath it.
     * Returns the same array reference when the drop is a no-op (different
     * sessions, same card, same folder), so callers can keep normal dragging.
     * @param {object[]} folders - saved folders for this branch family.
     * @param {object} source - dragged layout card.
     * @param {object} target - layout card/folder under the pointer.
     */
    function mergeCardFolder(folders, source, target) {
      if (!source || !target || source.key === target.key) return folders
      if (!source.sessionId || !target.sessionId || source.sessionId !== target.sessionId) return folders
      if (!Array.isArray(folders)) return folders
      const list = folders.map((folder) => ({ ...folder, members: uniqueKeys(folder.members ?? []) }))
      const sourceFolder = source.kind === 'folder' ? list.find((folder) => folder.id === source.folderId) : null
      const targetFolder = target.kind === 'folder' ? list.find((folder) => folder.id === target.folderId) : null
      if (sourceFolder && targetFolder && sourceFolder.id === targetFolder.id) return folders
      let host = null
      if (sourceFolder && targetFolder) {
        targetFolder.members = uniqueKeys([...targetFolder.members, ...sourceFolder.members])
        if (!targetFolder.name || targetFolder.name === '卡片夹') targetFolder.name = sourceFolder.name || targetFolder.name
        host = targetFolder
        const index = list.indexOf(sourceFolder)
        if (index !== -1) list.splice(index, 1)
      } else if (sourceFolder) {
        sourceFolder.members = uniqueKeys([...sourceFolder.members, target.key])
        host = sourceFolder
      } else if (targetFolder) {
        targetFolder.members = uniqueKeys([...targetFolder.members, source.key])
        host = targetFolder
      } else {
        host = {
          id: `fold-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          name: '卡片夹',
          members: uniqueKeys([target.key, source.key]),
          x: Number.isFinite(target.x) ? target.x : 0,
          y: Number.isFinite(target.y) ? target.y : 0,
          createdAt: Date.now(),
        }
        list.push(host)
      }
      // One card belongs to exactly one folder; drop duplicates from the others.
      for (const folder of list) {
        if (folder === host) continue
        folder.members = folder.members.filter((key) => !host.members.includes(key))
      }
      const next = list.filter((folder) => folder.members.length >= 2)
      return next.length === folders.length && next.every((folder, index) => folder === folders[index]) ? folders : next
    }

    /** A stable lane colour for one Session (order-independent). */
    function stableSessionColor(sessionId) {
      const value = String(sessionId ?? '')
      let hash = 0
      for (let index = 0; index < value.length; index += 1) hash = (hash * 31 + value.charCodeAt(index)) >>> 0
      return LANE_COLORS[hash % LANE_COLORS.length]
    }

    /**
     * Lay out branch cards left-to-right (turn chain) with one horizontal lane
     * per branch Session, fork edges from the parent turn card to the child's
     * first card, and the current root→Session path marked.
     * @returns {{width:number,height:number,cards:object[],links:object[],lanes:object[],byId:Map,currentKey:string|null,truncated:boolean}}
     */
    function layoutTree(sessions, currentSessionId, overrides, folders = []) {
      const byId = new Map(sessions.map((session) => [session.sessionId, session]))
      const laneOf = new Map()
      for (const session of sessions) {
        if (laneOf.has(session.sessionId)) continue
        laneOf.set(session.sessionId, laneOf.size)
      }
      const currentPath = new Set()
      let cursor = byId.get(currentSessionId)
      const guard = new Set()
      while (cursor && !guard.has(cursor.sessionId)) {
        guard.add(cursor.sessionId)
        currentPath.add(cursor.sessionId)
        cursor = cursor.parentSessionId ? byId.get(cursor.parentSessionId) : undefined
      }
      const cardOverrides = overrides && typeof overrides === 'object' ? overrides : {}
      const place = (key, natural) => {
        const override = cardOverrides[key]
        if (override && Number.isFinite(override.x) && Number.isFinite(override.y)) return { x: override.x, y: override.y }
        return natural
      }
      const cards = []
      const links = []
      const lanes = []
      const cardsBySession = new Map()
      let truncated = false
      const cardForTurn = (session, turn) => (cardsBySession.get(session.sessionId) ?? []).find((card) => card.turn === turn) ?? null
      const lastCardOf = (sessionId) => {
        const list = cardsBySession.get(sessionId) ?? []
        return list[list.length - 1] ?? null
      }
      for (const session of sessions) {
        const lane = laneOf.get(session.sessionId) ?? 0
        const color = stableSessionColor(session.sessionId)
        const y = CANVAS_PAD + lane * (CARD_HEIGHT + CARD_GAP_Y)
        const onPath = currentPath.has(session.sessionId)
        const parent = session.parentSessionId ? byId.get(session.parentSessionId) : null
        let forkCard = null
        if (parent) {
          if (Number.isInteger(session.forkAtSeq)) {
            forkCard =
              (cardsBySession.get(parent.sessionId) ?? []).find((card) =>
                card.checkpoints.some((checkpoint) => checkpoint.seq === session.forkAtSeq),
              ) ?? null
          }
          forkCard = forkCard ?? lastCardOf(parent.sessionId)
        }
        let x = CANVAS_PAD
        if (forkCard) x = forkCard.x + CARD_WIDTH + CARD_GAP_X
        const groups = new Map()
        const looseManuals = []
        const startCheckpoints = []
        for (const checkpoint of session.checkpoints ?? []) {
          if (checkpoint.phase === 'inherited') {
            startCheckpoints.push(checkpoint)
            continue
          }
          if (!Number.isInteger(checkpoint.turn)) {
            if (checkpoint.phase === 'manual') looseManuals.push(checkpoint)
            continue
          }
          const group = groups.get(checkpoint.turn) ?? { turn: checkpoint.turn, manual: [] }
          if (checkpoint.phase === 'before') group.before = checkpoint
          else if (checkpoint.phase === 'after') group.after = checkpoint
          else if (checkpoint.phase === 'manual') group.manual.push(checkpoint)
          else if (checkpoint.phase === 'safety') group.safety = checkpoint
          groups.set(checkpoint.turn, group)
        }
        const turns = [...groups.keys()].sort((left, right) => left - right)
        const shown = []
        for (const turn of turns) {
          if (turn > MAX_TREE_TURNS) {
            truncated = true
            continue
          }
          shown.push(turn)
        }
        const sessionCards = []
        const pushCard = (card) => {
          const placed = place(card.key, { x: card.x, y: card.y })
          card.x = placed.x
          card.y = placed.y
          sessionCards.push(card)
          cards.push(card)
        }
        let laneY = y
        if (startCheckpoints.length > 0) {
          const prompt = startCheckpoints.find((checkpoint) => checkpoint.prompt)?.prompt ?? null
          const startCard = {
            key: `${session.sessionId}:start`,
            kind: 'start',
            sessionId: session.sessionId,
            sessionTitle: (typeof session.title === 'string' && session.title) || `${session.sessionId.slice(0, 8)}…`,
            lane,
            color,
            x,
            y,
            label: '起点',
            title: `${session.title || session.sessionId.slice(0, 8)} · 分支起点`,
            prompt,
            note: session.note ?? null,
            checkpoints: startCheckpoints,
            onPath,
            createdAt: startCheckpoints[0]?.createdAt ?? null,
          }
          pushCard(startCard)
          startCard.x = Math.max(x, startCard.x)
          laneY = startCard.y
          x = startCard.x + CARD_WIDTH + CARD_GAP_X
        }
        // Turn cards and turn-less manual cards are placed chronologically by
        // createdAt. A manual checkpoint created between two turns used to be
        // appended after every turn card, so the next turn appeared before it.
        const orderedCards = []
        for (const turn of shown) {
          const group = groups.get(turn)
          const list = []
          if (group.before) list.push(group.before)
          if (group.safety) list.push(group.safety)
          if (group.after) list.push(group.after)
          for (const manual of group.manual ?? []) list.push(manual)
          const prompt = group.after?.prompt ?? group.before?.prompt ?? null
          const createdAt = group.after?.createdAt ?? group.before?.createdAt ?? 0
          orderedCards.push({
            key: `${session.sessionId}:turn:${turn}`,
            sortTime: createdAt,
            sortTurn: turn,
            card: {
              key: `${session.sessionId}:turn:${turn}`,
              kind: 'turn',
              sessionId: session.sessionId,
              sessionTitle: (typeof session.title === 'string' && session.title) || `${session.sessionId.slice(0, 8)}…`,
              lane,
              color,
              turn,
              label: `T${turn}`,
              title: `${session.title || session.sessionId.slice(0, 8)} · 第 ${turn} 回合${prompt ? ` · ${prompt}` : ''}`,
              prompt,
              note: [...list].reverse().find((checkpoint) => checkpoint.note)?.note ?? null,
              checkpoints: list,
              manualCount: group.manual?.length ?? 0,
              onPath,
              createdAt,
            },
          })
        }
        for (const manual of looseManuals) {
          orderedCards.push({
            key: `${session.sessionId}:manual:${manual.id}`,
            sortTime: manual.createdAt ?? 0,
            sortTurn: Number.MAX_SAFE_INTEGER,
            card: {
              key: `${session.sessionId}:manual:${manual.id}`,
              kind: 'manual',
              sessionId: session.sessionId,
              sessionTitle: (typeof session.title === 'string' && session.title) || `${session.sessionId.slice(0, 8)}…`,
              lane,
              color,
              label: '手动',
              title: `${session.title || session.sessionId.slice(0, 8)} · 手动检查点`,
              prompt: manual.prompt ?? null,
              note: manual.note ?? null,
              checkpoints: [manual],
              onPath,
              createdAt: manual.createdAt ?? null,
            },
          })
        }
        orderedCards.sort((left, right) => {
          if (left.sortTime !== right.sortTime) return left.sortTime - right.sortTime
          if (left.sortTurn !== right.sortTurn) return left.sortTurn - right.sortTurn
          return left.key.localeCompare(right.key)
        })
        for (const ordered of orderedCards) {
          const card = ordered.card
          const naturalX = x
          card.x = naturalX
          card.y = laneY
          pushCard(card)
          // Keep cards from overlapping, but follow the dragged card's actual
          // position in both directions; next cards are placed after it rather
          // than at the pre-drag slot.
          card.x = Math.max(naturalX, card.x)
          x = card.x + CARD_WIDTH + CARD_GAP_X
          laneY = card.y
        }
        // Folders collapse member cards into one compact card until unpacked.
        if (Array.isArray(folders) && folders.length > 0 && sessionCards.length > 0) {
          const consumed = new Set()
          const inserts = []
          for (const folder of folders) {
            if (!folder || !Array.isArray(folder.members) || folder.members.length < 2) continue
            const members = sessionCards.filter((card) => folder.members.includes(card.key))
            if (members.length < 2) continue
            if (members.some((card) => consumed.has(card.key))) continue
            const firstIndex = sessionCards.indexOf(members[0])
            for (const member of members) consumed.add(member.key)
            const key = `folder:${session.sessionId}:${folder.id}`
            const override = overrides?.[key]
            const firstMember = members[0]
            inserts.push({
              index: firstIndex,
              card: {
                key,
                kind: 'folder',
                folderId: folder.id,
                folderMembers: [...folder.members],
                members,
                sessionId: session.sessionId,
                sessionTitle: (typeof session.title === 'string' && session.title) || `${session.sessionId.slice(0, 8)}…`,
                lane,
                color: firstMember.color,
                x: override?.x ?? (Number.isFinite(folder.x) ? folder.x : firstMember.x),
                y: override?.y ?? (Number.isFinite(folder.y) ? folder.y : firstMember.y),
                label: folder.name || '卡片夹',
                folderName: folder.name || '卡片夹',
                title: `${session.title || session.sessionId.slice(0, 8)} · ${folder.name || '卡片夹'}（${members.length} 张）`,
                prompt: null,
                note: null,
                checkpoints: [],
                height: FOLDER_CARD_HEIGHT,
                onPath: members.some((member) => member.onPath),
                createdAt: members[0].createdAt ?? null,
              },
            })
          }
          if (inserts.length > 0) {
            const original = [...sessionCards]
            const remaining = original.filter((card) => !consumed.has(card.key))
            const positions = inserts
              .map((insert) => ({
                ...insert,
                position: original.slice(0, insert.index).filter((card) => !consumed.has(card.key)).length,
              }))
              .sort((left, right) => left.position - right.position)
            for (const insert of positions) remaining.splice(insert.position, 0, insert.card)
            sessionCards.length = 0
            sessionCards.push(...remaining)
            // `cards` is the global render list: replace the hidden member cards
            // with the folder card so the canvas actually collapses them.
            const visibleKeys = new Set(remaining.map((card) => card.key))
            for (let cardIndex = cards.length - 1; cardIndex >= 0; cardIndex -= 1) {
              if (cards[cardIndex].sessionId === session.sessionId && !visibleKeys.has(cards[cardIndex].key)) cards.splice(cardIndex, 1)
            }
            for (const card of remaining) {
              if (card.kind === 'folder' && !cards.some((existing) => existing.key === card.key)) cards.push(card)
            }
            // A folder replaces its member cards after the per-turn x walk. If
            // the user dragged that folder (usually the visible tail), cards
            // added afterwards must follow the folder's real position rather
            // than the old member slot; otherwise the link spans back to where
            // the folder used to be.
            let cursorX = null
            let cursorY = remaining[0]?.y ?? y
            for (const card of remaining) {
              const override = cardOverrides[card.key]
              const hasOverride = Boolean(override && Number.isFinite(override.x) && Number.isFinite(override.y))
              if (cursorX !== null) card.x = Math.max(card.x, cursorX)
              if (!hasOverride) card.y = cursorY
              cursorX = card.x + CARD_WIDTH + CARD_GAP_X
              cursorY = card.y
            }
          }
        }
        cardsBySession.set(session.sessionId, sessionCards)
        for (let index = 1; index < sessionCards.length; index += 1) {
          const from = sessionCards[index - 1]
          const to = sessionCards[index]
          links.push({
            key: `${session.sessionId}:chain:${index}`,
            kind: 'chain',
            current: onPath,
            color,
            d: connectorPath(
              { x: from.x + CARD_WIDTH, y: from.y + CARD_HEIGHT / 2 },
              { x: to.x, y: to.y + CARD_HEIGHT / 2 },
            ),
          })
        }
        if (forkCard && sessionCards.length > 0) {
          const first = sessionCards[0]
          links.push({
            key: `${session.sessionId}:fork`,
            kind: 'fork',
            current: onPath && currentPath.has(session.parentSessionId),
            color,
            d: connectorPath(
              { x: forkCard.x + CARD_WIDTH, y: forkCard.y + CARD_HEIGHT / 2 },
              { x: first.x, y: first.y + CARD_HEIGHT / 2 },
            ),
          })
        }
        if (sessionCards.length > 0) {
          lanes.push({
            key: `${session.sessionId}:lane`,
            sessionId: session.sessionId,
            title: session.title || `${session.sessionId.slice(0, 10)}…`,
            x: sessionCards[0].x,
            y: y - 26,
            width: Math.max(CARD_WIDTH, x - CARD_GAP_X - sessionCards[0].x),
            current: session.sessionId === currentSessionId,
            onPath,
            color,
          })
        }
      }
      const currentCards = cardsBySession.get(currentSessionId) ?? []
      const currentKey = currentCards.length > 0 ? currentCards[currentCards.length - 1].key : cards.length > 0 ? cards[cards.length - 1].key : null
      for (const card of cards) card.isCurrentPosition = card.key === currentKey
      const minX = cards.length === 0 ? 0 : Math.min(...cards.map((card) => card.x))
      const minY = cards.length === 0 ? 0 : Math.min(...cards.map((card) => card.y))
      const cardHeight = (card) => (card.kind === 'folder' && !card.expanded ? FOLDER_CARD_HEIGHT : CARD_HEIGHT)
      const maxX = cards.length === 0 ? 320 : Math.max(...cards.map((card) => card.x + CARD_WIDTH))
      const maxY = cards.length === 0 ? 220 : Math.max(...cards.map((card) => card.y + cardHeight(card)))
      // Cards may carry negative coordinates after a drag. The world layer keeps
      // a fixed origin (no per-frame offset feedback) so dragging behaves the
      // same in every direction; the camera translate reveals negative space.
      const width = maxX + CANVAS_PAD
      const height = maxY + CANVAS_PAD
      return { width, height, minX, minY, maxX, maxY, cards, links, lanes, byId, currentKey, truncated }
    }

    /** A cubic connector from one card edge to another. */
    function connectorPath(from, to) {
      const bend = Math.min(110, Math.max(36, Math.abs(to.x - from.x) * 0.2))
      return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`
    }

    /** One card of the conversation canvas. */
    function CanvasCard({ card, t, selectedKey, onSelect, onChat, onOpen, onBranch, onPrune, onNote, onDragStart, suppressClickRef, dropTargetKey, folding, onRewind }) {
      const files = (card.checkpoints ?? []).reduce(
        (total, checkpoint) => ({
          added: total.added + (checkpoint.files?.added ?? 0),
          modified: total.modified + (checkpoint.files?.modified ?? 0),
          deleted: total.deleted + (checkpoint.files?.deleted ?? 0),
        }),
        { added: 0, modified: 0, deleted: 0 },
      )
      const phaseChips = []
      for (const checkpoint of card.checkpoints ?? []) {
        if (checkpoint.phase === 'before') phaseChips.push('前')
        else if (checkpoint.phase === 'after') phaseChips.push('后')
        else if (checkpoint.phase === 'manual') phaseChips.push('手动')
        else if (checkpoint.phase === 'inherited') phaseChips.push('起点')
        else if (checkpoint.phase === 'safety') phaseChips.push('安全')
      }
      const hasSnapshot = (card.checkpoints ?? []).some((checkpoint) => checkpoint.hasSnapshot !== false && checkpoint.hasSnapshot)
      const branchTarget = [...(card.checkpoints ?? [])].reverse().find((checkpoint) => Number.isInteger(checkpoint.seq) && checkpoint.phase !== 'before')
      const consumeClick = () => {
        if (suppressClickRef?.current) {
          suppressClickRef.current = false
          return true
        }
        return false
      }
      return h(
        'article',
        {
          key: card.key,
          className: `tb-card${card.onPath ? ' onpath' : ''}${card.isCurrentPosition ? ' current' : ''}${card.key === selectedKey ? ' selected' : ''}${dropTargetKey === card.key ? ' tb-drop-target' : ''}${folding && (folding.sourceKey === card.key || folding.targetKey === card.key) ? ' tb-folding' : ''}`,
          'data-card-key': card.key,
          'data-card-kind': card.kind ?? 'turn',
          style: { left: card.x, top: card.y, '--tb-color': card.color },
          title: card.title,
          role: 'button',
          tabIndex: 0,
          'aria-label': card.title,
          onClick: (event) => {
            event.stopPropagation()
            if (consumeClick()) return
            onSelect(card.key)
            if (typeof onChat === 'function') onChat(card)
          },
          onDoubleClick: (event) => {
            event.stopPropagation()
            if (consumeClick()) return
            if (typeof onOpen === 'function') onOpen(card.sessionId)
          },
          onPointerDown: (event) => {
            if (typeof onDragStart === 'function') onDragStart(event, card)
          },
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              onSelect(card.key)
              if (typeof onChat === 'function') onChat(card)
            }
          },
        },
        h(
          'div',
          { className: 'tb-card-head' },
          h('span', { className: 'tb-card-badge' }, card.label),
          h('span', { className: 'tb-card-branch', title: card.sessionTitle, style: { color: card.color } }, card.sessionTitle),
          h('span', { className: 'tb-card-spacer' }),
          typeof onNote === 'function'
            ? h(
                'button',
                {
                  type: 'button',
                  className: `tb-card-editnote${card.note ? ' has' : ''}`,
                  title: t('note.title'),
                  'aria-label': t('note.title'),
                  onClick: (event) => {
                    event.stopPropagation()
                    onNote(card)
                  },
                },
                '📝',
              )
            : null,
          branchTarget && branchTarget.hasSnapshot === true && typeof onRewind === 'function'
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'tb-card-rewind',
                  title: t('panel.rewind'),
                  'aria-label': t('panel.rewind'),
                  onClick: (event) => {
                    event.stopPropagation()
                    onRewind(card, branchTarget)
                  },
                },
                '⏪',
              )
            : null,
          card.createdAt ? h('span', { className: 'tb-card-time' }, clock(card.createdAt)) : null,
          card.isCurrentPosition ? h('span', { className: 'tb-card-dot', title: t('panel.current') }) : null,
        ),
        h('div', { className: `tb-card-prompt${card.note ? ' withnote' : ''}` }, card.prompt || t('tree.noPrompt')),
        card.note ? h('div', { className: 'tb-card-note', title: card.note }, stripMarkdown(card.note)) : null,
        h(
          'div',
          { className: 'tb-card-foot' },
          ...phaseChips.map((chip, index) => h('span', { key: `phase-${index}`, className: 'tb-card-chip' }, chip)),
          files.added || files.modified || files.deleted
            ? h(
                'span',
                { className: 'tb-delta' },
                files.added ? h('span', { className: 'add' }, `+${files.added}`) : null,
                files.modified ? h('span', { className: 'mod' }, `~${files.modified}`) : null,
                files.deleted ? h('span', { className: 'del' }, `-${files.deleted}`) : null,
              )
            : null,
          card.manualCount ? h('span', { className: 'tb-card-chip manual' }, `手动×${card.manualCount}`) : null,
          hasSnapshot ? null : h('span', { className: 'tb-card-chip warn' }, t('detail.noSnapshot')),
          branchTarget && typeof onBranch === 'function'
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'tb-card-action',
                  title: t('tree.branchHint'),
                  onClick: (event) => {
                    event.stopPropagation()
                    onBranch(card, branchTarget)
                  },
                },
                `⑂ ${t('tree.branch')}`,
              )
            : null,
          branchTarget && typeof onPrune === 'function'
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'tb-card-action danger',
                  title: t('tree.pruneHint'),
                  onClick: (event) => {
                    event.stopPropagation()
                    onPrune(card, branchTarget)
                  },
                },
                `✕ ${t('tree.prune')}`,
              )
            : null,
        ),
      )
    }

    /** One collapsed card folder: compact, with member labels and an unpack action. */
    function CanvasFolderCard({
      card,
      t,
      onDragStart,
      onUnpackFolder,
      dropTargetKey,
      folding,
      expanded,
      onToggleFolder,
      onMemberDragStart,
      suppressClickRef,
      renaming,
      renameDraft,
      onRenameStart,
      onRenameChange,
      onRenameCommit,
      onRenameCancel,
    }) {
      const members = card.members ?? []
      return h(
        'article',
        {
          key: card.key,
          className: `tb-card folder${expanded ? ' expanded' : ''}${dropTargetKey === card.key ? ' tb-drop-target' : ''}${folding && (folding.sourceKey === card.key || folding.targetKey === card.key) ? ' tb-folding' : ''}`,
          style: { left: card.x, top: card.y, '--tb-color': card.color },
          title: card.title,
          'data-card-key': card.key,
          'data-card-kind': 'folder',
          onPointerDown: (event) => {
            if (typeof onDragStart === 'function') onDragStart(event, card)
          },
          onClick: (event) => {
            event.stopPropagation()
            if (suppressClickRef?.current) {
              suppressClickRef.current = false
              return
            }
            if (typeof onToggleFolder === 'function') onToggleFolder(card.folderId)
          },
        },
        h(
          'div',
          { className: 'tb-card-head' },
          h('span', { className: 'tb-card-badge' }, '📁'),
          renaming
            ? h('input', {
                className: 'tb-folder-name-input',
                value: renameDraft ?? '',
                placeholder: t('tree.folderNamePlaceholder'),
                autoFocus: true,
                'aria-label': t('tree.folderRename'),
                onPointerDown: (event) => event.stopPropagation(),
                onChange: (event) => onRenameChange?.(event.target.value),
                onKeyDown: (event) => {
                  event.stopPropagation()
                  if (isComposingKey(event)) return
                  if (event.key === 'Enter') onRenameCommit?.()
                  else if (event.key === 'Escape') onRenameCancel?.()
                },
                onBlur: () => onRenameCommit?.(),
              })
            : h('span', { className: 'tb-folder-name', title: card.folderName || '卡片夹' }, card.folderName || '卡片夹'),
          h('span', { className: 'tb-card-spacer' }),
          !renaming && typeof onRenameStart === 'function'
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'tb-folder-rename',
                  title: t('tree.folderRename'),
                  onPointerDown: (event) => event.stopPropagation(),
                  onClick: (event) => {
                    event.stopPropagation()
                    onRenameStart(card.folderId)
                  },
                },
                '✎',
              )
            : null,
          card.createdAt ? h('span', { className: 'tb-card-time' }, clock(card.createdAt)) : null,
        ),
        expanded
          ? h(
              'div',
              { className: 'tb-folder-expanded' },
              h('div', { className: 'tb-folder-hint' }, t('tree.folderMemberDrag')),
              ...members.map((member) =>
                h(
                  'div',
                  {
                    key: member.key,
                    className: 'tb-folder-row',
                    title: member.prompt || member.title,
                    'data-member-key': member.key,
                    onPointerDown: (event) => {
                      if (typeof onMemberDragStart === 'function') onMemberDragStart(event, card, member)
                    },
                  },
                  h('span', { className: 'tb-folder-row-label' }, member.label),
                  h('span', { className: 'tb-folder-row-prompt' }, stripMarkdown(member.prompt || member.title || '')),
                ),
              ),
            )
          : h(
              'div',
              { className: 'tb-folder-members' },
              ...members.slice(0, 4).map((member) =>
                h(
                  'div',
                  { key: member.key, className: 'tb-folder-member', title: `${member.label}${member.prompt ? ` · ${stripMarkdown(member.prompt)}` : ''}` },
                  `${member.label}${member.prompt ? ` · ${stripMarkdown(member.prompt).slice(0, 36)}` : ''}`,
                ),
              ),
              members.length > 4 ? h('div', { className: 'tb-folder-member more' }, `+${members.length - 4}`) : null,
            ),
        h(
          'div',
          { className: 'tb-card-foot' },
          h(
            'button',
            {
              type: 'button',
              className: 'tb-card-action',
              title: expanded ? t('tree.folderCollapse') : t('tree.folderExpand'),
              onClick: (event) => {
                event.stopPropagation()
                if (typeof onToggleFolder === 'function') onToggleFolder(card.folderId)
              },
            },
            expanded ? `▴ ${t('tree.folderCollapse')}` : `▾ ${t('tree.folderExpand')}`,
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tb-card-action',
              title: t('tree.unpackHint'),
              onClick: (event) => {
                event.stopPropagation()
                if (typeof onUnpackFolder === 'function') onUnpackFolder(card.folderId)
              },
            },
            `↔ ${t('tree.unpack')}`,
          ),
        ),
      )
    }

    /** Render the pannable/zoomable conversation canvas. */
    function TreeCanvas({
      layout,
      t,
      selectedKey,
      onSelect,
      onChat,
      onOpen,
      onBranch,
      onNote,
      onDragStart,
      onUnpackFolder,
      dropTargetKey,
      folding,
      onRewind,
      expandedFolderId,
      onToggleFolder,
      onMemberDragStart,
      renamingFolderId,
      folderNameDraft,
      doodleMode,
      doodles,
      onToggleDoodle,
      onClearDoodles,
      onDoodlePointerDown,
      onRenameStart,
      onRenameChange,
      onRenameCommit,
      onRenameCancel,
      onResetLayout,
      autoPan,
      panSpeed,
      onToggleAutoPan,
      onCyclePanSpeed,
      expanded,
      onToggleExpand,
      onPrune,
      suppressClickRef,
      viewportRef,
      worldRef,
      onPointerDown,
      onZoomIn,
      onZoomOut,
      onFit,
      zoom,
    }) {
      if (!layout || layout.cards.length === 0) {
        return h('div', { className: 'tb-empty' }, t('tree.empty'))
      }
      return h(
        'div',
        { className: `tb-canvas${expanded ? ' expanded' : ''}`, ref: viewportRef, onPointerDown },
        h(
          'div',
          { className: 'tb-canvas-toolbar' },
          h('button', { type: 'button', className: 'tb-canvas-btn', title: t('tree.zoomOut'), onClick: onZoomOut }, '−'),
          h('button', { type: 'button', className: 'tb-canvas-btn', title: t('tree.resetZoom'), onClick: onFit }, `${Math.round(zoom * 100)}%`),
          h('button', { type: 'button', className: 'tb-canvas-btn', title: t('tree.zoomIn'), onClick: onZoomIn }, '+'),
          h('button', { type: 'button', className: 'tb-canvas-btn', title: t('tree.fit'), onClick: onFit }, t('tree.fitShort')),
          h(
            'button',
            {
              type: 'button',
              className: `tb-canvas-btn${autoPan ? '' : ' off'}`,
              title: t('tree.autoPanHint'),
              'aria-pressed': autoPan,
              onClick: onToggleAutoPan,
            },
            autoPan ? t('tree.autoPanOn') : t('tree.autoPanOff'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: `tb-canvas-btn${panSpeed === 'fast' ? ' on' : ''}`,
              title: t('tree.panSpeedHint'),
              onClick: onCyclePanSpeed,
            },
            panSpeed === 'slow' ? t('tree.panSpeedSlow') : panSpeed === 'fast' ? t('tree.panSpeedFast') : t('tree.panSpeedNormal'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: `tb-canvas-btn${doodleMode ? ' on' : ''}`,
              title: t('tree.doodleHint'),
              'aria-pressed': doodleMode === true,
              onClick: onToggleDoodle,
            },
            doodleMode ? `✏️ ${t('tree.doodleOn')}` : `✏️ ${t('tree.doodleOff')}`,
          ),
          doodleMode
            ? h('button', { type: 'button', className: 'tb-canvas-btn', title: t('tree.doodleClear'), onClick: onClearDoodles }, `🧽 ${t('tree.doodleClear')}`)
            : null,
          h('button', { type: 'button', className: 'tb-canvas-btn', title: t('tree.resetLayoutHint'), onClick: onResetLayout }, t('tree.resetLayout')),
          h('button', { type: 'button', className: 'tb-canvas-btn', title: t('tree.expandHint'), onClick: onToggleExpand }, expanded ? '⤡' : '⤢'),
          h('span', { className: 'tb-canvas-hint' }, t('tree.folderHint')),
        ),
        h(
          'div',
          {
            className: 'tb-world',
            ref: worldRef,
            style: { width: layout.width, height: layout.height },
          },
          h(
            'svg',
            { className: 'tb-world-links', width: layout.width, height: layout.height, 'aria-hidden': true },
            ...layout.links.map((link) =>
              h('path', {
                key: link.key,
                className: `tb-link${link.current ? ' current' : ''}${link.kind === 'fork' ? ' fork' : ''}`,
                d: link.d,
                style: { stroke: link.color },
              }),
            ),
          ),
          (() => {
            const targetCard = dropTargetKey ? layout.cards.find((card) => card.key === dropTargetKey) : null
            if (!targetCard) return null
            return h(
              'div',
              {
                className: 'tb-folder-slot',
                style: {
                  left: targetCard.x - 5,
                  top: targetCard.y - 5,
                  width: CARD_WIDTH + 10,
                  height: (targetCard.kind === 'folder' ? FOLDER_CARD_HEIGHT : CARD_HEIGHT) + 10,
                },
                'aria-hidden': true,
              },
              h('span', null, t('tree.folderDropHint')),
            )
          })(),
          h(
            'svg',
            {
              className: `tb-tree-doodles${doodleMode ? ' active' : ''}`,
              width: layout.width,
              height: layout.height,
              style: { pointerEvents: doodleMode ? 'auto' : 'none', cursor: doodleMode ? 'crosshair' : 'default' },
              onPointerDown: (event) => {
                if (!doodleMode) return
                event.stopPropagation()
                onDoodlePointerDown?.(event)
              },
            },
            ...(doodles ?? []).map((stroke, index) =>
              h('path', {
                key: `doodle-${index}`,
                d: smoothStrokePath(stroke.points),
                fill: 'none',
                stroke: stroke.color || '#ff5f56',
                strokeWidth: stroke.width || 3,
                strokeLinecap: 'round',
                strokeLinejoin: 'round',
                opacity: 0.9,
              }),
            ),
            doodleMode ? h('rect', { x: 0, y: 0, width: layout.width, height: layout.height, fill: 'transparent' }) : null,
          ),
          ...layout.cards.map((card) =>
            card.kind === 'folder'
              ? CanvasFolderCard({
                  card,
                  t,
                  onDragStart,
                  onUnpackFolder,
                  dropTargetKey,
                  folding,
                  expanded: expandedFolderId === card.folderId,
                  onToggleFolder,
                  onMemberDragStart,
                  suppressClickRef,
                  renaming: renamingFolderId === card.folderId,
                  renameDraft: folderNameDraft,
                  onRenameStart,
                  onRenameChange,
                  onRenameCommit,
                  onRenameCancel,
                })
              : CanvasCard({ card, t, selectedKey, onSelect, onChat, onOpen, onBranch, onPrune, onNote, onDragStart, suppressClickRef, dropTargetKey, folding, onRewind }),
          ),
        ),
      )
    }


    /** Checkpoint action rows for one canvas card. */
    function checkpointRows({ node, t, act, busy, gitOff, session, currentSessionId }) {
      const baseDisabled = busy !== '' || node.sessionId !== currentSessionId || session?.running === true
      const reason = busy !== ''
        ? t('panel.reasonBusy')
        : node.sessionId !== currentSessionId
          ? t('detail.notCurrent')
          : session?.running
            ? t('detail.running')
            : ''
      const rows = []
      for (const checkpoint of node.checkpoints ?? []) {
        const label =
          checkpoint.phase === 'before'
            ? t('detail.before')
            : checkpoint.phase === 'after'
              ? t('detail.after')
              : checkpoint.phase === 'safety'
                ? t('detail.safety')
                : checkpoint.phase === 'inherited'
                  ? t('detail.start')
                  : checkpoint.phase === 'manual'
                    ? t('detail.manual')
                    : checkpoint.phase
        const canFiles = checkpoint.hasSnapshot === true && !gitOff
        const canBranch = Number.isInteger(checkpoint.seq)
        const afterLike = checkpoint.phase !== 'before'
        const files = checkpoint.files
        const capped = files?.truncated ? '+' : ''
        rows.push(
          h(
            'div',
            { key: checkpoint.id, className: 'tb-cp-row' },
            h(
              'div',
              { className: 'tb-cp-head' },
              h('span', { className: 'tb-cp-phase' }, label),
              checkpoint.createdAt ? h('span', { className: 'tb-muted tb-small' }, clock(checkpoint.createdAt)) : null,
              checkpoint.hasSnapshot === false ? h('span', { className: 'tb-chip warn' }, t('detail.noSnapshot')) : null,
              files
                ? h(
                    'span',
                    { className: 'tb-delta', title: t('panel.filesCapped') },
                    files.added ? h('span', { className: 'add' }, `+${files.added}${capped}`) : null,
                    files.modified ? h('span', { className: 'mod' }, `~${files.modified}${capped}`) : null,
                    files.deleted ? h('span', { className: 'del' }, `-${files.deleted}${capped}`) : null,
                  )
                : null,
              h(
                'span',
                { className: 'tb-actions' },
                afterLike && canFiles && canBranch
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'tb-btn danger',
                        disabled: baseDisabled,
                        title: reason || t('panel.rewind'),
                        onClick: () => act('rewind', checkpoint),
                      },
                      t('panel.rewind'),
                    )
                  : null,
                canFiles
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'tb-btn',
                        disabled: baseDisabled,
                        title: reason || t('panel.rewindFiles'),
                        onClick: () => act('restore-files', checkpoint),
                      },
                      t('panel.rewindFiles'),
                    )
                  : null,
                afterLike && canBranch
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'tb-btn',
                        disabled: baseDisabled,
                        title: reason || t('panel.branchOnly'),
                        onClick: () => act('rewind', checkpoint, 'branch-only'),
                      },
                      t('panel.branchOnly'),
                    )
                  : null,
              ),
            ),
            checkpoint.phase === 'before' ? h('div', { className: 'tb-ws-hint' }, t('detail.beforeHint')) : null,
          ),
        )
      }
      return rows
    }

    /** Detail card for the selected canvas card. */
    function renderCheckpointDetail({ node, layout, t, act, busy, gitOff, currentSessionId, onNote }) {
      if (!node) return h('div', { className: 'tb-detail' }, h('div', { className: 'tb-ws-hint' }, t('detail.empty')))
      const session = layout?.byId?.get(node.sessionId)
      const title =
        node.kind === 'turn'
          ? format(t('detail.turn'), { turn: node.turn })
          : node.kind === 'start'
            ? t('detail.start')
            : t('detail.manual')
      return h(
        'div',
        { className: 'tb-detail' },
        h(
          'div',
          { className: 'tb-detail-head' },
          h('span', { className: 'tb-detail-title' }, `${session?.title || node.sessionId.slice(0, 10)} · ${title}`),
          node.onPath ? h('span', { className: 'tb-chip ok' }, t('panel.current')) : null,
        ),
        node.prompt ? h('div', { className: 'tb-detail-prompt' }, `“${node.prompt}”`) : null,
        node.note
          ? h(
              'div',
              { className: 'tb-detail-note' },
              h('div', { className: 'tb-ws-hint' }, t('note.title')),
              h('div', { className: 'tb-md' }, ...renderMarkdown(node.note, 'detail-note')),
            )
          : null,
        h(
          'button',
          { type: 'button', className: 'tb-btn', disabled: busy !== '', onClick: () => onNote?.(node) },
          node.note ? `${t('note.title')} ✎` : `+ ${t('panel.note')}`,
        ),
        ...checkpointRows({ node, t, act, busy, gitOff, session, currentSessionId }),
      )
    }

    /** Extract text from one model/user message's content blocks. */
    function messageTextOf(message) {
      const blocks = Array.isArray(message?.content) ? message.content : []
      const parts = []
      for (const block of blocks) {
        if (!block || typeof block !== 'object') continue
        if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
        else if (block.type === 'image') parts.push('[image]')
        else if (block.type === 'file') parts.push('[file]')
      }
      return parts.join('\n\n').trim()
    }

    /** Whether a key event belongs to an active IME composition. */
    function isComposingKey(event) {
      return Boolean(event?.nativeEvent?.isComposing || event?.nativeEvent?.keyCode === 229 || event?.keyCode === 229 || event?.isComposing)
    }

    /** Durable Session events from an event-window snapshot. */
    function durableSessionEvents(entries) {
      return (Array.isArray(entries) ? entries : [])
        .map((entry) => (entry?.type === 'event' ? entry.event : null))
        .filter(Boolean)
    }

    /** Messages belonging to one turn number, in conversation order. */
    function turnConversation(events, turn) {
      if (!Number.isInteger(turn)) return []
      const start = events.find((event) => event.type === 'turn/start' && event.data?.turn === turn)
      if (!start) return []
      const later = events.find((event) => event.type === 'turn/start' && event.seq > start.seq)
      const endSeq = later?.seq ?? Infinity
      const messages = []
      for (const event of events) {
        if (!Number.isInteger(event.seq) || event.seq < start.seq || event.seq >= endSeq) continue
        if (event.type === 'user/message' && event.data?.source?.kind === 'user') {
          const text = messageTextOf(event.data)
          if (text !== '') messages.push({ role: 'user', text, seq: event.seq })
        } else if (event.type === 'assistant/message') {
          const text = messageTextOf(event.data?.message)
          if (text !== '') messages.push({ role: 'assistant', text, seq: event.seq })
        }
      }
      return messages
    }

    /** Best turn number for a card without an explicit turn (manual/start cards). */
    function turnForCheckpoint(events, checkpoint) {
      if (!checkpoint) return null
      const seq = Number.isInteger(checkpoint.seq) ? checkpoint.seq : Infinity
      let best = null
      for (const event of events) {
        if (event.type !== 'turn/start' || !Number.isInteger(event.data?.turn)) continue
        if (event.seq <= seq) best = event.data.turn
        else break
      }
      return best
    }

    /** Whether a card is the last card of the current session's branch. */
    function cardIsTail(card, layout, data) {
      if (!card || card.kind === 'folder' || !layout || !data) return false
      if (String(card.sessionId) !== String(data.currentSessionId)) return false
      const cards = (layout.cards ?? []).filter((entry) => entry.kind !== 'folder' && String(entry.sessionId) === String(card.sessionId))
      const last = cards[cards.length - 1]
      return Boolean(last && last.key === card.key)
    }

    /* ---------------------------------------------------------------- */
    /* panel                                                             */
    /* ---------------------------------------------------------------- */

    function TimebackPanel(props) {
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
      const t = typeof props?.t === 'function' ? props.t : (key) => key
      const [state, setState] = React.useState({ loading: true, data: null, error: null })
      const [tick, setTick] = React.useState(0)
      const [busy, setBusy] = React.useState('')
      const [feedback, setFeedback] = React.useState(null)

      React.useEffect(() => {
        if (!feedback) return undefined
        if (feedback.tone === 'err' || feedback.tone === 'warn') return undefined
        // Actionable successes (open branch / undo restore) stay longer; plain
        // toasts such as "卡片记录已保存" disappear on their own.
        const actionable = Boolean(feedback.childSessionId || feedback.safetyCheckpointId || feedback.pruneCandidate)
        const timer = window.setTimeout(() => {
          setFeedback((current) => (current === feedback ? null : current))
        }, actionable ? 8000 : 3500)
        return () => window.clearTimeout(timer)
      }, [feedback])
      const [view, setView] = React.useState('tree')
      const [workspaceOpen, setWorkspaceOpen] = React.useState(false)
      const [renamingFolderId, setRenamingFolderId] = React.useState(null)
      const [folderNameDraft, setFolderNameDraft] = React.useState('')
      const [doodleMode, setDoodleMode] = React.useState(false)
      const [doodles, setDoodles] = React.useState([])
      const doodlesRef = React.useRef([])
      const [selectedKey, setSelectedKey] = React.useState(null)
      const [zoom, setZoom] = React.useState(1)
      const [canvasExpanded, setCanvasExpanded] = React.useState(false)
      const [autoPan, setAutoPan] = React.useState(() => {
        try {
          const raw = window.localStorage.getItem('dsh-timeback:auto-pan')
          return raw === null ? true : raw === '1'
        } catch {
          return true
        }
      })
      const autoPanRef = React.useRef(autoPan)
      autoPanRef.current = autoPan
      const [panSpeed, setPanSpeed] = React.useState(() => {
        try {
          const raw = window.localStorage.getItem('dsh-timeback:auto-pan-speed')
          return raw === 'slow' || raw === 'fast' ? raw : 'normal'
        } catch {
          return 'normal'
        }
      })
      const panSpeedRef = React.useRef(panSpeed)
      panSpeedRef.current = panSpeed
      const [noteEditor, setNoteEditor] = React.useState(null)
      const [chat, setChat] = React.useState(null)
      const [branchPrompt, setBranchPrompt] = React.useState(null)
      const [confirmDialog, setConfirmDialog] = React.useState(null)
      const confirmResolveRef = React.useRef(null)
      const [constraintEditor, setConstraintEditor] = React.useState(null)
      /** Ask for a destructive confirmation; Desktop windows can suppress native
       * script dialogs, so use the in-app dialog there unconditionally. */
      const askConfirm = (message) => {
        try {
          if (!globalThis.dshDesktop && typeof window.confirm === 'function') {
            const answer = window.confirm(message)
            if (typeof answer === 'boolean') return Promise.resolve(answer)
          }
        } catch {
          // Fall through to the in-app dialog.
        }
        return new Promise((resolve) => {
          confirmResolveRef.current = resolve
          setConfirmDialog({ message })
        })
      }
      const settleConfirm = (value) => {
        const resolve = confirmResolveRef.current
        confirmResolveRef.current = null
        setConfirmDialog(null)
        if (typeof resolve === 'function') resolve(value)
      }
      const viewportRef = React.useRef(null)
      const worldRef = React.useRef(null)
      const cameraRef = React.useRef({ x: 0, y: 0, scale: 1 })
      const fittedRef = React.useRef('')
      const layoutRef = React.useRef(null)
      const applyCameraRef = React.useRef(() => {})
      const [positions, setPositions] = React.useState({})
      const positionsRef = React.useRef({})
      const [folders, setFolders] = React.useState([])
      const foldersRef = React.useRef([])
      const [dropTargetKey, setDropTargetKey] = React.useState(null)
      const dropTargetRef = React.useRef(null)
      const [folding, setFolding] = React.useState(null)
      const foldTimerRef = React.useRef(null)
      const [expandedFolderId, setExpandedFolderId] = React.useState(null)
      const [folderGhost, setFolderGhost] = React.useState(null)
      const suppressClickRef = React.useRef(false)
      const draggingRef = React.useRef(false)
      const busyRef = React.useRef('')
      const currentCardRef = React.useRef(null)
      const scrolledFor = React.useRef('')

      React.useEffect(() => {
        setState({ loading: true, data: null, error: null })
        setFeedback(null)
        setBusy('')
        setSelectedKey(null)
        setChat(null)
        setBranchPrompt(null)
        setConfirmDialog(null)
        if (confirmResolveRef.current) {
          const resolve = confirmResolveRef.current
          confirmResolveRef.current = null
          resolve(false)
        }
        setConstraintEditor(null)
        busyRef.current = ''
        cameraRef.current = { x: 0, y: 0, scale: 1 }
        fittedRef.current = ''
      }, [sessionId])

      React.useEffect(() => {
        if (!sessionId) return undefined
        let disposed = false
        let controller = null
        const load = async (silent) => {
          if (busyRef.current !== '') return
          if (controller) controller.abort()
          controller = new AbortController()
          if (!silent) setState((previous) => ({ ...previous, loading: true }))
          try {
            const response = await fetch(`${API}/tree?session=${encodeURIComponent(sessionId)}`, {
              credentials: 'same-origin',
              headers: { accept: 'application/json' },
              signal: controller.signal,
            })
            const body = await response.json()
            if (disposed) return
            if (!response.ok || body?.ok === false) throw new Error(body?.error || `HTTP ${response.status}`)
            if (body.currentSessionId !== sessionId) return
            setState({ loading: false, data: body, error: null })
            if (scrolledFor.current !== sessionId) {
              scrolledFor.current = sessionId
              window.setTimeout(() => {
                try {
                  currentCardRef.current?.scrollIntoView({ block: 'nearest' })
                } catch {
                  // Scrolling is a convenience.
                }
              }, 30)
            }
          } catch (error) {
            if (disposed || error?.name === 'AbortError') return
            setState((previous) => ({ ...previous, loading: false, error: error?.message || String(error) }))
          }
        }
        load(false)
        const timer = setInterval(() => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
          load(true)
        }, REFRESH_MS)
        const onVisible = () => {
          if (typeof document !== 'undefined' && document.visibilityState === 'visible') load(true)
        }
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible)
        return () => {
          disposed = true
          clearInterval(timer)
          if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible)
          if (controller) controller.abort()
        }
      }, [sessionId, tick])

      const disabledReason = (session) => {
        if (busy !== '') return t('panel.reasonBusy')
        if (session && !session.isCurrent) return t('panel.reasonNotCurrent')
        if (session?.running) return t('panel.reasonRunning')
        return ''
      }

      const runAct = async (action, checkpoint, mode, targetSessionId, existingChildSessionId, branchName = '') => {
        const data = state.data
        if (!data || data.currentSessionId !== sessionId) return
        const actionSessionId = targetSessionId || sessionId
        const busyKey = checkpoint ? checkpoint.id : action
        setBusy(busyKey)
        busyRef.current = busyKey
        setFeedback(null)
        try {
          if (action === 'checkpoint') {
            await request('action', { method: 'POST', body: { action: 'checkpoint', sessionId } })
            setFeedback({ tone: 'ok', text: t('panel.doneCheckpoint') })
          } else {
            let body
            if (action === 'prune') {
              body = {
                action: 'prune',
                sessionId: actionSessionId,
                checkpointId: checkpoint.id,
                mode: mode === 'branch-only' ? 'branch-only' : 'branch-and-files',
                ...(existingChildSessionId ? { childSessionId: existingChildSessionId } : {}),
              }
            } else {
              const isFileAction = action === 'restore-files' || mode === 'files-only'
              body = { action: isFileAction ? 'restore-files' : 'rewind', sessionId: actionSessionId, checkpointId: checkpoint.id }
              if (mode) body.mode = mode
              if (branchName) body.name = branchName
            }
            const result = await request('action', { method: 'POST', body })
            let tone = 'ok'
            const details = []
            if (result.restore) {
              details.push(format(t('panel.doneRestore'), { restored: result.restore.restored ?? 0, deleted: result.restore.deleted ?? 0 }))
              if (result.restore.scoped) details.push(t('panel.scopedRestore'))
              if (Array.isArray(result.restore.protectedPaths) && result.restore.protectedPaths.length > 0) {
                details.push(format(t('panel.scopedProtected'), { count: result.restore.protectedPaths.length }))
              }
              if (result.restore.reason === 'attribution-truncated' || result.restore.reason === 'safety-undo-unattributed') {
                tone = 'warn'
                details.push(t('panel.scopedUnavailable'))
              }
              if (Array.isArray(result.restore.failed) && result.restore.failed.length > 0) {
                tone = 'warn'
                details.push(format(t('panel.failedPaths'), { count: result.restore.failed.length }))
              }
              if (result.restore.skipped > 0) {
                tone = 'warn'
                details.push(format(t('panel.keptFiles'), { count: result.restore.skipped }))
              }
            }
            if (action === 'prune') {
              const archived = Array.isArray(result.archived) ? result.archived.length : 0
              if (archived > 0) details.push(format(t('panel.pruneArchived'), { count: archived }))
              if (Array.isArray(result.failed) && result.failed.length > 0) {
                tone = 'warn'
                details.push(format(t('panel.pruneFailed'), { count: result.failed.length }))
              }
              const ignoredCleanup = result.ignoredCleanup
              if (ignoredCleanup?.moved > 0) details.push(format(t('panel.pruneIgnoredMoved'), { count: ignoredCleanup.moved }))
              else if (ignoredCleanup?.skippedReason === 'ignored-files-too-many' && ignoredCleanup.candidates > 0) {
                tone = 'warn'
                details.push(format(t('panel.pruneIgnoredSkipped'), { count: ignoredCleanup.candidates }))
              } else if (ignoredCleanup?.skippedReason === 'other-branches') {
                details.push(t('panel.pruneIgnoredOtherBranches'))
              }
              details.push(t('panel.donePrune'))
            } else if (result.childSessionId) {
              details.push(t('panel.doneBranch'))
            }
            if (result.safetyCheckpointId) details.push(t('panel.safetySaved'))
            if (result.warning) details.push(result.warning)
            const pruneCandidate =
              action === 'rewind' && result.childSessionId ? { sessionId: actionSessionId, checkpoint } : null
            setFeedback({
              tone,
              text: details.join(' · '),
              childSessionId: result.childSessionId,
              safetyCheckpointId: result.safetyCheckpointId,
              pruneCandidate,
            })
            // Rewinding must actually take the user to the truncated conversation.
            // Keeping the old source Session in the main chat made the model
            // still see every later turn even though the branch was created.
            if ((action === 'prune' || action === 'rewind') && result.childSessionId) {
              const opened = await openChild(result.childSessionId)
              if (!opened) {
                setFeedback((current) =>
                  current ? { ...current, tone: 'warn', text: `${current.text} · ${t('panel.openChildFailed')}` } : current,
                )
              }
            }
            if (action === 'rewind' || action === 'prune') {
              try {
                window.dispatchEvent(new CustomEvent('dsh-timeback:board-changed'))
              } catch {
                // The board tab simply refreshes on its next open.
              }
            }
          }
          setTick((value) => value + 1)
        } catch (error) {
          setFeedback({ tone: 'err', text: t('panel.errorCode').replace('{error}', error?.message || String(error)).replace('{code}', error?.code || 'timeback/failed') })
        } finally {
          setBusy('')
          busyRef.current = ''
        }
      }

      const act = async (action, checkpoint, mode, targetSessionId, existingChildSessionId) => {
        const data = state.data
        if (!data || data.currentSessionId !== sessionId) return
        const actionSessionId = targetSessionId || sessionId
        const who = checkpoint ? checkpointName(checkpoint, t) : ''
        let message
        if (action === 'checkpoint') message = t('panel.confirmCheckpoint')
        else if (action === 'prune') message = format(t('panel.confirmPrune'), { who })
        else if (mode === 'branch-only') message = format(t('panel.confirmBranchOnly'), { who })
        else if (action === 'restore-files') message = format(t('panel.confirmFiles'), { who, warning: t('panel.deleteWarning') })
        else message = format(t('panel.confirmRewind'), { who, warning: t('panel.deleteWarning') })
        if (action === 'rewind' && mode !== 'files-only') {
          // One dialog for both the warning and the branch name: desktop webviews
          // do not support window.prompt and a second modal is easy to miss.
          const source = (data.sessions ?? []).find((entry) => entry.sessionId === actionSessionId)
          const suffix = Number.isInteger(checkpoint?.turn) ? ` · T${checkpoint.turn}` : ''
          const fallbackName = `${source?.title || t('panel.branch')} · ${t('panel.branch')}${suffix}`
          setBranchPrompt({
            action,
            checkpoint,
            mode,
            targetSessionId,
            existingChildSessionId,
            defaultName: fallbackName,
            name: fallbackName,
            message,
          })
          return
        }
        if (!(await askConfirm(message))) return
        await runAct(action, checkpoint, mode, targetSessionId, existingChildSessionId, '')
      }

      const confirmBranchPrompt = async () => {
        const prompt = branchPrompt
        if (!prompt) return
        setBranchPrompt(null)
        const name = String(prompt.name ?? '').trim() || prompt.defaultName
        await runAct(prompt.action, prompt.checkpoint, prompt.mode, prompt.targetSessionId, prompt.existingChildSessionId, name)
      }

      const toggleWorkspace = async (enabled, explicitCwd) => {
        if (busyRef.current !== '') return
        const data = state.data
        const targetCwd = explicitCwd ?? data?.workspace?.cwd
        setBusy('workspace')
        busyRef.current = 'workspace'
        setFeedback(null)
        try {
          const result = await request('action', {
            method: 'POST',
            body: {
              action: 'set-workspace',
              ...(explicitCwd ? { cwd: explicitCwd } : { sessionId }),
              enabled,
            },
          })
          const stillOn = result?.workspace?.enabled === true
          setFeedback(
            stillOn
              ? { tone: 'warn', text: t('panel.workspaceStillOn') }
              : { tone: 'ok', text: enabled ? t('panel.workspaceEnabled') : t('panel.workspaceDisabled') },
          )
          setTick((value) => value + 1)
          return result
        } catch (error) {
          setFeedback({ tone: 'err', text: t('panel.errorCode').replace('{error}', error?.message || String(error)).replace('{code}', error?.code || 'timeback/failed') })
        } finally {
          setBusy('')
          busyRef.current = ''
        }
        return null
      }

      const openChild = async (childSessionId) => {
        // The child was created on the Host. `refresh()` may return an in-flight
        // refresh that started before the fork, so wait once and then ask again
        // if the new id is still absent from the catalog snapshot.
        let catalogued = true
        try {
          if (typeof sessionApi?.refresh === 'function') await sessionApi.refresh()
          const catalog = sessionApi?.list
          const snapshot = typeof catalog?.getSnapshot === 'function' ? catalog.getSnapshot() : catalog?.snapshot
          if (Array.isArray(snapshot?.ids)) {
            catalogued = snapshot.ids.includes(childSessionId)
            if (!catalogued && typeof sessionApi?.refresh === 'function') {
              await sessionApi.refresh()
              const next = typeof catalog?.getSnapshot === 'function' ? catalog.getSnapshot() : catalog?.snapshot
              catalogued = Array.isArray(next?.ids) ? next.ids.includes(childSessionId) : true
            }
          }
        } catch {
          // The branch still exists; opening may work without the refresh.
        }
        try {
          if (typeof openSessionBridge === 'function') return catalogued && openSessionBridge(childSessionId) !== false
        } catch {
          // Navigation is a convenience; the branch already exists.
        }
        return false
      }

      /** Apply the current camera to the world layer. */
      const applyCamera = (announceZoom) => {
        const world = worldRef.current
        if (world) {
          const camera = cameraRef.current
          // Snap the translation to real device pixels. A fractional CSS px
          // offset makes the browser rasterize every card's text on a half pixel,
          // which is what looks "糊" on desktop WebViews.
          const ratio = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
          const snap = (value) => Math.round(value * ratio) / ratio
          world.style.transform = `translate(${snap(camera.x)}px, ${snap(camera.y)}px) scale(${camera.scale})`
        }
        if (announceZoom) setZoom(cameraRef.current.scale)
      }
      applyCameraRef.current = () => applyCamera(true)

      /** Fit the layout into the viewport. */
      const fitCanvas = () => {
        const viewport = viewportRef.current
        const current = layoutRef.current
        if (!viewport || !current || current.cards.length === 0) return
        const width = viewport.clientWidth || 360
        const height = viewport.clientHeight || 320
        const spanX = Math.max(1, current.maxX - current.minX)
        const spanY = Math.max(1, current.maxY - current.minY)
        let scale = Math.min(1.15, Math.max(0.35, Math.min((width - 28) / spanX, (height - 28) / spanY)))
        // Prefer exactly 1x (crisp text) when the content almost fits; otherwise
        // quantize to 2 decimals so the world transform is not a repeating float.
        if (scale >= 0.92 && scale <= 1.15) scale = 1
        else scale = Math.round(scale * 100) / 100
        cameraRef.current = {
          scale,
          x: (width - spanX * scale) / 2 - current.minX * scale,
          y: (height - spanY * scale) / 2 - current.minY * scale,
        }
        applyCamera(true)
      }

      /** Zoom around one viewport point. */
      const zoomAtPoint = (px, py, factor) => {
        const camera = cameraRef.current
        const next = Math.min(1.9, Math.max(0.28, camera.scale * factor))
        const ratio = next / camera.scale
        cameraRef.current = { scale: next, x: px - (px - camera.x) * ratio, y: py - (py - camera.y) * ratio }
        applyCamera(true)
      }

      /** Zoom around the viewport centre (toolbar buttons). */
      const zoomCanvas = (factor) => {
        const viewport = viewportRef.current
        if (!viewport) return
        zoomAtPoint((viewport.clientWidth || 360) / 2, (viewport.clientHeight || 320) / 2, factor)
      }

      /** Pointer drag on empty canvas pans the world layer. */
      const onCanvasPointerDown = (event) => {
        if (event.button !== 0) return
        const target = event.target
        if (target?.closest?.('.tb-card') || target?.closest?.('.tb-canvas-toolbar')) return
        const viewport = viewportRef.current
        if (!viewport) return
        event.preventDefault()
        const startX = event.clientX
        const startY = event.clientY
        const startCamera = { ...cameraRef.current }
        let frame = 0
        let pending = null
        const move = (next) => {
          pending = { x: startCamera.x + next.clientX - startX, y: startCamera.y + next.clientY - startY }
          if (frame !== 0) return
          frame = window.requestAnimationFrame(() => {
            frame = 0
            if (pending === null) return
            cameraRef.current = { ...cameraRef.current, ...pending }
            applyCamera(false)
          })
        }
        const finish = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', finish)
          window.removeEventListener('pointercancel', finish)
          if (frame !== 0) {
            window.cancelAnimationFrame(frame)
            frame = 0
          }
          if (pending !== null) {
            cameraRef.current = { ...cameraRef.current, ...pending }
            applyCamera(false)
          }
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', finish)
        window.addEventListener('pointercancel', finish)
      }

      const undoRestore = (safetyCheckpointId) => {
        const data = state.data
        if (!data) return
        const checkpoint = data.sessions.flatMap((session) => session.checkpoints).find((entry) => entry.id === safetyCheckpointId)
        if (!checkpoint) {
          setFeedback({ tone: 'warn', text: t('panel.undoUnavailable') })
          return
        }
        act('restore-files', checkpoint)
      }

      const data = state.data
      const sessions = data?.sessions ?? []
      const checkpointTotal = sessions.reduce((total, session) => total + (session.checkpointCount ?? session.checkpoints?.length ?? 0), 0)
      const gitOff = data?.git === false
      const layout = data ? layoutTree(sessions, data.currentSessionId, positions, folders) : null
      layoutRef.current = layout
      const clientVersion = BUILD.split('+')[0]
      const serverVersion = typeof data?.serverVersion === 'string' ? data.serverVersion : null
      const staleBundle = Boolean(serverVersion && clientVersion !== serverVersion)
      const fallbackCard = (() => {
        const candidates = layout?.cards.filter((card) => card.sessionId === data?.currentSessionId) ?? []
        const latest = candidates[candidates.length - 1]
        if (latest?.kind === 'folder') return latest.members?.[latest.members.length - 1] ?? candidates.filter((card) => card.kind !== 'folder').slice(-1)[0] ?? latest
        return latest ?? candidates[candidates.length - 1] ?? layout?.cards.slice(-1)[0] ?? null
      })()
      const fallbackNode = fallbackCard && fallbackCard.kind !== 'folder' ? fallbackCard : null
      const selectedNode = (selectedKey ? layout?.cards.find((card) => card.key === selectedKey) : null) ?? fallbackNode
      const effectiveSelectedKey = selectedNode?.key ?? null

      // Fit the canvas the first time a Session's layout appears. Later layout
      // size changes (folding/unfolding/dragging) must not re-center the camera,
      // otherwise a freshly formed folder appears to jump to the middle.
      const layoutReady = Boolean(layout && layout.cards.length > 0)
      React.useEffect(() => {
        if (view !== 'tree' || !layoutReady) return
        if (draggingRef.current) return
        const key = String(data?.currentSessionId ?? '')
        if (fittedRef.current === key) return
        fittedRef.current = key
        window.requestAnimationFrame(() => fitCanvas())
        // fitCanvas only reads refs; it is intentionally excluded from deps.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [view, data?.currentSessionId, layoutReady])

      // Canvas layout belongs to the workspace, not one branch-family root:
      // pruning a branch replaces rootSessionId and used to make positions,
      // folder names and doodles disappear. Keep old root-scoped keys as
      // one-time migration sources.
      const layoutScope = data?.workspace?.cwd
        ? `ws:${data.workspace.cwd}`
        : data?.rootSessionId
          ? `root:${data.rootSessionId}`
          : null
      const scopeKey = (kind) => (layoutScope ? `dsh-timeback:${kind}:${layoutScope}` : null)
      // Pre-0.7.9 layout keys were scoped by the bare root session id.
      const legacyScopeKey = (kind) => (data?.rootSessionId ? `dsh-timeback:${kind}:${data.rootSessionId}` : null)
      const positionsKey = scopeKey('card-positions')
      const foldersKey = scopeKey('card-folders')
      const doodlesKey = scopeKey('tree-doodles')
      const legacyPositionsKey = legacyScopeKey('card-positions')
      const legacyFoldersKey = legacyScopeKey('card-folders')
      const legacyDoodlesKey = legacyScopeKey('tree-doodles')

      // Restore dragged card positions and folders for this branch family.
      React.useEffect(() => {
        if (!positionsKey) return
        let saved = {}
        let savedFolders = []
        let savedDoodles = []
        const readScope = (key, legacyKey) => {
          let raw = key ? window.localStorage.getItem(key) : null
          if (!raw && legacyKey && legacyKey !== key) {
            raw = window.localStorage.getItem(legacyKey)
            if (raw && key) window.localStorage.setItem(key, raw)
          }
          return raw
        }
        try {
          const raw = readScope(positionsKey, legacyPositionsKey)
          if (raw) saved = JSON.parse(raw)
          const rawFolders = readScope(foldersKey, legacyFoldersKey)
          if (rawFolders) savedFolders = JSON.parse(rawFolders)
          const rawDoodles = readScope(doodlesKey, legacyDoodlesKey)
          if (rawDoodles) savedDoodles = JSON.parse(rawDoodles)
        } catch {
          saved = {}
          savedFolders = []
          savedDoodles = []
        }
        if (saved === null || typeof saved !== 'object' || Array.isArray(saved)) saved = {}
        if (!Array.isArray(savedFolders)) savedFolders = []
        if (!Array.isArray(savedDoodles)) savedDoodles = []
        savedDoodles = savedDoodles
          .filter((stroke) => stroke && Array.isArray(stroke.points) && stroke.points.length > 1)
          .slice(-200)
          .map((stroke) => ({
            color: /^#[0-9a-f]{6}$/i.test(String(stroke.color || '')) ? String(stroke.color) : '#ff5f56',
            width: Math.min(12, Math.max(1, Number(stroke.width) || 3)),
            points: stroke.points.filter((point) => Array.isArray(point) && point.length >= 2 && Number.isFinite(point[0]) && Number.isFinite(point[1])).slice(0, 2000),
          }))
          .filter((stroke) => stroke.points.length > 1)
        positionsRef.current = saved
        setPositions(saved)
        foldersRef.current = savedFolders
        setFolders(savedFolders)
        doodlesRef.current = savedDoodles
        setDoodles(savedDoodles)
      }, [positionsKey, foldersKey, doodlesKey, legacyPositionsKey, legacyFoldersKey, legacyDoodlesKey])

      // Wheel zoom must be non-passive, so it is bound directly to the viewport.
      React.useEffect(() => {
        const viewport = viewportRef.current
        if (!viewport || view !== 'tree' || !data) return undefined
        const onWheel = (event) => {
          event.preventDefault()
          const bounds = viewport.getBoundingClientRect()
          // WebViews report wheel deltas in pixels, lines or pages; normalize so
          // desktop trackpads and mice zoom at a comparable rate.
          const delta =
            event.deltaY *
            (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? Math.max(1, viewport.clientHeight) : 1)
          zoomAtPoint(event.clientX - bounds.left, event.clientY - bounds.top, Math.exp(-delta * 0.0014))
        }
        viewport.addEventListener('wheel', onWheel, { passive: false })
        return () => viewport.removeEventListener('wheel', onWheel)
      }, [view, data?.currentSessionId, layout?.width, layout?.height])

      if (!sessionId) {
        return h('div', { className: 'tb-panel' }, h('div', { className: 'tb-empty' }, t('panel.noSession')))
      }

      /** Persist dragged card positions for this branch family. */
      const storePositions = (next, persist) => {
        positionsRef.current = next
        setPositions(next)
        if (persist !== true) return
        try {
          if (positionsKey) window.localStorage.setItem(positionsKey, JSON.stringify(next))
        } catch {
          // Storage can be disabled; dragging still works in memory.
        }
      }

      /** Persist card folders for this branch family. */
      const storeFolders = (next, persist) => {
        foldersRef.current = next
        setFolders(next)
        if (persist !== true) return
        try {
          if (foldersKey) window.localStorage.setItem(foldersKey, JSON.stringify(next))
        } catch {
          // Storage can be disabled; folding still works in memory.
        }
      }

      /** Dissolve one folder and restore its member cards. */
      const unpackFolder = (folderId) => {
        const next = foldersRef.current.filter((folder) => folder.id !== folderId)
        storeFolders(next, true)
        if (renamingFolderId === folderId) {
          setRenamingFolderId(null)
          setFolderNameDraft('')
        }
      }

      /** Expand/collapse one folder's full member list. */
      const toggleFolder = (folderId) => {
        setExpandedFolderId((current) => (current === folderId ? null : folderId))
      }

      /** Start inline renaming for one folder card. */
      const startFolderRename = (folderId) => {
        const folder = foldersRef.current.find((entry) => entry.id === folderId)
        if (!folder) return
        setRenamingFolderId(folderId)
        setFolderNameDraft(folder.name || '卡片夹')
      }

      const commitFolderRename = () => {
        if (!renamingFolderId) return
        const next = renameCardFolder(foldersRef.current, renamingFolderId, folderNameDraft)
        storeFolders(next, true)
        setRenamingFolderId(null)
        setFolderNameDraft('')
      }

      const cancelFolderRename = () => {
        setRenamingFolderId(null)
        setFolderNameDraft('')
      }

      /** Persist freehand doodles over the conversation canvas. */
      const storeDoodles = (next, persist) => {
        doodlesRef.current = next
        setDoodles(next)
        if (persist !== true) return
        try {
          if (doodlesKey) window.localStorage.setItem(doodlesKey, JSON.stringify(next))
        } catch {
          // Storage can be disabled; doodles still work in memory.
        }
      }

      const beginDoodle = (event) => {
        if (event.button !== 0) return
        const viewport = viewportRef.current
        if (!viewport) return
        event.preventDefault()
        const rect = viewport.getBoundingClientRect()
        const toWorld = (next) => {
          const camera = cameraRef.current
          return [
            Math.round((next.clientX - rect.left - camera.x) / camera.scale),
            Math.round((next.clientY - rect.top - camera.y) / camera.scale),
          ]
        }
        const startPoint = toWorld(event)
        const stroke = { color: '#ff5f56', width: 3, points: [startPoint] }
        let frame = 0
        setDoodles([...doodlesRef.current, stroke])
        const move = (next) => {
          const samples = typeof next.getCoalescedEvents === 'function' ? next.getCoalescedEvents() : [next]
          for (const sample of samples.length > 0 ? samples : [next]) {
            if (stroke.points.length >= 2000) break
            const point = toWorld(sample)
            const last = stroke.points[stroke.points.length - 1]
            if (last && last[0] === point[0] && last[1] === point[1]) continue
            stroke.points.push(point)
          }
          if (!frame) {
            frame = window.requestAnimationFrame(() => {
              frame = 0
              setDoodles([...doodlesRef.current, stroke])
            })
          }
        }
        const finish = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', finish)
          window.removeEventListener('pointercancel', finish)
          if (frame) {
            window.cancelAnimationFrame(frame)
            frame = 0
          }
          doodlesRef.current = [...doodlesRef.current.filter((item) => item !== stroke), stroke].slice(-200)
          storeDoodles(doodlesRef.current, true)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', finish)
        window.addEventListener('pointercancel', finish)
      }

      const clearDoodles = () => {
        storeDoodles([], true)
      }

      /** Remove one card from a folder; a folder with <2 members dissolves. */
      const detachFolderMember = (folderId, memberKey, position) => {
        const next = removeFolderMember(foldersRef.current, folderId, memberKey)
        if (next === foldersRef.current) return
        storeFolders(next, true)
        if (next.every((folder) => folder.id !== folderId)) setExpandedFolderId(null)
        if (position && Number.isFinite(position.x) && Number.isFinite(position.y)) {
          storePositions({ ...positionsRef.current, [memberKey]: position }, true)
        }
      }

      /**
       * Drag one row out of an expanded folder. Dropping it over the canvas
       * detaches the card and places it at the pointer; dropping back over the
       * folder cancels.
       */
      const startFolderMemberDrag = (event, folderCard, member) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const startY = event.clientY
        let moved = false
        const move = (next) => {
          if (!moved && Math.hypot(next.clientX - startX, next.clientY - startY) < 5) return
          moved = true
          setFolderGhost({ x: next.clientX, y: next.clientY, member, moved: true })
        }
        const finish = (next) => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', finish)
          window.removeEventListener('pointercancel', finish)
          setFolderGhost(null)
          if (!moved) return
          const viewport = viewportRef.current
          if (!viewport) return
          const bounds = viewport.getBoundingClientRect()
          const insideCanvas =
            next.clientX >= bounds.left && next.clientX <= bounds.right && next.clientY >= bounds.top && next.clientY <= bounds.bottom
          if (!insideCanvas) return
          const camera = cameraRef.current
          const worldX = (next.clientX - bounds.left - camera.x) / camera.scale
          const worldY = (next.clientY - bounds.top - camera.y) / camera.scale
          // Dropping back on the expanded folder itself keeps the card filed.
          if (
            worldX >= folderCard.x && worldX <= folderCard.x + CARD_WIDTH &&
            worldY >= folderCard.y && worldY <= folderCard.y + FOLDER_CARD_HEIGHT
          ) return
          detachFolderMember(folderCard.folderId, member.key, {
            x: Math.round(worldX - CARD_WIDTH / 2),
            y: Math.round(worldY - CARD_HEIGHT / 2),
          })
          // Leave the ghost on screen for a short drop animation while the real
          // card pops in at the pointer.
          setFolderGhost({ x: next.clientX, y: next.clientY, member, moved: true, dropping: true })
          window.setTimeout(() => setFolderGhost((current) => (current?.dropping ? null : current)), 200)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', finish)
        window.addEventListener('pointercancel', finish)
      }

      /** Drag one card inside the world layer (screen delta ÷ zoom). */
      const onCardDragStart = (event, card) => {
        if (event.button !== 0) return
        if (event.target?.closest?.('button')) return
        event.preventDefault()
        event.stopPropagation()
        const viewport = viewportRef.current
        const rect = viewport?.getBoundingClientRect?.() ?? { left: 0, top: 0, right: 0, bottom: 0 }
        const startCard = { x: card.x, y: card.y }
        const startCamera = { ...cameraRef.current }
        const startLayout = layoutRef.current
        // Pointer position inside the card, in world units, so the card stays
        // anchored under the cursor even when the world offset changes.
        const grabX = (event.clientX - rect.left - startCamera.x) / startCamera.scale - startCard.x
        const grabY = (event.clientY - rect.top - startCamera.y) / startCamera.scale - startCard.y
        const pointer = { x: event.clientX, y: event.clientY }
        let moved = false
        let frame = 0
        let panFrame = 0
        let latest = null
        draggingRef.current = true
        /** World-space card position under the last pointer sample. */
        const rawPosition = () => {
          const camera = cameraRef.current
          const rawX = (pointer.x - rect.left - camera.x) / camera.scale - grabX
          const rawY = (pointer.y - rect.top - camera.y) / camera.scale - grabY
          if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return null
          return { x: Math.round(rawX), y: Math.round(rawY) }
        }
        const apply = () => {
          frame = 0
          if (latest === null) return
          storePositions({ ...positionsRef.current, [card.key]: latest }, false)
        }
        const scheduleApply = () => {
          latest = rawPosition()
          if (latest !== null && frame === 0) frame = window.requestAnimationFrame(apply)
        }
        // Damped edge auto-pan: about 0-3 CSS px per animation frame, scaled by
        // how deep the pointer is inside the edge band (56 px). This replaces the
        // old per-pointer-event jump that felt far too fast.
        const EDGE_BAND = 44
        const PAN_SPEEDS = { slow: 45, normal: 90, fast: 170 } // CSS px per second at the deepest edge
        let lastPanAt = 0
        const panTick = (time) => {
          panFrame = 0
          if (!draggingRef.current || !autoPanRef.current) return
          const now = typeof time === 'number' ? time : window.performance?.now?.() ?? Date.now()
          const delta = lastPanAt === 0 ? 16 : Math.min(50, Math.max(0, now - lastPanAt))
          lastPanAt = now
          const bounds = (viewport ? visibleRect(viewport) : null) ?? viewport?.getBoundingClientRect?.() ?? rect
          const { x: depthX, y: depthY } = edgePanVector(pointer, bounds, EDGE_BAND)
          if (depthX !== 0 || depthY !== 0) {
            const maxSpeed = PAN_SPEEDS[panSpeedRef.current] ?? PAN_SPEEDS.normal
            const step = (maxSpeed * delta) / 1000
            const camera = cameraRef.current
            cameraRef.current = {
              ...camera,
              x: camera.x + depthX * Math.abs(depthX) * step,
              y: camera.y + depthY * Math.abs(depthY) * step,
            }
            applyCamera(false)
            scheduleApply()
          }
          panFrame = window.requestAnimationFrame(panTick)
        }
        panFrame = window.requestAnimationFrame(panTick)
        const move = (next) => {
          pointer.x = next.clientX
          pointer.y = next.clientY
          if (!moved && Math.hypot(next.clientX - event.clientX, next.clientY - event.clientY) < 4) return
          moved = true
          suppressClickRef.current = true
          scheduleApply()
          const target = dropTargetAt()
          const targetKey = target?.key ?? null
          if (dropTargetRef.current !== targetKey) {
            dropTargetRef.current = targetKey
            setDropTargetKey(targetKey)
          }
        }
        const dropTargetAt = () => {
          const cards = layoutRef.current?.cards ?? []
          const camera = cameraRef.current
          const worldX = (pointer.x - rect.left - camera.x) / camera.scale
          const worldY = (pointer.y - rect.top - camera.y) / camera.scale
          for (let index = cards.length - 1; index >= 0; index -= 1) {
            const candidate = cards[index]
            if (candidate.key === card.key) continue
            if (worldX < candidate.x || worldX > candidate.x + CARD_WIDTH) continue
            const candidateHeight = candidate.kind === 'folder' ? FOLDER_CARD_HEIGHT : CARD_HEIGHT
            if (worldY < candidate.y || worldY > candidate.y + candidateHeight) continue
            return candidate
          }
          return null
        }
        const finish = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', finish)
          window.removeEventListener('pointercancel', finish)
          if (panFrame !== 0) {
            window.cancelAnimationFrame(panFrame)
            panFrame = 0
          }
          if (frame !== 0) {
            window.cancelAnimationFrame(frame)
            frame = 0
            if (latest !== null) apply()
          }
          draggingRef.current = false
          dropTargetRef.current = null
          setDropTargetKey(null)
          if (moved) {
            const target = dropTargetAt()
            if (target) {
              const nextFolders = mergeCardFolder(foldersRef.current, card, target)
              if (nextFolders !== foldersRef.current) {
                // Let the hovered card dim/scale and the dragged card shrink into it
                // for a moment before the folder appears, like a phone home-screen
                // folder animation.
                setFolding({ sourceKey: card.key, targetKey: target.key })
                if (foldTimerRef.current) clearTimeout(foldTimerRef.current)
                foldTimerRef.current = window.setTimeout(() => {
                  foldTimerRef.current = null
                  storeFolders(nextFolders, true)
                  setFolding(null)
                  window.setTimeout(() => { suppressClickRef.current = false }, 80)
                }, 230)
                return
              }
            }
            setFolding(null)
            storePositions(positionsRef.current, true)
            window.setTimeout(() => { suppressClickRef.current = false }, 80)
          }
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', finish)
        window.addEventListener('pointercancel', finish)
      }

      /** Double-clicking a card or its lane jumps to that conversation. */
      const openSessionByCard = (targetSessionId) => {
        if (typeof openSessionBridge === 'function') openSessionBridge(targetSessionId)
      }

      /** Branch from one card without touching files. */
      const branchFromCard = (card, checkpoint) => {
        act('rewind', checkpoint, 'branch-only', card.sessionId)
      }

      /** Delete the conversation after one card (truncated branch + archive). */
      const pruneFromCard = (card, checkpoint) => {
        act('prune', checkpoint, null, card.sessionId)
      }

      /** Toggle edge auto-pan and remember the preference. */
      const toggleAutoPan = () => {
        setAutoPan((value) => {
          const next = !value
          try {
            window.localStorage.setItem('dsh-timeback:auto-pan', next ? '1' : '0')
          } catch {
            // Storage can be disabled.
          }
          return next
        })
      }

      /** Cycle the edge auto-pan speed and persist it. */
      const cyclePanSpeed = () => {
        setPanSpeed((value) => {
          const next = value === 'slow' ? 'normal' : value === 'normal' ? 'fast' : 'slow'
          try {
            window.localStorage.setItem('dsh-timeback:auto-pan-speed', next)
          } catch {
            // Storage can be disabled.
          }
          return next
        })
      }

      /** Open the card-note editor for one canvas card. */
      const openCardNote = (card) => {
        if (!card) return
        const checkpoints = card.checkpoints ?? []
        const target =
          [...checkpoints].reverse().find((checkpoint) => checkpoint.note) ?? checkpoints[checkpoints.length - 1] ?? null
        setNoteEditor({
          card,
          checkpointId: card.kind === 'start' ? '' : target?.id ?? '',
          text: card.note ?? '',
          busy: false,
          error: null,
        })
      }

      /** Read the turn behind one card and open its conversation/composer. */
      const openCardConversation = async (card) => {
        if (!card || card.kind === 'folder') return
        const base = { card, loading: true, messages: [], error: null, input: '', sending: false, branchedTo: null }
        setChat(base)
        if (!sessionApi) {
          setChat({ ...base, loading: false, error: t('chat.unavailable') })
          return
        }
        try {
          const checkpoint = [...(card.checkpoints ?? [])].reverse().find((entry) => Number.isInteger(entry.seq))
          const entries = await sessionApi.using(card.sessionId, { source: 'gateway' }, async (reference) => {
            const binding = await reference.ready
            if (checkpoint) {
              try {
                await binding.session.loadThrough(checkpoint.seq)
              } catch {
                // The visible window may already cover the turn.
              }
            }
            const source = binding.eventSource
            const window = typeof source?.getSnapshot === 'function' ? source.getSnapshot() : source?.snapshot
            return window?.entries ?? []
          })
          const events = durableSessionEvents(entries)
          const turn = Number.isInteger(card.turn) ? card.turn : turnForCheckpoint(events, checkpoint)
          let messages = turnConversation(events, turn)
          if (messages.length === 0 && card.prompt) messages = [{ role: 'user', text: card.prompt }]
          setChat((current) =>
            current && current.card.key === card.key
              ? { ...current, loading: false, messages, error: null }
              : current,
          )
        } catch (error) {
          setChat((current) =>
            current && current.card.key === card.key
              ? { ...current, loading: false, error: error?.message || String(error) }
              : current,
          )
        }
      }

      /** Send the composer text: continue the tail session or branch then send. */
      const sendChatMessage = async () => {
        const current = chat
        if (!current || current.sending) return
        const text = String(current.input ?? '').trim()
        if (text === '') return
        if (!sessionApi) {
          setChat({ ...current, error: t('chat.unavailable') })
          return
        }
        setChat({ ...current, sending: true, error: null })
        try {
          const data = state.data
          const layout = data ? layoutTree(data.sessions ?? [], data.currentSessionId, positionsRef.current, foldersRef.current) : null
          const tail = cardIsTail(current.card, layout, data)
          let targetSessionId = current.branchedTo || current.card.sessionId
          let branched = Boolean(current.branchedTo)
          if (!tail && !current.branchedTo) {
            const checkpoints = current.card.checkpoints ?? []
            const checkpoint =
              [...checkpoints].reverse().find((entry) => Number.isInteger(entry.seq) && entry.phase !== 'before') ??
              [...checkpoints].reverse().find((entry) => Number.isInteger(entry.seq))
            if (!checkpoint) throw new Error(t('chat.noCheckpoint'))
            const result = await request('action', {
              method: 'POST',
              body: {
                action: 'rewind',
                sessionId: current.card.sessionId,
                checkpointId: checkpoint.id,
                mode: 'branch-only',
                name: text.replace(/\s+/g, ' ').trim().slice(0, 120),
              },
            })
            if (!result?.childSessionId) throw new Error(t('chat.noCheckpoint'))
            targetSessionId = result.childSessionId
            branched = true
            // Keep the created branch on the draft so a failed prompt can be
            // retried without creating a second branch. Do not switch the UI
            // session yet: that would reset the chat drawer and hide a prompt
            // error; the catalog refresh below makes the new branch resolvable.
            setChat((previous) => (previous ? { ...previous, branchedTo: targetSessionId } : previous))
          }
          const promptOnce = () =>
            sessionApi.using(targetSessionId, { source: 'gateway' }, async (reference) => {
              const binding = await reference.ready
              return binding.session.prompt([{ type: 'text', text }], 'queue')
            })
          let result
          try {
            result = await promptOnce()
          } catch (error) {
            await sessionApi.refresh().catch(() => {})
            result = await promptOnce()
          }
          if (result && result.ok === false) {
            throw new Error(result.error?.message ? String(result.error.message) : JSON.stringify(result.error))
          }
          const opened = branched ? await openChild(targetSessionId) : true
          setChat(null)
          setFeedback({
            tone: opened ? 'ok' : 'warn',
            text: branched
              ? `${t('chat.branched')}${opened ? '' : ` · ${t('panel.openChildFailed')}`}`
              : t('chat.sent'),
            ...(opened ? {} : { childSessionId: targetSessionId }),
          })
          setTick((value) => value + 1)
        } catch (error) {
          setChat((previous) =>
            previous
              ? { ...previous, sending: false, error: format(t('chat.failed'), { error: error?.message || String(error) }) }
              : previous,
          )
        }
      }

      /** Saving close for the card-note sheet: outside clicks never discard text. */
      const dismissCardNoteSaving = async () => {
        const editor = noteEditor
        if (!editor || editor.busy) return
        if (editor.text.trim() === '' && !editor.card.note) {
          setNoteEditor(null)
          return
        }
        await saveCardNote(false)
      }

      /** Save (or clear) the note on the card being edited. */
      const saveCardNote = async (clear) => {
        const editor = noteEditor
        if (!editor || editor.busy) return
        setNoteEditor({ ...editor, busy: true, error: null })
        try {
          await request('action', {
            method: 'POST',
            body: {
              action: 'card-note',
              sessionId: editor.card.sessionId,
              ...(editor.checkpointId ? { checkpointId: editor.checkpointId } : {}),
              note: clear === true ? '' : editor.text,
            },
          })
          setFeedback({ tone: 'ok', text: clear === true ? t('note.removed') : t('note.saved') })
          setNoteEditor(null)
          setTick((value) => value + 1)
        } catch (error) {
          setNoteEditor({ ...editor, busy: false, error: error?.message || String(error) })
        }
      }

      /** Open the add/edit dialog for one workspace constraint. */
      const startAddConstraint = (scope = 'workspace') => {
        if (scope === 'workspace' && !state.data?.workspace?.cwd) return
        if (scope === 'session' && !sessionId) return
        setConstraintEditor({ scope, id: '', text: '', busy: false, error: null })
      }

      const startEditConstraint = (entry, scope = 'workspace') => {
        if (!entry) return
        setConstraintEditor({
          scope,
          id: entry.id,
          text: entry.text,
          workspace: scope === 'workspace' ? entry.workspace ?? '' : '',
          busy: false,
          error: null,
        })
      }

      const saveConstraint = async () => {
        const editor = constraintEditor
        if (!editor || editor.busy) return
        const text = String(editor.text ?? '').trim()
        if (text === '') {
          setConstraintEditor({ ...editor, error: t('panel.constraintEmpty') })
          return
        }
        setConstraintEditor({ ...editor, busy: true, error: null })
        try {
          const scope = editor.scope === 'session' ? 'session' : 'workspace'
          const cwd = scope === 'workspace' ? editor.workspace || state.data?.workspace?.cwd : undefined
          const result = await request('action', {
            method: 'POST',
            body: {
              action: editor.id ? 'constraint-update' : 'constraint-add',
              scope,
              sessionId,
              ...(cwd ? { cwd } : {}),
              ...(editor.id ? { id: editor.id } : {}),
              text,
            },
          })
          setState((previous) =>
            previous.data
              ? {
                  ...previous,
                  data: {
                    ...previous.data,
                    constraints: result.constraints ?? previous.data.constraints,
                    sessionConstraints: result.sessionConstraints ?? previous.data.sessionConstraints,
                  },
                }
              : previous,
          )
          setConstraintEditor(null)
          setFeedback({ tone: 'ok', text: t('panel.constraintSaved') })
          setTick((value) => value + 1)
        } catch (error) {
          setConstraintEditor((current) =>
            current ? { ...current, busy: false, error: error?.message || String(error) } : current,
          )
        }
      }

      const deleteConstraint = async (entry, scope = 'workspace') => {
        if (!entry || busyRef.current !== '') return
        if (!(await askConfirm(t('panel.deleteConstraintConfirm')))) return
        setConstraintEditor((current) => (current && current.id === entry.id ? { ...current, busy: true } : current))
        try {
          const cwd = scope === 'workspace' ? entry.workspace || state.data?.workspace?.cwd : undefined
          const result = await request('action', {
            method: 'POST',
            body: { action: 'constraint-delete', scope, sessionId, ...(cwd ? { cwd } : {}), id: entry.id },
          })
          setState((previous) =>
            previous.data
              ? {
                  ...previous,
                  data: {
                    ...previous.data,
                    constraints: result.constraints ?? previous.data.constraints,
                    sessionConstraints: result.sessionConstraints ?? previous.data.sessionConstraints,
                  },
                }
              : previous,
          )
          setConstraintEditor(null)
          setFeedback({ tone: 'ok', text: t('panel.constraintDeleted') })
          setTick((value) => value + 1)
        } catch (error) {
          setConstraintEditor((current) =>
            current ? { ...current, busy: false, error: error?.message || String(error) } : current,
          )
        }
      }

      /** Clear dragged positions and return to the automatic layout. */
      const resetCardPositions = () => {
        try {
          for (const key of [positionsKey, legacyPositionsKey, foldersKey, legacyFoldersKey]) {
            if (key) window.localStorage.removeItem(key)
          }
        } catch {
          // Storage can be disabled.
        }
        positionsRef.current = {}
        setPositions({})
        foldersRef.current = []
        setFolders([])
      }
      return h(
        'div',
        { className: 'tb-panel', 'aria-busy': busy !== '' },
        h(
          'div',
          { className: 'tb-head' },
          h(TimebackIcon, { size: 16 }),
          h('span', { className: 'tb-title' }, t('panel.title')),
          busy !== '' ? h('span', { className: 'tb-chip warn' }, t('panel.acting')) : null,
          gitOff
            ? h('span', { className: 'tb-chip warn' }, t('panel.noGit'))
            : h(
                'span',
                { className: `tb-chip ${data?.workspace?.enabled ? 'ok' : 'warn'}` },
                data?.workspace?.enabled ? t('panel.recordOn') : t('panel.recordOff'),
              ),
          h(
            'span',
            { className: 'tb-muted tb-small', title: `timeback client ${BUILD}` },
            format(t('panel.branchCount'), { sessions: sessions.length, checkpoints: checkpointTotal }),
          ),
          h('span', { style: { flex: 1 } }),
          h(
            'button',
            { type: 'button', className: 'tb-btn', title: t('board.subtitle'), onClick: () => openBoardBridge?.() },
            `📋 ${t('panel.notes')}`,
          ),
          h('button', { type: 'button', className: 'tb-btn', disabled: busy !== '', onClick: () => setTick((value) => value + 1) }, t('panel.refresh')),
          h(
            'button',
            { type: 'button', className: 'tb-btn primary', disabled: busy !== '' || gitOff || !data, onClick: () => act('checkpoint', null) },
            t('panel.checkpoint'),
          ),
        ),
        h(
          'div',
          { className: 'tb-body' },
          feedback
            ? h(
                'div',
                { className: `tb-feedback ${feedback.tone ?? 'ok'}`, role: feedback.tone === 'err' ? 'alert' : 'status' },
                h('div', null, feedback.text),
                feedback.childSessionId || feedback.safetyCheckpointId
                  ? h(
                      'div',
                      { className: 'tb-actions' },
                      feedback.childSessionId
                        ? h('button', { type: 'button', className: 'tb-btn primary', onClick: () => openChild(feedback.childSessionId) }, t('panel.openBranch'))
                        : null,
                      feedback.safetyCheckpointId
                        ? h('button', { type: 'button', className: 'tb-btn', onClick: () => undoRestore(feedback.safetyCheckpointId) }, t('panel.undoRestore'))
                        : null,
                      feedback.pruneCandidate
                        ? h(
                            'button',
                            {
                              type: 'button',
                              className: 'tb-btn danger',
                              onClick: () =>
                                act(
                                  'prune',
                                  feedback.pruneCandidate.checkpoint,
                                  null,
                                  feedback.pruneCandidate.sessionId,
                                  feedback.childSessionId,
                                ),
                            },
                            t('panel.pruneOld'),
                          )
                        : null,
                    )
                  : null,
              )
            : null,
          staleBundle
            ? h(
                'div',
                { className: 'tb-feedback warn', role: 'alert' },
                h('div', null, format(t('panel.staleBuild'), { client: clientVersion, server: serverVersion })),
                h(
                  'div',
                  { className: 'tb-actions' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'tb-btn danger',
                      onClick: () => {
                        try {
                          window.location.reload()
                        } catch {
                          // Navigation is best-effort.
                        }
                      },
                    },
                    t('panel.reloadPage'),
                  ),
                ),
              )
            : null,
          renderWorkspaceSection({
            workspace: data?.workspace,
            gitOff,
            busy,
            t,
            toggleWorkspace,
            sessionId,
            onWorkspaceChanged: () => setTick((value) => value + 1),
            open: workspaceOpen,
            onToggle: () => setWorkspaceOpen((value) => !value),
          }),
          data
            ? renderConstraints({
                workspaceConstraints: data.constraints ?? [],
                sessionConstraints: data.sessionConstraints ?? [],
                cwd: data.workspace?.cwd ?? '',
                sessionId,
                t,
                busy,
                onAdd: startAddConstraint,
                onEdit: startEditConstraint,
                onDelete: deleteConstraint,
              })
            : null,
          gitOff ? h('p', { className: 'tb-note' }, t('panel.noGit')) : h('p', { className: 'tb-note' }, t('panel.warning')),
          state.error ? h('div', { className: 'tb-feedback err', role: 'alert' }, `${t('panel.error')}: ${state.error}`) : null,
          state.loading && !data ? h('div', { className: 'tb-empty' }, t('panel.loading')) : null,
          data
            ? h(
                'div',
                { className: 'tb-viewtabs' },
                h(
                  'button',
                  { type: 'button', className: `tb-viewtab${view === 'tree' ? ' on' : ''}`, onClick: () => setView('tree') },
                  t('view.tree'),
                ),
                h(
                  'button',
                  { type: 'button', className: `tb-viewtab${view === 'list' ? ' on' : ''}`, onClick: () => setView('list') },
                  t('view.list'),
                ),
                h('span', { style: { flex: 1 } }),
                view === 'tree'
                  ? h(
                      'span',
                      { className: 'tb-legend' },
                      h('span', null, h('i', null), t('tree.legend.turn')),
                      h('span', null, h('i', { className: 'manual' }), t('tree.legend.manual')),
                      h('span', null, h('i', { className: 'current' }), t('tree.legend.current')),
                    )
                  : null,
              )
            : null,
          data && sessions.length === 0 ? h('div', { className: 'tb-empty' }, t('panel.empty')) : null,
          data && sessions.length > 0 && view === 'tree'
            ? layout && layout.cards.length > 0
              ? h(
                  'div',
                  { className: 'tb-tree-section' },
                  renderCheckpointDetail({ node: selectedNode, layout, t, act, busy, gitOff, currentSessionId: data.currentSessionId, onNote: openCardNote }),
                  TreeCanvas({
                    layout,
                    t,
                    selectedKey: effectiveSelectedKey,
                    onSelect: setSelectedKey,
                    onChat: openCardConversation,
                    onOpen: openSessionByCard,
                    onBranch: branchFromCard,
                    onPrune: pruneFromCard,
                    onRewind: (card, checkpoint) => act('rewind', checkpoint, null, card.sessionId),
                    onNote: openCardNote,
                    expanded: canvasExpanded,
                    onToggleExpand: () => setCanvasExpanded((value) => !value),
                    onDragStart: onCardDragStart,
                onUnpackFolder: unpackFolder,
                dropTargetKey,
                folding,
                expandedFolderId,
                onToggleFolder: toggleFolder,
                onMemberDragStart: startFolderMemberDrag,
                renamingFolderId,
                folderNameDraft,
                onRenameStart: startFolderRename,
                onRenameChange: setFolderNameDraft,
                onRenameCommit: commitFolderRename,
                onRenameCancel: cancelFolderRename,
                doodleMode,
                doodles,
                onToggleDoodle: () => setDoodleMode((value) => !value),
                onClearDoodles: clearDoodles,
                onDoodlePointerDown: beginDoodle,
                    onResetLayout: resetCardPositions,
                    autoPan,
                    panSpeed,
                    onToggleAutoPan: toggleAutoPan,
                    onCyclePanSpeed: cyclePanSpeed,
                    suppressClickRef,
                    viewportRef,
                    worldRef,
                    onPointerDown: onCanvasPointerDown,
                    onZoomIn: () => zoomCanvas(1.2),
                    onZoomOut: () => zoomCanvas(1 / 1.2),
                    onFit: fitCanvas,
                    zoom,
                  }),
                  h('div', { className: 'tb-canvas-hint' }, t('tree.panHint')),
                  h('div', { className: 'tb-canvas-hint' }, t('tree.dragHint')),
                  layout.truncated ? h('div', { className: 'tb-ws-hint' }, format(t('tree.truncated'), { count: MAX_TREE_TURNS })) : null,
                )
              : h(
                  'div',
                  { className: 'tb-empty' },
                  data.workspace?.enabled === false ? t('panel.emptyNotRecording') : t('tree.empty'),
                )
            : null,
          data && view === 'list'
            ? sessions.map((session, index) =>
                renderSession({
                  session,
                  t,
                  act,
                  busy,
                  disabledReason: disabledReason(session),
                  gitOff,
                  currentRef: session.isCurrent
                    ? (node) => {
                        currentCardRef.current = node
                      }
                    : undefined,
                  style: { marginLeft: Math.min(session.depth ?? 0, 6) * 10, order: index },
                }),
              )
            : null,
        ),
        noteEditor
          ? h(
              'div',
              { className: 'tb-overlay', onClick: dismissCardNoteSaving },
              h(
                'div',
                { className: 'tb-note-dialog', role: 'dialog', 'aria-modal': true, onClick: (event) => event.stopPropagation() },
                h(
                  'div',
                  { className: 'tb-detail-head' },
                  h('span', { className: 'tb-detail-title' }, `${t('note.title')} · ${noteEditor.card.label}`),
                  h('span', { style: { flex: 1 } }),
                  h('button', { type: 'button', className: 'tb-btn', disabled: noteEditor.busy, onClick: () => setNoteEditor(null) }, t('note.cancel')),
                ),
                h('div', { className: 'tb-ws-hint' }, t('note.hint')),
                h(MarkdownEditor, {
                  value: noteEditor.text,
                  onChange: (next) => setNoteEditor({ ...noteEditor, text: next }),
                  t,
                  disabled: noteEditor.busy,
                  placeholder: t('note.placeholder'),
                }),
                noteEditor.error ? h('div', { className: 'tb-feedback err' }, noteEditor.error) : null,
                h(
                  'div',
                  { className: 'tb-note-actions' },
                  noteEditor.text.trim() !== '' || noteEditor.card.note
                    ? h('button', { type: 'button', className: 'tb-btn danger', disabled: noteEditor.busy, onClick: () => saveCardNote(true) }, t('note.delete'))
                    : null,
                  h('button', { type: 'button', className: 'tb-btn primary', disabled: noteEditor.busy, onClick: () => saveCardNote(false) }, t('note.save')),
                ),
              ),
            )
          : null,
        chat
          ? h(
              'div',
              { className: 'tb-overlay', onClick: () => { if (!chat.sending) setChat(null) } },
              h(
                'div',
                {
                  className: 'tb-note-dialog tb-chat-dialog',
                  role: 'dialog',
                  'aria-modal': true,
                  onClick: (event) => event.stopPropagation(),
                },
                h(
                  'div',
                  { className: 'tb-detail-head' },
                  h(
                    'span',
                    { className: 'tb-detail-title' },
                    `${t('chat.title')} · ${chat.card.label}${chat.card.sessionTitle ? ` · ${chat.card.sessionTitle}` : ''}`,
                  ),
                  h('span', { style: { flex: 1 } }),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'tb-btn',
                      onClick: () => setChat(null),
                    },
                    t('chat.close'),
                  ),
                ),
                h(
                  'div',
                  { className: 'tb-ws-hint' },
                  cardIsTail(chat.card, layout, state.data) ? t('chat.tailHint') : t('chat.branchHint'),
                ),
                h(
                  'div',
                  { className: 'tb-chat-messages' },
                  chat.loading
                    ? h('div', { className: 'tb-empty tb-small' }, t('chat.loading'))
                    : chat.messages.length > 0
                      ? chat.messages.map((message, index) =>
                          h(
                            'div',
                            { key: `msg-${index}`, className: `tb-chat-msg ${message.role}` },
                            h('div', { className: 'tb-chat-role' }, message.role === 'user' ? t('chat.user') : t('chat.assistant')),
                            message.role === 'assistant'
                              ? h('div', { className: 'tb-md' }, ...renderMarkdown(message.text, `chat-${index}`))
                              : h('div', { className: 'tb-chat-text' }, message.text),
                          ),
                        )
                      : h('div', { className: 'tb-empty tb-small' }, t('chat.empty')),
                ),
                chat.error && !chat.loading
                  ? h('div', { className: 'tb-feedback err' }, chat.error)
                  : null,
                h(
                  'div',
                  { className: 'tb-chat-composer' },
                  h('textarea', {
                    value: chat.input,
                    placeholder: t('chat.placeholder'),
                    disabled: chat.sending,
                    onChange: (event) => setChat((current) => (current ? { ...current, input: event.target.value } : current)),
                    onKeyDown: (event) => {
                      if (isComposingKey(event)) return
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault()
                        sendChatMessage()
                      }
                    },
                  }),
                  h(
                    'div',
                    { className: 'tb-chat-actions' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tb-btn',
                        onClick: () => openSessionByCard(chat.branchedTo || chat.card.sessionId),
                      },
                      t('chat.openSession'),
                    ),
                    h('span', { style: { flex: 1 } }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tb-btn primary',
                        disabled: chat.sending || String(chat.input ?? '').trim() === '',
                        onClick: sendChatMessage,
                      },
                      chat.sending ? t('panel.acting') : t('chat.send'),
                    ),
                  ),
                ),
              ),
            )
          : null,
        confirmDialog
          ? h(
              'div',
              { className: 'tb-overlay center', onClick: () => settleConfirm(false) },
              h(
                'div',
                {
                  className: 'tb-board-dialog tb-branch-dialog tb-confirm-dialog',
                  role: 'alertdialog',
                  'aria-modal': true,
                  onClick: (event) => event.stopPropagation(),
                  onKeyDown: (event) => {
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      settleConfirm(false)
                    }
                  },
                },
                h('div', { className: 'tb-branch-message' }, confirmDialog.message),
                h(
                  'div',
                  { className: 'tb-note-actions' },
                  h('button', { type: 'button', className: 'tb-btn', onClick: () => settleConfirm(false) }, t('panel.cancel')),
                  h('button', { type: 'button', className: 'tb-btn primary', autoFocus: true, onClick: () => settleConfirm(true) }, t('panel.confirm')),
                ),
              ),
            )
          : null,
        branchPrompt
          ? h(
              'div',
              { className: 'tb-overlay center', onClick: () => setBranchPrompt(null) },
              h(
                'div',
                {
                  className: 'tb-board-dialog tb-branch-dialog',
                  role: 'dialog',
                  'aria-modal': true,
                  onClick: (event) => event.stopPropagation(),
                },
                h(
                  'div',
                  { className: 'tb-detail-head' },
                  h('span', { className: 'tb-detail-title' }, t('panel.branchNameTitle')),
                  h('span', { style: { flex: 1 } }),
                ),
                branchPrompt.message ? h('div', { className: 'tb-branch-message' }, branchPrompt.message) : null,
                h('div', { className: 'tb-ws-hint' }, t('panel.branchNameHint')),
                h('input', {
                  value: branchPrompt.name ?? '',
                  autoFocus: true,
                  placeholder: branchPrompt.defaultName,
                  onFocus: (event) => event.target.select(),
                  onChange: (event) =>
                    setBranchPrompt((current) => (current ? { ...current, name: event.target.value } : current)),
                  onKeyDown: (event) => {
                    event.stopPropagation()
                    if (isComposingKey(event)) return
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      confirmBranchPrompt()
                    } else if (event.key === 'Escape') {
                      event.preventDefault()
                      setBranchPrompt(null)
                    }
                  },
                }),
                h(
                  'div',
                  { className: 'tb-note-actions' },
                  h('button', { type: 'button', className: 'tb-btn', onClick: () => setBranchPrompt(null) }, t('panel.cancel')),
                  h('button', { type: 'button', className: 'tb-btn primary', onClick: confirmBranchPrompt }, t('panel.createBranch')),
                ),
              ),
            )
          : null,
        constraintEditor
          ? h(
              'div',
              {
                className: 'tb-overlay center',
                onClick: () => {
                  if (!constraintEditor.busy) setConstraintEditor(null)
                },
              },
              h(
                'div',
                {
                  className: 'tb-board-dialog tb-constraint-dialog',
                  role: 'dialog',
                  'aria-modal': true,
                  onClick: (event) => event.stopPropagation(),
                },
                h(
                  'div',
                  { className: 'tb-detail-head' },
                  h(
                    'span',
                    { className: 'tb-detail-title' },
                    constraintEditor.scope === 'session'
                      ? constraintEditor.id
                        ? t('panel.editSessionConstraint')
                        : t('panel.addSessionConstraint')
                      : constraintEditor.id
                        ? t('panel.editWorkspaceConstraint')
                        : t('panel.addWorkspaceConstraint'),
                  ),
                  h('span', { style: { flex: 1 } }),
                  constraintEditor.id
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'tb-btn danger',
                          disabled: constraintEditor.busy === true,
                          onClick: () =>
                            deleteConstraint(
                              { id: constraintEditor.id, text: constraintEditor.text },
                              constraintEditor.scope,
                            ),
                        },
                        t('board.delete'),
                      )
                    : null,
                ),
                h(
                  'div',
                  { className: 'tb-ws-hint' },
                  constraintEditor.scope === 'session' ? t('panel.sessionConstraintHint') : t('panel.workspaceConstraintHint'),
                ),
                h('textarea', {
                  className: 'tb-text-input',
                  value: constraintEditor.text ?? '',
                  autoFocus: true,
                  placeholder: t('panel.constraintPlaceholder'),
                  disabled: constraintEditor.busy === true,
                  onChange: (event) =>
                    setConstraintEditor((current) => (current ? { ...current, text: event.target.value } : current)),
                  onKeyDown: (event) => {
                    event.stopPropagation()
                    if (isComposingKey(event)) return
                    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                      event.preventDefault()
                      saveConstraint()
                    } else if (event.key === 'Escape') {
                      event.preventDefault()
                      setConstraintEditor(null)
                    }
                  },
                }),
                constraintEditor.error ? h('div', { className: 'tb-feedback err' }, constraintEditor.error) : null,
                h(
                  'div',
                  { className: 'tb-note-actions' },
                  h(
                    'button',
                    { type: 'button', className: 'tb-btn', disabled: constraintEditor.busy === true, onClick: () => setConstraintEditor(null) },
                    t('panel.cancel'),
                  ),
                  h(
                    'button',
                    { type: 'button', className: 'tb-btn primary', disabled: constraintEditor.busy === true, onClick: saveConstraint },
                    t('panel.save'),
                  ),
                ),
              ),
            )
          : null,
      )
    }

    /** 全选 + folder/file checkbox selector for per-workspace snapshots. */
    function WorkspacePathSelector(props) {
      const t = typeof props?.t === 'function' ? props.t : (key) => key
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
      const workspace = props?.workspace || null
      const cwd = workspace?.cwd || ''
      const [state, setState] = React.useState({ loading: true, entries: [], excludePaths: [], error: '', saving: false })
      const [expanded, setExpanded] = React.useState({})
      const masterRef = React.useRef(null)
      const workspaceEnabled = workspace?.enabled === true
      const selectable = workspace?.mode === 'workspace' && workspace?.exists !== false && Boolean(cwd)

      const load = async () => {
        if (!sessionId && !cwd) return
        setState((previous) => ({ ...previous, loading: true, error: '' }))
        try {
          const body = await request('action', {
            method: 'POST',
            body: { action: 'workspace-tree', ...(sessionId ? { sessionId } : {}), ...(cwd ? { cwd } : {}) },
          })
          setState({
            loading: false,
            entries: Array.isArray(body.entries) ? body.entries : [],
            excludePaths: Array.isArray(body.excludePaths) ? body.excludePaths : [],
            error: '',
            saving: false,
          })
        } catch (error) {
          setState((previous) => ({ ...previous, loading: false, error: error?.message || String(error) }))
        }
      }

      React.useEffect(() => {
        load()
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [sessionId, cwd, workspaceEnabled])

      React.useEffect(() => {
        if (!masterRef.current) return
        const excluded = (entry) => state.excludePaths.some((value) => entry.path === value || entry.path.startsWith(`${value}/`))
        const selected = state.entries.filter((entry) => !excluded(entry)).length
        masterRef.current.indeterminate = workspaceEnabled && state.excludePaths.length > 0 && selected > 0
      }, [state.excludePaths, state.entries, workspaceEnabled])

      const savePaths = async (excludePaths) => {
        if (state.saving) return
        setState((previous) => ({ ...previous, saving: true, error: '' }))
        try {
          const body = await request('action', {
            method: 'POST',
            body: {
              action: 'set-workspace-paths',
              ...(sessionId ? { sessionId } : {}),
              ...(cwd ? { cwd } : {}),
              excludePaths,
            },
          })
          const nextExcludes = Array.isArray(body.workspace?.excludePaths) ? body.workspace.excludePaths : excludePaths
          setState((previous) => ({ ...previous, excludePaths: nextExcludes, saving: false }))
          if (typeof props?.onChanged === 'function') props.onChanged(body.workspace)
        } catch (error) {
          setState((previous) => ({ ...previous, saving: false, error: error?.message || String(error) }))
        }
      }

      const setEnabled = async (enabled) => {
        if (state.saving) return
        setState((previous) => ({ ...previous, saving: true, error: '' }))
        try {
          await request('action', {
            method: 'POST',
            body: {
              action: 'set-workspace',
              ...(sessionId ? { sessionId } : {}),
              ...(cwd ? { cwd } : {}),
              enabled,
            },
          })
          if (enabled) {
            await savePaths([])
          } else {
            setState((previous) => ({ ...previous, saving: false }))
            if (typeof props?.onChanged === 'function') props.onChanged(null)
          }
        } catch (error) {
          setState((previous) => ({ ...previous, saving: false, error: error?.message || String(error) }))
        }
      }

      const toggleEntry = async (entry, checked) => {
        if (state.excludePaths.includes(entry.path)) {
          await savePaths(state.excludePaths.filter((value) => value !== entry.path))
        } else {
          const next = state.excludePaths
            .filter((value) => value !== entry.path && !value.startsWith(`${entry.path}/`))
            .concat(checked ? [] : [entry.path])
          await savePaths(next)
        }
      }

      const toggleExpand = (folderPath) => {
        setExpanded((previous) => ({ ...previous, [folderPath]: !previous[folderPath] }))
      }
      const hiddenByCollapse = (entry) => {
        const segments = entry.path.split('/')
        for (let index = 1; index < segments.length; index += 1) {
          const ancestor = segments.slice(0, index).join('/')
          if (!expanded[ancestor]) return true
        }
        return false
      }
      const visibleEntries = state.entries.filter((entry) => !hiddenByCollapse(entry))
      const entries = state.entries
      const excludes = state.excludePaths
      const excludedByAncestor = (entry) => excludes.some((value) => entry.path.startsWith(`${value}/`))
      const selectedCount = entries.filter((entry) => !excludedByAncestor(entry) && !excludes.includes(entry.path)).length
      const masterDisabled = !selectable || state.loading || state.saving
      return h(
        'div',
        { className: 'tb-ws-select' },
        h(
          'label',
          { className: 'tb-ws-master' },
          h('input', {
            ref: masterRef,
            type: 'checkbox',
            checked: workspaceEnabled && excludes.length === 0,
            disabled: masterDisabled,
            'aria-label': t('panel.recordThis'),
            onChange: (event) => setEnabled(event.target.checked),
          }),
          h('span', null, t('panel.recordThis')),
          h('span', { className: 'tb-ws-count' }, t('panel.selectAllHint')),
        ),
        state.loading
          ? h('span', { className: 'tb-ws-hint' }, t('panel.pathsLoading'))
          : state.error
            ? h('span', { className: 'tb-ws-hint err' }, format(t('panel.pathsFailed'), { error: state.error }))
            : [
                h(
                  'span',
                  { className: 'tb-ws-count' },
                  format(t('panel.selectedCount'), { selected: selectedCount, total: entries.length }),
                  workspaceEnabled && selectedCount === 0 ? ` · ${t('panel.selectNothing')}` : '',
                ),
                h(
                  'div',
                  { className: 'tb-ws-tree' },
                  ...visibleEntries.map((entry) => {
                    const inherited = excludedByAncestor(entry)
                    const excluded = excludes.includes(entry.path)
                    const checked = !inherited && !excluded
                    const disabled = inherited || !workspaceEnabled || state.saving
                    const depth = entry.path.split('/').length - 1
                    const isDir = entry.type === 'dir'
                    const open = expanded[entry.path] === true
                    return h(
                      'div',
                      { key: entry.path, className: `tb-ws-node${isDir ? ' dir' : ''}${disabled ? ' disabled' : ''}`, title: entry.path, style: { paddingLeft: 5 + depth * 14 } },
                      isDir
                        ? h(
                            'button',
                            {
                              type: 'button',
                              className: 'tb-ws-caret',
                              title: open ? t('panel.collapseFolder') : t('panel.expandFolder'),
                              'aria-expanded': open,
                              onClick: () => toggleExpand(entry.path),
                            },
                            open ? '▾' : '▸',
                          )
                        : h('span', { className: 'tb-ws-caret-space' }),
                      h('input', {
                        type: 'checkbox',
                        checked,
                        disabled,
                        onChange: (event) => toggleEntry(entry, event.target.checked),
                      }),
                      h('span', { className: 'tb-ws-folder' }, isDir ? '📁' : '📄'),
                      h(
                        'span',
                        {
                          className: 'tb-ws-name',
                          onClick: isDir ? () => toggleExpand(entry.path) : undefined,
                        },
                        entry.path,
                      ),
                    )
                  }),
                ),
              ],
      )
    }

    /** Draw the per-workspace recording switch and the enabled-workspace list. */
    /** Constraints card: workspace-scoped and current-Session-scoped lists. */
    function renderConstraints({
      workspaceConstraints,
      sessionConstraints,
      cwd,
      sessionId,
      t,
      busy,
      onAdd,
      onEdit,
      onDelete,
    }) {
      const workspace = Array.isArray(workspaceConstraints) ? workspaceConstraints : []
      const session = Array.isArray(sessionConstraints) ? sessionConstraints : []
      const rows = (items, scope) =>
        items.length === 0
          ? h('div', { className: 'tb-ws-hint tb-constraints-empty' }, t('panel.constraintEmpty'))
          : h(
              'div',
              { className: 'tb-constraint-list' },
              ...items.map((entry, index) =>
                h(
                  'div',
                  { key: `${scope}:${entry.id}`, className: 'tb-constraint-row' },
                  h('span', { className: 'tb-constraint-index' }, `${index + 1}.`),
                  entry.inherited ? h('span', { className: 'tb-chip', title: entry.workspace }, t('panel.constraintInherited')) : null,
                  h('span', { className: 'tb-constraint-text', title: entry.text }, entry.text),
                  h(
                    'div',
                    { className: 'tb-constraint-actions' },
                    h('button', { type: 'button', className: 'tb-btn', disabled: busy !== '', onClick: () => onEdit(entry, scope) }, t('board.edit')),
                    h('button', { type: 'button', className: 'tb-btn danger', disabled: busy !== '', onClick: () => onDelete(entry, scope) }, t('board.delete')),
                  ),
                ),
              ),
            )
      const group = (scope) => {
        const items = scope === 'workspace' ? workspace : session
        return h(
          'div',
          { className: 'tb-constraint-group' },
          h(
            'div',
            { className: 'tb-constraint-group-head' },
            h('span', { className: 'tb-constraint-sub' }, scope === 'workspace' ? t('panel.workspaceConstraints') : t('panel.sessionConstraints')),
            h('span', { className: 'tb-chip' }, format(t('panel.constraintCount'), { count: items.length })),
            h('span', { style: { flex: 1 } }),
            h(
              'button',
              {
                type: 'button',
                className: 'tb-btn primary',
                disabled: busy !== '' || (scope === 'workspace' ? !cwd : !sessionId),
                onClick: () => onAdd(scope),
              },
              `+ ${scope === 'workspace' ? t('panel.addWorkspaceConstraint') : t('panel.addSessionConstraint')}`,
            ),
          ),
          h(
            'div',
            { className: 'tb-ws-hint' },
            scope === 'workspace' ? t('panel.workspaceConstraintHint') : t('panel.sessionConstraintHint'),
          ),
          rows(items, scope),
        )
      }
      return h(
        'div',
        { className: 'tb-constraints' },
        h(
          'div',
          { className: 'tb-constraints-head' },
          h('span', { className: 'tb-ws-title' }, `📌 ${t('panel.constraintsTitle')}`),
          h('span', { className: 'tb-ws-hint' }, t('panel.constraintsHint')),
        ),
        group('workspace'),
        group('session'),
      )
    }

    function renderWorkspaceSection({ workspace, gitOff, busy, t, toggleWorkspace, sessionId, onWorkspaceChanged, open, onToggle }) {
      if (!workspace) return null
      const cwd = workspace.cwd
      const mode = workspace.mode
      const checked = mode === 'all' || workspace.enabled === true
      const reason = gitOff
        ? t('panel.recordDisabledNoGit')
        : !cwd || workspace.exists === false
          ? t('panel.recordMissing')
          : mode === 'all'
            ? t('panel.recordAll')
            : mode === 'off'
              ? t('panel.recordFixedOff')
              : t('panel.recordThisHint')
      const list = (items, kind) =>
        Array.isArray(items) && items.length > 0
          ? h(
              'div',
              { className: 'tb-ws-list' },
              h('span', { className: 'tb-ws-hint' }, kind === 'enabled' ? t('panel.enabledWorkspaces') : t('panel.excludedWorkspaces')),
              ...items.map((entry) =>
                h(
                  'div',
                  { key: kind + entry.path, className: 'tb-ws-item' },
                  h('span', { className: 'tb-ws-path', title: entry.path }, entry.path),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'tb-btn',
                      disabled: busy !== '',
                      onClick: () => toggleWorkspace(kind === 'excluded', entry.path),
                    },
                    kind === 'enabled' ? t('panel.disableThis') : t('panel.restoreThis'),
                  ),
                ),
              ),
            )
          : null
      return h(
        'div',
        { className: 'tb-ws' },
        h(
          'button',
          {
            type: 'button',
            className: 'tb-ws-summary',
            title: `${t('panel.workspaceSectionTitle')} · ${reason}`,
            'aria-expanded': open === true,
            onClick: typeof onToggle === 'function' ? onToggle : undefined,
          },
          h('span', { className: 'tb-ws-caret' }, open ? '▾' : '▸'),
          h('span', { className: 'tb-ws-title' }, t('panel.workspaceSectionTitle')),
          cwd ? h('span', { className: 'tb-ws-path', title: cwd }, cwd) : null,
          h('span', { className: `tb-chip ${checked ? 'ok' : 'warn'}` }, checked ? t('panel.recordOn') : t('panel.recordOff')),
        ),
        open
          ? h(
              'div',
              { className: 'tb-ws-body' },
              h('div', { className: 'tb-ws-row' }, h('span', { className: 'tb-ws-text' }, h('span', { className: 'tb-ws-hint' }, reason))),
              mode === 'workspace' && cwd
                ? h(WorkspacePathSelector, {
                    sessionId,
                    workspace,
                    t,
                    onChanged: typeof onWorkspaceChanged === 'function' ? onWorkspaceChanged : undefined,
                  })
                : null,
              list(workspace.enabledWorkspaces, 'enabled'),
              list(workspace.excludedWorkspaces, 'excluded'),
            )
          : null,
      )
    }

    /** Draw one branch node and its turn rows. */
    function renderSession({ session, t, act, busy, disabledReason, gitOff, currentRef, style }) {
      const grouped = turnRows(session.checkpoints ?? [], t)
      const rows = grouped.rows
      const reason = disabledReason
      return h(
        'div',
        { key: session.sessionId, ref: currentRef, className: `tb-session${session.isCurrent ? ' current' : ''}`, style },
        h(
          'div',
          { className: 'tb-session-head' },
          h(TimebackIcon, { size: 14 }),
          h('span', { className: 'tb-session-title', title: session.sessionId }, session.title || `${session.sessionId.slice(0, 10)}…`),
          session.isCurrent ? h('span', { className: 'tb-chip ok' }, t('panel.current')) : null,
          session.running ? h('span', { className: 'tb-chip run' }, t('panel.running')) : null,
          session.parentSessionId
            ? h('span', { className: 'tb-chip', title: session.parentSessionId }, `${t('panel.branch')} · ${t('panel.seq')} ${session.forkAtSeq ?? '?'}`)
            : null,
          session.cwd
            ? h(
                'span',
                { className: 'tb-muted tb-small', title: session.cwd, style: { maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                session.cwd,
              )
            : null,
        ),
        session.status?.error
          ? h('div', { className: 'tb-feedback warn', style: { margin: '6px 10px 0' } }, `${t('panel.captureError')}: ${session.status.error}`)
          : null,
        rows.length === 0
          ? h(
              'div',
              { className: 'tb-empty tb-small' },
              session.status?.error
                ? `${t('panel.emptyWithError')} ${session.status.error}`
                : session.recording === false
                  ? t('panel.emptyNotRecording')
                  : t('panel.empty'),
            )
          : rows.map(({ key, checkpoint }) => {
              const canBranch = Number.isInteger(checkpoint.seq)
              const canFiles = checkpoint.hasSnapshot === true && !gitOff
              const files = checkpoint.files
              const capped = files?.truncated ? `+` : ''
              const buttonDisabled = busy !== '' || reason !== ''
              const reasonTitle = reason || ''
              return h(
                'div',
                { key, className: 'tb-turn' },
                h(
                  'div',
                  { className: 'tb-turn-head' },
                  h('span', { className: 'tb-turn-label' }, checkpointName(checkpoint, t)),
                  checkpoint.prompt ? h('span', { className: 'tb-prompt', title: checkpoint.prompt }, `“${checkpoint.prompt}”`) : null,
                  checkpoint.createdAt ? h('span', { className: 'tb-muted tb-small' }, clock(checkpoint.createdAt)) : null,
                  checkpoint.hasSnapshot === false ? h('span', { className: 'tb-chip warn' }, t('panel.noSnapshot')) : null,
                  h(
                    'span',
                    { className: 'tb-actions' },
                    files
                      ? h(
                          'span',
                          { className: 'tb-delta', title: t('panel.filesCapped') },
                          files.added ? h('span', { className: 'add' }, `+${files.added}${capped}`) : null,
                          files.modified ? h('span', { className: 'mod' }, `~${files.modified}${capped}`) : null,
                          files.deleted ? h('span', { className: 'del' }, `-${files.deleted}${capped}`) : null,
                        )
                      : null,
                    canBranch && canFiles
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'tb-btn danger',
                            disabled: buttonDisabled,
                            title: reasonTitle || t('panel.rewind'),
                            'aria-label': `${checkpointName(checkpoint, t)} ${t('panel.rewind')}`,
                            onClick: () => act('rewind', checkpoint),
                          },
                          t('panel.rewind'),
                        )
                      : null,
                    canFiles
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'tb-btn',
                            disabled: buttonDisabled,
                            title: reasonTitle || t('panel.rewindFiles'),
                            'aria-label': `${checkpointName(checkpoint, t)} ${t('panel.rewindFiles')}`,
                            onClick: () => act('restore-files', checkpoint),
                          },
                          t('panel.rewindFiles'),
                        )
                      : null,
                    canBranch
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'tb-btn',
                            disabled: buttonDisabled,
                            title: reasonTitle || t('panel.branchOnly'),
                            'aria-label': `${checkpointName(checkpoint, t)} ${t('panel.branchOnly')}`,
                            onClick: () => act('rewind', checkpoint, 'branch-only'),
                          },
                          t('panel.branchOnly'),
                        )
                      : null,
                    !canBranch
                      ? h('span', { className: 'tb-muted tb-small', title: t('panel.noBranchHint') }, 'ⓘ')
                      : null,
                  ),
                ),
              )
            }),
        grouped.truncated
          ? h('div', { className: 'tb-muted tb-small', style: { padding: '4px 10px 8px' } }, format(t('panel.rowTruncated'), { count: MAX_ROWS }))
          : null,
      )
    }

    /**
     * The slot entry must never render as a silent black panel: a render crash
     * is caught here and shown with its message instead.
     */
    class PanelBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error, info) {
        console.error('[timeback] panel crashed', error, info)
      }

      render() {
        if (this.state.error !== null) {
          const message = this.state.error?.message ? String(this.state.error.message) : String(this.state.error)
          return h(
            'div',
            { className: 'tb-panel' },
            h(
              'div',
              { className: 'tb-head' },
              h(TimebackIcon, { size: 16 }),
              h('span', { className: 'tb-title' }, '时间回溯 · Timeback'),
              h('span', { className: 'tb-muted tb-small' }, BUILD),
            ),
            h(
              'div',
              { className: 'tb-body' },
              h('div', { className: 'tb-feedback err', role: 'alert' }, `面板渲染失败 / Panel render failed: ${message}`),
              h('p', { className: 'tb-ws-hint' }, '请按 F12 打开 Console 查看 [timeback] 报错，并把错误发给我。你可以先用 get_goal 之类的普通功能；文件快照与开关仍可通过 timeback_workspace 工具操作。'),
            ),
          )
        }
        return h(TimebackPanel, this.props)
      }
    }

    /** Error boundary for the global board page (reuses the panel fallback). */
    class BoardBoundary extends PanelBoundary {
      render() {
        if (this.state.error !== null) return super.render()
        return h(BoardPanel, this.props)
      }
    }

    /**
     * Workspace recording checkbox shown in the New Session row, i.e. right
     * after a Workspace is created. The flag belongs to the workspace
     * directory, so every Session in it shares it.
     */
    function HeroRecordingToggle(props) {
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
      const t = typeof props?.t === 'function' ? props.t : (key) => key
      const [state, setState] = React.useState({ workspace: null, error: null })
      const [busy, setBusy] = React.useState(false)

      React.useEffect(() => {
        if (!sessionId) return undefined
        let disposed = false
        const controller = new AbortController()
        const load = async () => {
          try {
            const response = await fetch(`${API}/tree?session=${encodeURIComponent(sessionId)}`, {
              credentials: 'same-origin',
              headers: { accept: 'application/json' },
              signal: controller.signal,
            })
            const body = await response.json()
            if (disposed) return
            if (!response.ok || body?.ok === false) throw new Error(body?.error || `HTTP ${response.status}`)
            setState({ workspace: body.workspace ?? null, error: null })
          } catch (error) {
            if (disposed || error?.name === 'AbortError') return
            setState({ workspace: null, error: error?.message || String(error) })
          }
        }
        load()
        return () => {
          disposed = true
          controller.abort()
        }
      }, [sessionId])

      const toggle = async (enabled) => {
        if (busy) return
        setBusy(true)
        try {
          // A brand-new Session may not be persisted yet, so resolving its cwd by
          // session id can fail. The workspace path is already known from the tree
          // payload, and an explicit cwd always wins on the host side.
          const cwd = state.workspace?.cwd || ''
          const result = await request('action', {
            method: 'POST',
            body: { action: 'set-workspace', ...(cwd ? { cwd } : { sessionId }), enabled },
          })
          setState({ workspace: result.workspace ?? state.workspace, error: null })
        } catch (error) {
          setState({ workspace: state.workspace, error: error?.message || String(error) })
        } finally {
          setBusy(false)
        }
      }

      const workspace = state.workspace
      if (!workspace || !workspace.cwd) return null
      const fixed = workspace.mode !== 'workspace'
      const disabled = fixed || busy || workspace.exists === false
      const hint = fixed
        ? workspace.mode === 'all'
          ? t('hero.recordAll')
          : t('hero.recordOff')
        : t('hero.recordHint')
      return h(
        'label',
        { className: 'tb-hero', title: state.error ? format(t('hero.recordError'), { error: state.error }) : hint },
        h('input', {
          type: 'checkbox',
          checked: workspace.enabled === true,
          disabled,
          'aria-label': t('hero.record'),
          onChange: (event) => toggle(event.target.checked),
        }),
        h('span', null, t('hero.record')),
        h('span', { className: 'tb-hero-name', title: workspace.cwd }, baseName(workspace.cwd)),
        state.error ? h('span', { className: 'tb-hero-err', title: state.error }, state.error) : null,
      )
    }

    /* ---------------------------------------------------------------- */
    /* entry points                                                      */
    /* ---------------------------------------------------------------- */

    function ComposerPill(props) {
      const t = typeof props?.t === 'function' ? props.t : (key) => key
      if (!props?.sessionId) return null
      return h(
        'button',
        {
          type: 'button',
          className: 'tb-pill',
          title: t('header.open'),
          'aria-label': t('header.open'),
          onClick: () => {
            if (typeof openPanelBridge === 'function') openPanelBridge()
          },
        },
        h(TimebackIcon, { size: 14 }),
        h('span', null, t('pill.open')),
      )
    }

    /* ---------------------------------------------------------------- */
    /* header button                                                     */
    /* ---------------------------------------------------------------- */

    function HeaderButton(props) {
      const t = typeof props?.t === 'function' ? props.t : (key) => key
      const open = props?.open
      if (!props?.sessionId) return null
      return h(
        'button',
        {
          type: 'button',
          className: 'tb-iconbtn',
          title: t('header.open'),
          'aria-label': t('header.open'),
          onClick: () => {
            if (typeof open === 'function') open()
          },
        },
        h(TimebackIcon, { size: 18 }),
      )
    }

    /* ---------------------------------------------------------------- */
    /* global notes board page                                           */
    /* ---------------------------------------------------------------- */

    const BOARD_NOTE_W = 232
    const BOARD_NOTE_H = 176
    const BOARD_STAGE_W = 4000
    const BOARD_STAGE_H = 3000
    const BOARD_COLORS = ['#e6b84c', '#ff8f7a', '#7ad3ff', '#8be28b', '#d9a8ff', '#ffffff']
    const BOARD_INKS = [
      '#e6b84c', '#ff7a7a', '#7ad3ff', '#8be28b', '#d9a8ff', '#ffffff',
      '#ff9f43', '#ff6b81', '#54a0ff', '#00d2d3', '#10ac84', '#f368e0',
      '#576574', '#222f3e', '#feca57', '#48dbfb',
    ]

    /** #rrggbb -> [r,g,b]. */
    function hexToRgb(value) {
      const match = /^#?([0-9a-f]{6})$/i.exec(String(value || '').trim())
      if (!match) return [255, 255, 255]
      const number = parseInt(match[1], 16)
      return [(number >> 16) & 255, (number >> 8) & 255, number & 255]
    }

    /** [r,g,b] -> #rrggbb. */
    function rgbToHex(rgb) {
      return `#${rgb.map((value) => Math.min(255, Math.max(0, Math.round(Number(value) || 0))).toString(16).padStart(2, '0')).join('')}`
    }

    /** Normalize any CSS color string (#rgb, #rrggbbaa, rgb()/rgba()) to #rrggbb. */
    function normalizeCssColor(value) {
      const raw = String(value || '').trim().toLowerCase()
      if (raw === '') return ''
      const short = /^#([0-9a-f]{3})$/.exec(raw)
      if (short) return `#${[...short[1]].map((char) => char + char).join('')}`
      const hex = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(raw)
      if (hex) return `#${hex[1]}`
      const rgb = /^rgba?\(\s*([0-9.]+%?)[\s,]+([0-9.]+%?)[\s,]+([0-9.]+%?)/.exec(raw)
      if (rgb) {
        const channel = (part) => (part.endsWith('%') ? Math.round((parseFloat(part) * 255) / 100) : Math.round(parseFloat(part)))
        return rgbToHex([channel(rgb[1]), channel(rgb[2]), channel(rgb[3])])
      }
      return ''
    }

    const BOARD_ANCHORS = ['top', 'right', 'bottom', 'left']

    function emptyBoardCanvas() {
      return { notes: {}, background: [], drawings: {}, edges: [], texts: [], windows: [] }
    }

    /** Parse CSV/TSV/Markdown-table text into a rectangular cell grid. */
    function parseTableText(text) {
      const lines = String(text ?? '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
      while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
      if (lines.length === 0) return [['']]
      if (lines.filter((line) => line.includes('|')).length >= 2) {
        const rows = []
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed.includes('|')) continue
          if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(trimmed)) continue
          let cells = trimmed.split('|').map((cell) => cell.trim())
          if (cells.length > 0 && cells[0] === '') cells = cells.slice(1)
          if (cells.length > 0 && cells[cells.length - 1] === '') cells = cells.slice(0, -1)
          rows.push(cells)
        }
        if (rows.length > 0) return rows.slice(0, 50).map((row) => row.slice(0, 20))
      }
      const delimiter = lines.some((line) => line.includes('\t')) ? '\t' : ','
      const rows = []
      let row = []
      let cell = ''
      let quoted = false
      const pushCell = () => {
        row.push(cell)
        cell = ''
      }
      const pushRow = () => {
        pushCell()
        rows.push(row)
        row = []
      }
      for (let index = 0; index < text.length; index += 1) {
        const char = text[index]
        if (quoted) {
          if (char === '"' && text[index + 1] === '"') {
            cell += '"'
            index += 1
          } else if (char === '"') quoted = false
          else cell += char
          continue
        }
        if (char === '"') quoted = true
        else if (char === delimiter) pushCell()
        else if (char === '\n') pushRow()
        else if (char !== '\r') cell += char
      }
      if (cell !== '' || row.length > 0) pushRow()
      if (rows.length === 0) return [['']]
      return rows.slice(0, 50).map((entry) => entry.slice(0, 20).map((value) => value.slice(0, 500)))
    }

    /** Detect table input that parseTableText would silently truncate. */
    function tableInputLimited(text) {
      const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
      while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
      if (lines.length > 50) return true
      for (const line of lines) {
        const cells = line.includes('\t') ? line.split('\t') : line.split(',')
        if (cells.length > 20 || cells.some((cell) => cell.length > 500)) return true
      }
      return false
    }

    /** Serialize a table grid back to editable TSV text. */
    function tableRowsToText(rows) {
      return (Array.isArray(rows) ? rows : []).map((row) => (Array.isArray(row) ? row : []).join('\t')).join('\n')
    }

    /** Deep-copy the sticky canvas so React sees new references. */
    function cloneBoardCanvas(value) {
      const canvas = value && typeof value === 'object' ? value : {}
      const copyStrokes = (strokes) =>
        (Array.isArray(strokes) ? strokes : []).map((stroke) => ({
          ...stroke,
          points: (Array.isArray(stroke.points) ? stroke.points : []).map((point) => [...point]),
        }))
      return {
        notes: Object.fromEntries(
          Object.entries(canvas.notes && typeof canvas.notes === 'object' ? canvas.notes : {}).map(([id, layout]) => [id, { ...layout }]),
        ),
        background: copyStrokes(canvas.background),
        drawings: Object.fromEntries(
          Object.entries(canvas.drawings && typeof canvas.drawings === 'object' ? canvas.drawings : {}).map(([id, strokes]) => [id, copyStrokes(strokes)]),
        ),
        texts: (Array.isArray(canvas.texts) ? canvas.texts : []).map((text) => ({ ...text })),
        windows: (Array.isArray(canvas.windows) ? canvas.windows : []).map((window) => ({
          ...window,
          ...(Array.isArray(window.rows) ? { rows: window.rows.map((row) => [...row]) } : {}),
        })),
        edges: (Array.isArray(canvas.edges) ? canvas.edges : []).map((edge) => ({
          ...edge,
          from: { ...(edge.from ?? {}) },
          to: { ...(edge.to ?? {}) },
        })),
      }
    }

    /** World coordinates of one sticky anchor point. */
    function boardAnchorPoint(layout, anchor) {
      const x = Number(layout?.x) || 0
      const y = Number(layout?.y) || 0
      const width = Math.min(640, Math.max(160, Number(layout?.width) || BOARD_NOTE_W))
      const height = Math.min(560, Math.max(120, Number(layout?.height) || BOARD_NOTE_H))
      if (anchor === 'top') return [x + width / 2, y]
      if (anchor === 'right') return [x + width, y + height / 2]
      if (anchor === 'bottom') return [x + width / 2, y + height]
      return [x, y + height / 2]
    }

    /** Nearest anchor id to a world point. */
    function nearestBoardAnchor(layout, point) {
      let best = BOARD_ANCHORS[0]
      let bestDistance = Infinity
      for (const anchor of BOARD_ANCHORS) {
        const [x, y] = boardAnchorPoint(layout, anchor)
        const distance = Math.hypot(x - point[0], y - point[1])
        if (distance < bestDistance) {
          bestDistance = distance
          best = anchor
        }
      }
      return best
    }

    /** Cubic path between two anchor points (same path in both directions). */
    function boardEdgePath(from, to) {
      let [x1, y1] = from
      let [x2, y2] = to
      if (x1 > x2 || (x1 === x2 && y1 > y2)) {
        ;[x1, x2] = [x2, x1]
        ;[y1, y2] = [y2, y1]
      }
      const dx = Math.max(24, Math.abs(x2 - x1) * 0.4)
      const dy = Math.max(20, Math.abs(y2 - y1) * 0.25)
      return `M ${x1} ${y1} C ${x1 + dx} ${y1 + (y2 >= y1 ? dy : -dy)}, ${x2 - dx} ${y2 + (y1 >= y2 ? dy : -dy)}, ${x2} ${y2}`
    }

    /** Arrowhead polygon points for one arrow stroke. */
    function boardArrowHead(first, last, size) {
      const dx = last[0] - first[0]
      const dy = last[1] - first[1]
      const length = Math.hypot(dx, dy)
      if (length < 1) return ''
      const ux = dx / length
      const uy = dy / length
      const px = -uy
      const py = ux
      const head = Math.min(18, Math.max(8, size * 4))
      const width = head * 0.55
      const p1 = `${last[0] - ux * head + px * width},${last[1] - uy * head + py * width}`
      const p2 = `${last[0] - ux * head - px * width},${last[1] - uy * head - py * width}`
      return `${last[0]},${last[1]} ${p1} ${p2}`
    }

    /** Render pen strokes and common shapes for one stroke layer. */
    /** Smooth a freehand point list with Catmull-Rom -> cubic Bezier. */
    function smoothStrokePath(points) {
      const list = Array.isArray(points) ? points : []
      if (list.length === 0) return ''
      if (list.length === 1) return `M ${list[0][0]} ${list[0][1]} L ${list[0][0] + 0.1} ${list[0][1] + 0.1}`
      if (list.length === 2) return `M ${list[0][0]} ${list[0][1]} L ${list[1][0]} ${list[1][1]}`
      let d = `M ${list[0][0]} ${list[0][1]}`
      for (let index = 0; index < list.length - 1; index += 1) {
        const p0 = list[index - 1] ?? list[index]
        const p1 = list[index]
        const p2 = list[index + 1]
        const p3 = list[index + 2] ?? p2
        const cp1x = p1[0] + (p2[0] - p0[0]) / 6
        const cp1y = p1[1] + (p2[1] - p0[1]) / 6
        const cp2x = p2[0] - (p3[0] - p1[0]) / 6
        const cp2y = p2[1] - (p3[1] - p1[1]) / 6
        d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${p2[0]} ${p2[1]}`
      }
      return d
    }

    function boardStrokeElements(strokes, keyPrefix) {
      return (strokes ?? []).map((stroke, index) => {
        const key = `${keyPrefix}-${index}`
        const points = stroke.points ?? []
        const kind = stroke.kind || 'pen'
        const color = stroke.color
        const width = stroke.width
        if (kind === 'pen' || points.length < 2) {
          return h('path', {
            key,
            d: smoothStrokePath(points),
            fill: 'none',
            stroke: color,
            strokeWidth: width,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
          })
        }
        const a = points[0]
        const b = points[1]
        const x = Math.min(a[0], b[0])
        const y = Math.min(a[1], b[1])
        const w = Math.abs(b[0] - a[0])
        const hgt = Math.abs(b[1] - a[1])
        if (kind === 'rect') {
          return h('rect', { key, x, y, width: w, height: hgt, rx: 2, fill: 'none', stroke: color, strokeWidth: width })
        }
        if (kind === 'ellipse') {
          return h('ellipse', { key, cx: x + w / 2, cy: y + hgt / 2, rx: w / 2, ry: hgt / 2, fill: 'none', stroke: color, strokeWidth: width })
        }
        if (kind === 'line') {
          return h('line', { key, x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: color, strokeWidth: width, strokeLinecap: 'round' })
        }
        if (kind === 'triangle') {
          return h('polygon', {
            key,
            points: `${(a[0] + b[0]) / 2},${y} ${x},${y + hgt} ${x + w},${y + hgt}`,
            fill: 'none',
            stroke: color,
            strokeWidth: width,
            strokeLinejoin: 'round',
          })
        }
        if (kind === 'arrow') {
          return h(
            'g',
            { key },
            h('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: color, strokeWidth: width, strokeLinecap: 'round' }),
            h('polygon', { points: boardArrowHead(a, b, width), fill: color, stroke: 'none' }),
          )
        }
        return h('path', {
          key,
          d: smoothStrokePath(points),
          fill: 'none',
          stroke: color,
          strokeWidth: width,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        })
      })
    }

    /** Whether an eraser click hits one stroke. */
    function boardStrokeHit(stroke, point) {
      const points = stroke.points ?? []
      if ((stroke.kind || 'pen') === 'pen') {
        return points.some(([x, y]) => Math.hypot(x - point[0], y - point[1]) < 12)
      }
      if (points.length < 2) return false
      const [a, b] = points
      return (
        point[0] >= Math.min(a[0], b[0]) - 10 &&
        point[0] <= Math.max(a[0], b[0]) + 10 &&
        point[1] >= Math.min(a[1], b[1]) - 10 &&
        point[1] <= Math.max(a[1], b[1]) + 10
      )
    }

    /** Default position/colour for a note without a saved layout. */
    function autoBoardLayout(index) {
      const columns = 5
      return {
        x: 24 + (index % columns) * (BOARD_NOTE_W + 20),
        y: 24 + Math.floor(index / columns) * (BOARD_NOTE_H + 20),
        width: BOARD_NOTE_W,
        height: BOARD_NOTE_H,
        z: index,
        kind: 'sticky',
        color: '#ffffff',
      }
    }

    function escapeHtmlText(text) {
      return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
    }

    /** Inline Markdown -> HTML for the rich editor. */
    function inlineMarkdownToHtml(text) {
      const pattern = /(<span style="[^"]*color:\s*(?:#[0-9a-f]{3,8}|rgba?\([^)]*\))[^"]*">[\s\S]*?<\/span>|\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|~~[^~]+~~|\*[^*\n]+\*|_[^_\n]+_)/gi
      let html = ''
      let last = 0
      let match
      while ((match = pattern.exec(text)) !== null) {
        html += escapeHtmlText(text.slice(last, match.index))
        const token = match[0]
        if (token.startsWith('<span')) {
          const span = /^<span style="[^"]*color:\s*([^";]+)[^"]*">([\s\S]*?)<\/span>$/i.exec(token)
          const color = span ? normalizeCssColor(span[1]) : ''
          html += color
            ? `<span style="color:${color}">${inlineMarkdownToHtml(span[2])}</span>`
            : escapeHtmlText(token)
        } else if (token.startsWith('**') || token.startsWith('__')) {
          html += `<strong>${inlineMarkdownToHtml(token.slice(2, -2))}</strong>`
        } else if (token.startsWith('~~')) {
          html += `<del>${inlineMarkdownToHtml(token.slice(2, -2))}</del>`
        } else if (token.startsWith('`')) {
          html += `<code>${escapeHtmlText(token.slice(1, -1))}</code>`
        } else if (token.startsWith('[')) {
          const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token)
          html += link ? `<a href="${escapeHtmlText(link[2])}">${inlineMarkdownToHtml(link[1])}</a>` : escapeHtmlText(token)
        } else {
          html += `<em>${inlineMarkdownToHtml(token.slice(1, -1))}</em>`
        }
        last = match.index + token.length
      }
      return html + escapeHtmlText(text.slice(last))
    }

    /** Markdown document -> editable HTML for the WYSIWYG editor. */
    function markdownToEditorHtml(markdown) {
      const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')
      const out = []
      let index = 0
      while (index < lines.length) {
        const line = lines[index]
        if (/^\s*$/.test(line)) {
          index += 1
          continue
        }
        const fence = /^```(\w*)\s*$/.exec(line)
        if (fence) {
          const code = []
          index += 1
          while (index < lines.length && !/^```\s*$/.test(lines[index])) {
            code.push(lines[index])
            index += 1
          }
          index += 1
          out.push(`<pre><code>${escapeHtmlText(code.join('\n'))}</code></pre>`)
          continue
        }
        const heading = /^(#{1,6})\s+(.*)$/.exec(line)
        if (heading) {
          out.push(`<h${heading[1].length}>${inlineMarkdownToHtml(heading[2])}</h${heading[1].length}>`)
          index += 1
          continue
        }
        if (/^\s*([-*_])\s*\1\s*\1[\s\S]*$/.test(line)) {
          out.push('<hr>')
          index += 1
          continue
        }
        if (/^>\s?/.test(line)) {
          const quote = []
          while (index < lines.length && /^>\s?/.test(lines[index])) {
            quote.push(lines[index].replace(/^>\s?/, ''))
            index += 1
          }
          out.push(`<blockquote>${markdownToEditorHtml(quote.join('\n'))}</blockquote>`)
          continue
        }
        const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
        const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
        if (bullet || numbered) {
          const ordered = Boolean(numbered)
          const items = []
          while (index < lines.length) {
            const current = ordered ? /^\s*\d+[.)]\s+(.*)$/.exec(lines[index]) : /^\s*[-*+]\s+(.*)$/.exec(lines[index])
            if (!current) break
            items.push(`<li>${inlineMarkdownToHtml(current[1])}</li>`)
            index += 1
          }
          out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`)
          continue
        }
        const paragraph = []
        while (index < lines.length) {
          const candidate = lines[index]
          if (/^\s*$/.test(candidate)) break
          if (/^```/.test(candidate) || /^(#{1,6})\s+/.test(candidate) || /^>\s?/.test(candidate) || /^\s*[-*+]\s+/.test(candidate) || /^\s*\d+[.)]\s+/.test(candidate) || /^\s*([-*_])\s*\1\s*\1[\s\S]*$/.test(candidate)) break
          paragraph.push(candidate)
          index += 1
        }
        out.push(`<p>${paragraph.map((item) => inlineMarkdownToHtml(item)).join('<br>')}</p>`)
      }
      return out.join('')
    }

    /** DOM -> Markdown serializer used by the WYSIWYG editor. */
    function domToMarkdown(root) {
      const childrenOf = (node) => (node && node.childNodes ? Array.from(node.childNodes) : [])
      const tagOf = (node) => String(node?.tagName || node?.nodeName || '').toUpperCase()
      const colorOf = (node) => {
        if (!node) return ''
        const style = node.style
        if (style) {
          if (typeof style === 'string') {
            const match = /color:\s*([^;]+)/i.exec(style)
            if (match && normalizeCssColor(match[1])) return normalizeCssColor(match[1])
          } else if (typeof style.color === 'string') {
            const normalized = normalizeCssColor(style.color)
            if (normalized) return normalized
          }
        }
        const attr = node.getAttribute ? node.getAttribute('color') : ''
        return normalizeCssColor(attr)
      }
      const inline = (node) => {
        if (!node) return ''
        if (node.nodeType === 3) return String(node.nodeValue ?? '')
        const tag = tagOf(node)
        const inner = () => childrenOf(node).map(inline).join('')
        if (tag === 'BR') return '\n'
        if (tag === 'STRONG' || tag === 'B') return `**${inner()}**`
        if (tag === 'EM' || tag === 'I') return `*${inner()}*`
        if (tag === 'DEL' || tag === 'S' || tag === 'STRIKE') return `~~${inner()}~~`
        if (tag === 'CODE') return `\`${inner()}\``
        if (tag === 'A') return `[${inner()}](${node.getAttribute ? node.getAttribute('href') || '' : ''})`
        if (tag === 'IMG') return `![${node.getAttribute ? node.getAttribute('alt') || '' : ''}](${node.getAttribute ? node.getAttribute('src') || '' : ''})`
        const color = colorOf(node)
        if (color && (tag === 'SPAN' || tag === 'FONT')) return `<span style="color:${color}">${inner()}</span>`
        return inner()
      }
      const inlineOf = (node) => childrenOf(node).map(inline).join('')
      const block = (node) => {
        if (!node) return ''
        if (node.nodeType === 3) return String(node.nodeValue ?? '')
        const tag = tagOf(node)
        if (/^H[1-6]$/.test(tag)) return `${'#'.repeat(Number(tag[1]))} ${inlineOf(node)}\n\n`
        if (tag === 'HR') return '---\n\n'
        if (tag === 'PRE') {
          const text = childrenOf(node).map((child) => (child.nodeType === 3 ? String(child.nodeValue ?? '') : block(child))).join('')
          return `\`\`\`\n${text.replace(/\n+$/, '')}\n\`\`\`\n\n`
        }
        if (tag === 'BLOCKQUOTE') {
          const body = childrenOf(node).map(block).join('').trim()
          return `${body.split('\n').map((line) => `> ${line}`).join('\n')}\n\n`
        }
        if (tag === 'UL' || tag === 'OL') {
          const ordered = tag === 'OL'
          const items = childrenOf(node)
            .filter((child) => tagOf(child) === 'LI')
            .map((child, itemIndex) => `${ordered ? `${itemIndex + 1}. ` : '- '}${inlineOf(child).trim()}`)
            .join('\n')
          return `${items}\n\n`
        }
        if (tag === 'P' || tag === 'DIV' || tag === 'LI' || tag === 'SECTION' || tag === 'ARTICLE') {
          const body = inlineOf(node)
          return body === '' ? '\n' : `${body}\n\n`
        }
        const nested = childrenOf(node)
          .map((child) => (['UL', 'OL', 'PRE', 'BLOCKQUOTE', 'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR'].includes(tagOf(child)) ? block(child) : inline(child)))
          .join('')
        return `${inline(node) && !nested ? inline(node) : nested}\n\n`
      }
      return childrenOf(root)
        .map((child) => (['UL', 'OL', 'PRE', 'BLOCKQUOTE', 'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR'].includes(tagOf(child)) ? block(child) : inline(child)))
        .join('')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    }

    /**
     * WYSIWYG Markdown editor: type directly in the formatted document, select
     * text and use the toolbar (e.g. B makes 你好 bold immediately). The document
     * is serialized back to Markdown on every edit. A raw source mode and a
     * continuous preview are still available as tabs.
     */
    function MarkdownEditor(props) {
      const t = typeof props?.t === 'function' ? props.t : (key) => key
      const value = typeof props?.value === 'string' ? props.value : ''
      const onChange = typeof props?.onChange === 'function' ? props.onChange : () => {}
      const disabled = props?.disabled === true
      const [mode, setMode] = React.useState('rich')
      const [linkEditor, setLinkEditor] = React.useState(null)
      const sourceRef = React.useRef(null)
      const richRef = React.useRef(null)
      const richRangeRef = React.useRef(null)
      const lastMarkdownRef = React.useRef(null)
      const valueRef = React.useRef(value)
      valueRef.current = value
      const composingRef = React.useRef(false)
      // Stable callback ref: seed the editable document whenever the element is
      // (re)mounted (e.g. switching preview -> source -> rich). This is what keeps
      // the content from vanishing on mode switches.
      const setRichRef = React.useCallback((element) => {
        richRef.current = element
        if (!element) return
        element.innerHTML = markdownToEditorHtml(valueRef.current)
        lastMarkdownRef.current = valueRef.current
      }, [])

      const rememberRichSelection = () => {
        const element = richRef.current
        if (!element) return
        try {
          const selection = window.getSelection()
          if (!selection || selection.rangeCount === 0) return
          const range = selection.getRangeAt(0)
          if (element.contains(range.commonAncestorContainer)) richRangeRef.current = range.cloneRange()
        } catch {
          // Selection APIs can be unavailable in tests.
        }
      }

      const syncRich = () => {
        rememberRichSelection()
        if (composingRef.current) return
        const element = richRef.current
        if (!element) return
        const markdown = domToMarkdown(element)
        lastMarkdownRef.current = markdown
        if (markdown !== valueRef.current) onChange(markdown)
      }

      const switchMode = (next) => {
        if (next === mode) return
        if (mode === 'rich') syncRich()
        setMode(next)
      }

      const exec = (command, argument = null) => {
        const element = richRef.current
        if (!element) return
        let applied = false
        try {
          element.focus({ preventScroll: true })
          const range = richRangeRef.current
          if (range) {
            const selection = window.getSelection()
            selection.removeAllRanges()
            selection.addRange(range)
          }
          applied = document.execCommand(command, false, argument)
        } catch {
          // execCommand can be unavailable; the source tab still works.
        }
        // Some desktop WebViews disable execCommand but still expose the DOM
        // Range API; keep the text-colour button working there.
        if (!applied && command === 'foreColor' && typeof document !== 'undefined') {
          try {
            const selection = window.getSelection()
            const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
            if (range && !range.collapsed) {
              const span = document.createElement('span')
              span.style.color = argument
              span.appendChild(range.extractContents())
              range.insertNode(span)
            }
          } catch {
            // Leave the document unchanged if the selection cannot be wrapped.
          }
        }
        rememberRichSelection()
        syncRich()
      }

      const insertHtml = (html) => {
        const element = richRef.current
        if (!element) return
        let selected = ''
        try {
          selected = String(window.getSelection()?.toString() || '')
        } catch {
          selected = ''
        }
        exec('insertHTML', html.replace('{selection}', escapeHtmlText(selected)))
      }

      const sourceSelection = () => {
        const area = sourceRef.current
        const start = area && Number.isFinite(area.selectionStart) ? area.selectionStart : value.length
        const end = area && Number.isFinite(area.selectionEnd) ? area.selectionEnd : start
        return { text: value, start, end, selected: value.slice(start, end) }
      }
      const sourceCommit = (next, selection) => {
        onChange(next)
        window.requestAnimationFrame(() => {
          const area = sourceRef.current
          if (!area) return
          area.focus()
          if (Array.isArray(selection)) area.setSelectionRange(selection[0], selection[1])
        })
      }
      const sourceSurround = (before, after = '') => {
        const { text, start, end, selected } = sourceSelection()
        sourceCommit(`${text.slice(0, start)}${before}${selected}${after}${text.slice(end)}`, [start + before.length, start + before.length + selected.length])
      }
      const sourceTransformLines = (mapper) => {
        const { text, start, end } = sourceSelection()
        const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1
        let lineEnd = text.indexOf('\n', end)
        if (lineEnd === -1) lineEnd = text.length
        const transformed = text
          .slice(lineStart, lineEnd)
          .split('\n')
          .map((line, lineIndex) => mapper(line, lineIndex))
          .join('\n')
        sourceCommit(`${text.slice(0, lineStart)}${transformed}${text.slice(lineEnd)}`, [lineStart + transformed.length, lineStart + transformed.length])
      }
      const sourceInsert = (snippet) => {
        const { text, start, end } = sourceSelection()
        const before = start > 0 && !text.slice(0, start).endsWith('\n') ? '\n' : ''
        const after = end < text.length && !text.slice(end).startsWith('\n') ? '\n' : ''
        const payload = `${before}${snippet}${after}`
        sourceCommit(`${text.slice(0, start)}${payload}${text.slice(end)}`, [start + payload.length, start + payload.length])
      }
      const applyColor = (color) => {
        if (mode === 'rich') exec('foreColor', color)
        else if (mode === 'source') sourceSurround(`<span style="color:${color}">`, '</span>')
      }

      const submitLink = () => {
        const href = String(linkEditor?.href ?? '').trim()
        setLinkEditor(null)
        if (href === '') return
        if (mode === 'rich') exec('createLink', href)
        else sourceSurround('[', `](${href})`)
      }

      const richTools = [
        { key: 'h1', label: 'H1', title: t('md.heading'), run: () => exec('formatBlock', '<h1>') },
        { key: 'h2', label: 'H2', title: t('md.heading'), run: () => exec('formatBlock', '<h2>') },
        { key: 'h3', label: 'H3', title: t('md.heading'), run: () => exec('formatBlock', '<h3>') },
        { key: 'bold', label: 'B', title: t('md.bold'), run: () => exec('bold') },
        { key: 'italic', label: 'I', title: t('md.italic'), run: () => exec('italic') },
        { key: 'strike', label: 'S', title: t('md.strike'), run: () => exec('strikeThrough') },
        { key: 'code', label: '`', title: t('md.inlineCode'), run: () => insertHtml('<code>{selection}</code>') },
        { key: 'codeblock', label: '```', title: t('md.codeBlock'), run: () => exec('formatBlock', '<pre>') },
        { key: 'bullet', label: '•', title: t('md.bullet'), run: () => exec('insertUnorderedList') },
        { key: 'numbered', label: '1.', title: t('md.numbered'), run: () => exec('insertOrderedList') },
        { key: 'task', label: '☐', title: t('md.task'), run: () => insertHtml('<div>- [ ] {selection}</div>') },
        { key: 'quote', label: '❝', title: t('md.quote'), run: () => exec('formatBlock', '<blockquote>') },
        { key: 'link', label: '🔗', title: t('md.link'), run: () => setLinkEditor({ href: 'https://' }) },
        { key: 'hr', label: '—', title: t('md.hr'), run: () => exec('insertHorizontalRule') },
      ]
      const sourceTools = [
        { key: 'h1', label: 'H1', title: t('md.heading'), run: () => sourceTransformLines((line, lineIndex) => (lineIndex === 0 ? `# ${line.replace(/^#{1,6}\s+/, '')}` : line)) },
        { key: 'h2', label: 'H2', title: t('md.heading'), run: () => sourceTransformLines((line, lineIndex) => (lineIndex === 0 ? `## ${line.replace(/^#{1,6}\s+/, '')}` : line)) },
        { key: 'h3', label: 'H3', title: t('md.heading'), run: () => sourceTransformLines((line, lineIndex) => (lineIndex === 0 ? `### ${line.replace(/^#{1,6}\s+/, '')}` : line)) },
        { key: 'bold', label: 'B', title: t('md.bold'), run: () => sourceSurround('**', '**') },
        { key: 'italic', label: 'I', title: t('md.italic'), run: () => sourceSurround('*', '*') },
        { key: 'strike', label: 'S', title: t('md.strike'), run: () => sourceSurround('~~', '~~') },
        { key: 'code', label: '`', title: t('md.inlineCode'), run: () => sourceSurround('`', '`') },
        { key: 'codeblock', label: '```', title: t('md.codeBlock'), run: () => sourceInsert('```\n\n```') },
        { key: 'bullet', label: '•', title: t('md.bullet'), run: () => sourceTransformLines((line) => `- ${line.replace(/^[-*+]\s+/, '')}`) },
        { key: 'numbered', label: '1.', title: t('md.numbered'), run: () => sourceTransformLines((line, lineIndex) => `${lineIndex + 1}. ${line.replace(/^\d+[.)]\s+/, '')}`) },
        { key: 'task', label: '☐', title: t('md.task'), run: () => sourceTransformLines((line) => `- [ ] ${line.replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, '')}`) },
        { key: 'quote', label: '❝', title: t('md.quote'), run: () => sourceTransformLines((line) => `> ${line.replace(/^>\s?/, '')}`) },
        { key: 'link', label: '🔗', title: t('md.link'), run: () => sourceSurround('[', '](https://)') },
        { key: 'hr', label: '—', title: t('md.hr'), run: () => sourceInsert('---') },
      ]
      const tools = mode === 'rich' ? richTools : sourceTools

      return h(
        'div',
        { className: 'tb-md-editor' },
        h(
          'div',
          { className: 'tb-md-toolbar', role: 'toolbar' },
          h(
            'div',
            { className: 'tb-md-tools' },
            ...tools.map((tool) =>
              h(
                'button',
                {
                  key: tool.key,
                  type: 'button',
                  className: 'tb-md-tool',
                  title: tool.title,
                  disabled,
                  onMouseDown: (event) => event.preventDefault(),
                  onClick: tool.run,
                },
                tool.label,
              ),
            ),
          ),
          h(
            'div',
            { className: 'tb-md-mode' },
            ...['rich', 'source', 'preview'].map((value_) =>
              h(
                'button',
                { key: value_, type: 'button', className: `tb-md-tool${mode === value_ ? ' on' : ''}`, onClick: () => switchMode(value_) },
                t(`md.${value_}`),
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'tb-md-colorbar' },
          h('span', { className: 'tb-md-color-label' }, t('md.color')),
          ...BOARD_INKS.slice(0, 8).map((color) =>
            h('button', {
              key: `color-${color}`,
              type: 'button',
              className: 'tb-md-color',
              title: color,
              style: { background: color },
              disabled,
              onMouseDown: (event) => event.preventDefault(),
              onClick: () => applyColor(color),
            }),
          ),
          h(
            'span',
            { className: 'tb-md-color-custom' },
            h('span', { className: 'tb-md-color-label' }, t('md.customColor')),
            h('input', {
              type: 'color',
              className: 'tb-md-color-input',
              title: t('md.color'),
              disabled,
              style: { width: 30, height: 24, minWidth: 30, flex: '0 0 auto' },
              onChange: (event) => applyColor(event.target.value),
            }),
          ),
        ),
        linkEditor
          ? h(
              'div',
              { className: 'tb-md-linkbar' },
              h('span', { className: 'tb-md-color-label' }, t('md.linkPrompt')),
              h('input', {
                className: 'tb-md-link-input',
                value: linkEditor.href ?? '',
                autoFocus: true,
                placeholder: 'https://',
                onChange: (event) => setLinkEditor({ href: event.target.value }),
                onKeyDown: (event) => {
                  if (isComposingKey(event)) return
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    submitLink()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    setLinkEditor(null)
                  }
                },
              }),
              h('button', { type: 'button', className: 'tb-btn', onClick: () => setLinkEditor(null) }, t('panel.cancel')),
              h('button', { type: 'button', className: 'tb-btn primary', onClick: submitLink }, t('panel.confirm')),
            )
          : null,
        h('div', { className: 'tb-ws-hint', style: { fontSize: '10.5px' } }, t('md.hint')),
        h(
          'div',
          { className: 'tb-md-body' },
          mode === 'rich'
            ? h('div', {
                ref: setRichRef,
                className: 'tb-md-rich',
                contentEditable: true,
                suppressContentEditableWarning: true,
                role: 'textbox',
                'aria-multiline': 'true',
                'data-placeholder': props?.placeholder || '',
                onInput: syncRich,
                onMouseUp: rememberRichSelection,
                onBlur: syncRich,
                onKeyUp: () => {
                  rememberRichSelection()
                  syncRich()
                },
                onCompositionStart: () => {
                  composingRef.current = true
                },
                onCompositionEnd: () => {
                  composingRef.current = false
                  syncRich()
                },
                onPaste: () => window.setTimeout(syncRich, 0),
              })
            : mode === 'source'
              ? h('textarea', {
                  ref: sourceRef,
                  className: 'tb-md-source',
                  value,
                  disabled,
                  placeholder: props?.placeholder || '',
                  onChange: (event) => onChange(event.target.value),
                  onKeyDown: (event) => {
                    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
                      const key = event.key.toLowerCase()
                      if (key === 'b') {
                        event.preventDefault()
                        sourceSurround('**', '**')
                      } else if (key === 'i') {
                        event.preventDefault()
                        sourceSurround('*', '*')
                      } else if (key === 's') {
                        event.preventDefault()
                        sourceSurround('~~', '~~')
                      } else if (key === '`') {
                        event.preventDefault()
                        sourceSurround('`', '`')
                      }
                    }
                  },
                })
              : h('div', { className: 'tb-md tb-md-readonly' }, ...(value.trim() ? renderMarkdown(value, 'mde') : [h('div', { key: 'empty', className: 'tb-md-empty' }, t('md.empty'))])),
        ),
      )
    }

    const BOARD_SHAPES = [
      ['rect', '▭', 'board.shapeRect'],
      ['ellipse', '◯', 'board.shapeEllipse'],
      ['line', '╱', 'board.shapeLine'],
      ['arrow', '→', 'board.shapeArrow'],
      ['triangle', '△', 'board.shapeTriangle'],
    ]

    function BoardPanel(props) {
      const t = typeof props?.t === 'function' ? props.t : (key) => key
      const boardSessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
      const boardScope = (body) => (boardSessionId ? { ...body, sessionId: boardSessionId } : body)
      const [state, setState] = React.useState({ loading: true, board: null, error: null })
      const [draft, setDraft] = React.useState(null)
      const [busy, setBusy] = React.useState('')
      const defaultDialogSize = () => {
        const viewportWidth = typeof window !== 'undefined' && Number.isFinite(window.innerWidth) ? window.innerWidth : 1280
        const viewportHeight = typeof window !== 'undefined' && Number.isFinite(window.innerHeight) ? window.innerHeight : 900
        return {
          width: Math.min(1100, Math.max(680, Math.round(viewportWidth * 0.8))),
          height: Math.min(820, Math.max(480, Math.round(viewportHeight * 0.82))),
        }
      }
      const [dialogSize, setDialogSize] = React.useState(() => {
        try {
          const raw = JSON.parse(window.localStorage.getItem('dsh-timeback:board-dialog-size') || 'null')
          if (raw && Number.isFinite(raw.width) && Number.isFinite(raw.height)) {
            // Migrate the old fixed 680x520 default to the new larger responsive one.
            if (raw.width === 680 && raw.height === 520) return defaultDialogSize()
            return { width: Math.min(1200, Math.max(340, raw.width)), height: Math.min(900, Math.max(260, raw.height)) }
          }
        } catch {
          // fall through to the default
        }
        return defaultDialogSize()
      })
      const dialogSizeRef = React.useRef(dialogSize)
      dialogSizeRef.current = dialogSize
      const [canvas, setCanvas] = React.useState(emptyBoardCanvas)
      const canvasRef = React.useRef(canvas)
      canvasRef.current = canvas
      const [tool, setTool] = React.useState('select')
      const toolRef = React.useRef(tool)
      toolRef.current = tool
      const [ink, setInk] = React.useState(() => {
        try {
          const stored = window.localStorage.getItem('dsh-timeback:board-ink-color') || ''
          return /^#[0-9a-f]{6}$/i.test(stored) ? stored.toLowerCase() : BOARD_INKS[0]
        } catch {
          return BOARD_INKS[0]
        }
      })
      const inkRef = React.useRef(ink)
      inkRef.current = ink
      const [inkWidth, setInkWidth] = React.useState(() => {
        try {
          const raw = Number(window.localStorage.getItem('dsh-timeback:board-ink-width'))
          return Number.isFinite(raw) && raw >= 1 && raw <= 8 ? Math.round(raw) : 2
        } catch {
          return 2
        }
      })
      const inkWidthRef = React.useRef(inkWidth)
      inkWidthRef.current = inkWidth
      const [shapeMenu, setShapeMenu] = React.useState(false)
      const [colorOpen, setColorOpen] = React.useState(false)
      const [colorHint, setColorHint] = React.useState('')
      const [recentColors, setRecentColors] = React.useState(() => {
        try {
          const raw = JSON.parse(window.localStorage.getItem('dsh-timeback:board-recent-colors') || '[]')
          return Array.isArray(raw) ? raw.filter((value) => /^#[0-9a-f]{6}$/i.test(String(value))).slice(0, 8) : []
        } catch {
          return []
        }
      })
      const [selected, setSelected] = React.useState('')
      const selectedRef = React.useRef(selected)
      selectedRef.current = selected
      const [readerId, setReaderId] = React.useState('')
      const [textEditor, setTextEditor] = React.useState(null)
      const [windowEditor, setWindowEditor] = React.useState(null)
      const [insertMenu, setInsertMenu] = React.useState(false)
      const [clearMenu, setClearMenu] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [linkPreview, setLinkPreview] = React.useState(null)
      const [zoom, setZoom] = React.useState(1)
      const zoomRef = React.useRef(zoom)
      zoomRef.current = zoom
      const zoomAnchorRef = React.useRef(null)
      const wheelRef = React.useRef({ frame: 0, target: null, pointer: null })
      const [drawOnSticky, setDrawOnSticky] = React.useState(() => {
        try {
          return window.localStorage.getItem('dsh-timeback:board-draw-on-sticky') !== '0'
        } catch {
          return true
        }
      })
      const drawOnStickyRef = React.useRef(drawOnSticky)
      drawOnStickyRef.current = drawOnSticky
      const centeredRef = React.useRef(false)
      const stageRef = React.useRef(null)
      const viewportRef = React.useRef(null)
      const saveTimerRef = React.useRef(null)
      const gestureRef = React.useRef(null)
      const [confirmDialog, setConfirmDialog] = React.useState(null)
      const confirmResolveRef = React.useRef(null)
      /** Native confirm fallback; Desktop always uses the in-app dialog. */
      const askConfirm = (message) => {
        try {
          if (!globalThis.dshDesktop && typeof window.confirm === 'function') {
            const answer = window.confirm(message)
            if (typeof answer === 'boolean') return Promise.resolve(answer)
          }
        } catch {
          // Fall through to the in-app dialog.
        }
        return new Promise((resolve) => {
          confirmResolveRef.current = resolve
          setConfirmDialog({ message })
        })
      }
      const settleConfirm = (value) => {
        const resolve = confirmResolveRef.current
        confirmResolveRef.current = null
        setConfirmDialog(null)
        if (typeof resolve === 'function') resolve(value)
      }

      const refresh = React.useCallback(async () => {
        try {
          const body = await request(`notes${boardSessionId ? `?session=${encodeURIComponent(boardSessionId)}` : ''}`)
          const board = body.board ?? null
          setState({ loading: false, board, error: null })
          if (board) {
            const next = cloneBoardCanvas(board.canvas)
            canvasRef.current = next
            setCanvas(next)
          }
        } catch (error) {
          setState((previous) => ({ ...previous, loading: false, error: error?.message || String(error) }))
        }
      }, [boardSessionId])

      React.useEffect(() => {
        refresh()
        const handler = () => {
          refresh()
        }
        window.addEventListener('dsh-timeback:board-changed', handler)
        return () => window.removeEventListener('dsh-timeback:board-changed', handler)
      }, [refresh])

      React.useEffect(() => () => {
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
      }, [])

      /** Zoom around one viewport point while keeping that content anchored. */
      const applyZoom = (nextZoom, clientX, clientY) => {
        const viewport = viewportRef.current
        if (!viewport) return
        const clamped = Math.min(3, Math.max(0.2, nextZoom))
        if (Math.abs(clamped - zoomRef.current) < 0.0001) return
        const rect = viewport.getBoundingClientRect()
        const localX = Number.isFinite(clientX) ? clientX - rect.left : viewport.clientWidth / 2
        const localY = Number.isFinite(clientY) ? clientY - rect.top : viewport.clientHeight / 2
        const contentX = (viewport.scrollLeft + localX) / zoomRef.current
        const contentY = (viewport.scrollTop + localY) / zoomRef.current
        zoomAnchorRef.current = { contentX, contentY, localX, localY }
        setZoom(clamped)
        zoomRef.current = clamped
      }

      // Scroll correction must happen before paint, otherwise the frame in which
      // the transform changes but the scroll does not yet shows a visible jump
      // (the "flicker" during wheel zoom).
      React.useLayoutEffect(() => {
        const pending = zoomAnchorRef.current
        if (!pending) return
        zoomAnchorRef.current = null
        const viewport = viewportRef.current
        if (!viewport) return
        const scale = zoomRef.current || 1
        viewport.scrollLeft = Math.max(0, pending.contentX * scale - pending.localX)
        viewport.scrollTop = Math.max(0, pending.contentY * scale - pending.localY)
      }, [zoom])

      const zoomBy = (factor) => {
        const viewport = viewportRef.current
        if (!viewport) return
        const rect = viewport.getBoundingClientRect()
        applyZoom(zoomRef.current * factor, rect.left + viewport.clientWidth / 2, rect.top + viewport.clientHeight / 2)
      }

      /** Delegate wheel/pinch zoom (Ctrl or ⌘ + wheel) to the viewport. */
      React.useEffect(() => {
        const viewport = viewportRef.current
        if (!viewport) return undefined
        const flushWheel = () => {
          const state = wheelRef.current
          state.frame = 0
          const target = state.target
          const pointer = state.pointer
          state.target = null
          if (target === null) return
          applyZoom(target, pointer?.x, pointer?.y)
        }
        const onWheel = (event) => {
          if (!(event.ctrlKey || event.metaKey)) return
          event.preventDefault()
          const state = wheelRef.current
          const factor = event.deltaY < 0 ? 1.12 : 1 / 1.12
          const base = state.target ?? zoomRef.current
          state.target = Math.min(3, Math.max(0.2, base * factor))
          state.pointer = { x: event.clientX, y: event.clientY }
          if (state.frame === 0) state.frame = window.requestAnimationFrame(flushWheel)
        }
        viewport.addEventListener('wheel', onWheel, { passive: false })
        return () => {
          viewport.removeEventListener('wheel', onWheel)
          if (wheelRef.current.frame !== 0) {
            window.cancelAnimationFrame(wheelRef.current.frame)
            wheelRef.current.frame = 0
          }
        }
      }, [state.board])

      /** Fit every note/stroke into view: pick a zoom and scroll offset. */
      const autoFit = () => {
        const viewport = viewportRef.current
        if (!viewport) return
        const notes = (state.board?.entries ?? []).map((entry, index) => layoutFor(entry, index))
        let minX = Infinity
        let minY = Infinity
        let maxX = -Infinity
        let maxY = -Infinity
        const include = (x, y) => {
          if (Number.isFinite(x) && Number.isFinite(y)) {
            minX = Math.min(minX, x)
            minY = Math.min(minY, y)
            maxX = Math.max(maxX, x)
            maxY = Math.max(maxY, y)
          }
        }
        for (const layout of notes) {
          const size = noteSize(layout)
          include(Number(layout.x) || 0, Number(layout.y) || 0)
          include((Number(layout.x) || 0) + size.width, (Number(layout.y) || 0) + size.height)
        }
        const addStrokes = (strokes) => {
          for (const stroke of strokes ?? []) for (const point of stroke.points ?? []) include(point[0], point[1])
        }
        addStrokes(canvasRef.current.background)
        for (const strokes of Object.values(canvasRef.current.drawings ?? {})) addStrokes(strokes)
        for (const item of canvasRef.current.windows ?? []) {
          include(Number(item.x) || 0, Number(item.y) || 0)
          include((Number(item.x) || 0) + (Number(item.width) || 480), (Number(item.y) || 0) + (Number(item.height) || 260))
        }
        for (const item of canvasRef.current.texts ?? []) {
          const width = Math.min(1200, Math.max(80, Number(item.width) || 320))
          const lines = String(item.text || '').split(String.fromCharCode(10)).length
          const height = Math.max(24, lines * (Number(item.fontSize) || 18) * 1.45)
          include(Number(item.x) || 0, Number(item.y) || 0)
          include((Number(item.x) || 0) + width, (Number(item.y) || 0) + height)
        }
        if (!Number.isFinite(minX)) {
          minX = BOARD_STAGE_W / 2 - 300
          maxX = BOARD_STAGE_W / 2 + 300
          minY = BOARD_STAGE_H / 2 - 200
          maxY = BOARD_STAGE_H / 2 + 200
        }
        const spanX = Math.max(120, maxX - minX)
        const spanY = Math.max(120, maxY - minY)
        const nextZoom = Math.min(1.6, Math.max(0.2, Math.min((viewport.clientWidth - 40) / spanX, (viewport.clientHeight - 40) / spanY)))
        zoomAnchorRef.current = null
        setZoom(nextZoom)
        zoomRef.current = nextZoom
        const centerX = (minX + maxX) / 2
        const centerY = (minY + maxY) / 2
        window.requestAnimationFrame(() => {
          const currentViewport = viewportRef.current
          if (!currentViewport) return
          currentViewport.scrollLeft = Math.max(0, centerX * nextZoom - currentViewport.clientWidth / 2)
          currentViewport.scrollTop = Math.max(0, centerY * nextZoom - currentViewport.clientHeight / 2)
        })
      }

      React.useEffect(() => {
        if (!state.board || centeredRef.current) return
        centeredRef.current = true
        const frame = window.requestAnimationFrame(() => autoFit())
        return () => window.cancelAnimationFrame(frame)
      }, [state.board])

      /** Read one Markdown note in a large overlay. */
      const openReader = (id) => {
        setSelected(id)
        setReaderId(id)
      }

      /** Persist the canvas shortly after the last change (drag/draw). */
      const saveCanvasSoon = (next) => {
        canvasRef.current = next
        setCanvas(next)
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
        saveTimerRef.current = setTimeout(async () => {
          saveTimerRef.current = null
          try {
            const body = await request('action', { method: 'POST', body: boardScope({ action: 'board-canvas', canvas: next }) })
            setState((previous) => ({ ...previous, board: body.board ?? previous.board, error: null }))
          } catch (error) {
            setState((previous) => ({ ...previous, error: error?.message || String(error) }))
          }
        }, 420)
      }

      /** Persist a critical canvas layout change immediately (not debounced). */
      const saveCanvasNow = async (next) => {
        canvasRef.current = next
        setCanvas(next)
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current)
          saveTimerRef.current = null
        }
        const body = await request('action', { method: 'POST', body: boardScope({ action: 'board-canvas', canvas: next }) })
        setState((previous) => ({ ...previous, board: body.board ?? previous.board, error: null }))
        return body
      }

      const persistDialogSize = (value) => {
        try {
          window.localStorage.setItem('dsh-timeback:board-dialog-size', JSON.stringify(value))
        } catch {
          // Storage can be disabled.
        }
      }
      const resetDialogSize = () => {
        const next = defaultDialogSize()
        setDialogSize(next)
        persistDialogSize(next)
      }
      /** Drag one edge/corner of the note dialog to resize it. */
      const beginDialogResize = (event, direction) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const startY = event.clientY
        const start = { ...dialogSizeRef.current }
        const apply = (width, height) => {
          const next = {
            width: Math.min(1200, Math.max(340, Math.round(width))),
            height: Math.min(900, Math.max(260, Math.round(height))),
          }
          dialogSizeRef.current = next
          setDialogSize(next)
        }
        const move = (next) => {
          apply(
            start.width + (direction.includes('e') ? next.clientX - startX : 0),
            start.height + (direction.includes('s') ? next.clientY - startY : 0),
          )
        }
        const finish = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', finish)
          window.removeEventListener('pointercancel', finish)
          persistDialogSize(dialogSizeRef.current)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', finish)
        window.addEventListener('pointercancel', finish)
      }

      const entries = state.board?.entries ?? []
      const sortedEntries = [...entries].sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0))
      const boardVersion = state.board?.version ?? 0
      const withDocLayout = (entry, base) => {
        if (entry?.kind !== 'doc' || base?.kind === 'doc') return base
        return {
          ...base,
          kind: 'doc',
          width: Math.max(560, Number(base.width) || 0),
          height: Math.max(420, Number(base.height) || 0),
        }
      }
      const layoutFor = (entry, index) => withDocLayout(entry, canvas.notes[entry.id] ?? autoBoardLayout(index))
      const layoutForNote = (noteId) => {
        const entry = entries.find((candidate) => candidate.id === noteId)
        const index = Math.max(0, entries.findIndex((candidate) => candidate.id === noteId))
        return withDocLayout(entry, canvasRef.current.notes[noteId] ?? autoBoardLayout(index))
      }
      const noteSize = (layout) => {
        const doc = layout?.kind === 'doc'
        return {
          width: doc
            ? Math.min(1200, Math.max(320, Number(layout?.width) || 560))
            : Math.min(640, Math.max(160, Number(layout?.width) || BOARD_NOTE_W)),
          height: doc
            ? Math.min(900, Math.max(200, Number(layout?.height) || 420))
            : Math.min(560, Math.max(120, Number(layout?.height) || BOARD_NOTE_H)),
        }
      }
      /** Viewport client point -> unscaled stage coordinates. */
      const stagePoint = (event) => {
        const stage = stageRef.current
        if (!stage) return [event.clientX, event.clientY]
        const rect = stage.getBoundingClientRect()
        const scale = zoomRef.current || 1
        return [(event.clientX - rect.left) / scale, (event.clientY - rect.top) / scale]
      }
      /** Viewport rect of a sticky, as unscaled stage-relative offsets. */
      const noteOffsets = (element) => {
        const stage = stageRef.current
        if (!stage) return { left: 0, top: 0 }
        const stageRect = stage.getBoundingClientRect()
        const rect = element.getBoundingClientRect()
        const scale = zoomRef.current || 1
        return { left: (rect.left - stageRect.left) / scale, top: (rect.top - stageRect.top) / scale }
      }
      const offsetsFromRect = (rect) => {
        const stage = stageRef.current
        if (!stage) return { left: 0, top: 0 }
        const stageRect = stage.getBoundingClientRect()
        const scale = zoomRef.current || 1
        return { left: (rect.left - stageRect.left) / scale, top: (rect.top - stageRect.top) / scale }
      }
      const zoomScale = () => zoomRef.current || 1

      /** Which layer (background or one sticky) is under the pointer. */
      const layerAt = (event) => {
        let element = event.target
        try {
          if (typeof document !== 'undefined' && typeof document.elementFromPoint === 'function') {
            element = document.elementFromPoint(event.clientX, event.clientY) || element
          }
        } catch {
          // elementFromPoint is a convenience; event.target is the fallback.
        }
        const noteElement = element?.closest?.('.tb-sticky')
        if (noteElement) {
          return {
            layer: 'note',
            noteId: noteElement.getAttribute('data-note-id') || '',
            rect: noteElement.getBoundingClientRect(),
          }
        }
        const stage = stageRef.current
        return stage ? { layer: 'background', noteId: '', rect: stage.getBoundingClientRect() } : null
      }
      const startCreate = (kind = 'sticky') => setDraft({ id: '', title: '', body: '', preview: false, busy: false, error: null, color: '#ffffff', kind })
      const startEdit = (entry) =>
        setDraft({
          id: entry.id,
          title: entry.title,
          body: entry.body,
          preview: false,
          busy: false,
          error: null,
          color: canvasRef.current.notes[entry.id]?.color || '#ffffff',
          kind: entry.kind === 'doc' ? 'doc' : 'sticky',
        })
      const closeDraft = () => {
        if (draft && !draft.busy) setDraft(null)
      }
      /** Clicking the dimmed area saves instead of silently discarding the note. */
      const dismissDraftSaving = async () => {
        if (!draft || draft.busy) return
        if (draft.title.trim() === '' && draft.body.trim() === '') {
          setDraft(null)
          return
        }
        await saveDraft()
      }
      const focusEntry = (id) => {
        setSelected(id)
        try {
          if (typeof document !== 'undefined') document.getElementById(`tb-md-${id}`)?.scrollIntoView({ block: 'nearest' })
        } catch {
          // Scrolling is a convenience.
        }
      }
      const saveDraft = async () => {
        if (!draft || draft.busy) return
        setDraft({ ...draft, busy: true, error: null })
        try {
          const body = await request('action', {
            method: 'POST',
            body: boardScope({ action: 'note-save', ...(draft.id ? { id: draft.id } : {}), title: draft.title, body: draft.body, kind: draft.kind === 'doc' ? 'doc' : 'sticky' }),
          })
          let board = body.board ?? state.board
          setState({ loading: false, board, error: null })
          // Put a brand-new note where the sticky board expects one, with the
          // colour chosen in the dialog; persist it before closing the dialog so
          // the visible sticky and the stored layout can never disagree.
          if (!draft.id && body.entry?.id && board && !canvasRef.current.notes[body.entry.id]) {
            const index = Math.max(0, (board.entries?.length ?? 1) - 1)
            const isDoc = draft.kind === 'doc' || body.entry?.kind === 'doc'
            const base = autoBoardLayout(index)
            const layoutBody = await saveCanvasNow({
              ...canvasRef.current,
              notes: {
                ...canvasRef.current.notes,
                [body.entry.id]: isDoc
                  ? { ...base, kind: 'doc', width: 560, height: 420, color: draft.color || '#ffffff' }
                  : { ...base, kind: 'sticky', color: draft.color || '#ffffff' },
              },
            })
            board = layoutBody?.board ?? board
          } else if (draft.id && canvasRef.current.notes[draft.id]) {
            const layoutBody = await saveCanvasNow({
              ...canvasRef.current,
              notes: {
                ...canvasRef.current.notes,
                [draft.id]: {
                  ...canvasRef.current.notes[draft.id],
                  kind: draft.kind === 'doc' ? 'doc' : 'sticky',
                  color: draft.color || '#ffffff',
                },
              },
            })
            board = layoutBody?.board ?? board
          }
          setDraft(null)
          setState({ loading: false, board, error: null })
        } catch (error) {
          setDraft({ ...draft, busy: false, error: error?.message || String(error) })
        }
      }
      /** Stage point at the centre of the current viewport (used for new text). */
      const viewportStageCenter = () => {
        const viewport = viewportRef.current
        const stage = stageRef.current
        if (!viewport || !stage) return [180, 160]
        const rect = stage.getBoundingClientRect()
        return [
          Math.round((viewport.scrollLeft + viewport.clientWidth / 2 - rect.left) / zoomScale()),
          Math.round((viewport.scrollTop + viewport.clientHeight / 2 - rect.top) / zoomScale()),
        ]
      }

      const startAddText = () => {
        const [cx, cy] = viewportStageCenter()
        setTextEditor({ id: '', text: '', color: '#e6e6e6', fontSize: 18, x: Math.max(0, cx - 160), y: Math.max(0, cy - 24), width: 320, busy: false, error: null })
      }

      const startEditText = (item) => {
        if (!item) return
        setTextEditor({ ...item, busy: false, error: null })
      }

      const saveText = async () => {
        const editor = textEditor
        if (!editor || editor.busy) return
        setTextEditor((current) => (current ? { ...current, busy: true, error: null } : current))
        const text = String(editor.text ?? '').trim()
        if (text === '') {
          if (editor.id) await deleteText(editor.id)
          else setTextEditor(null)
          return
        }
        const next = cloneBoardCanvas(canvasRef.current)
        let id = editor.id
        if (!id) id = `tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
        const item = {
          id,
          text,
          x: Math.max(0, Number(editor.x) || 0),
          y: Math.max(0, Number(editor.y) || 0),
          width: Math.min(1200, Math.max(80, Number(editor.width) || 320)),
          color: /^#[0-9a-f]{6}$/i.test(String(editor.color || '')) ? String(editor.color).toLowerCase() : '#e6e6e6',
          fontSize: Math.min(96, Math.max(8, Number(editor.fontSize) || 18)),
        }
        next.texts = [...(next.texts ?? []).filter((entry) => entry.id !== id), item]
        try {
          await saveCanvasNow(next)
        } catch (error) {
          setTextEditor({ ...editor, busy: false, error: error?.message || String(error) })
          return
        }
        setSelected(id)
        setTextEditor(null)
      }

      /** Outside-click close for the text editor: save non-empty text like stickies. */
      const dismissTextSaving = () => {
        const editor = textEditor
        if (!editor || editor.busy) return
        if (String(editor.text ?? '').trim() === '') {
          setTextEditor(null)
          return
        }
        saveText()
      }

      const deleteText = async (id) => {
        if (!id) return
        const next = cloneBoardCanvas(canvasRef.current)
        next.texts = (next.texts ?? []).filter((entry) => entry.id !== id)
        try {
          await saveCanvasNow(next)
        } catch {
          // The text stays visible if the save fails.
          return
        }
        if (selectedRef.current === id) setSelected('')
        setTextEditor(null)
      }

      const emptyTableRows = (rows = 3, cols = 3) =>
        Array.from({ length: Math.max(1, rows) }, () => Array.from({ length: Math.max(1, cols) }, () => ''))

      const startAddTable = (rows = 3, cols = 3) => {
        const [cx, cy] = viewportStageCenter()
        setInsertMenu(false)
        setWindowEditor({
          id: '',
          kind: 'table',
          title: '表格',
          rows: emptyTableRows(rows, cols),
          width: 500,
          height: 300,
          x: Math.max(0, cx - 250),
          y: Math.max(0, cy - 150),
          busy: false,
          error: null,
        })
      }

      const pickFile = (accept, onFile) => {
        try {
          const input = document.createElement('input')
          input.type = 'file'
          input.accept = accept
          // Keep the input technically visible (1x1 transparent) rather than far
          // off-screen: some desktop WebViews refuse to open a picker for an
          // element they consider outside the viewport.
          input.style.position = 'fixed'
          input.style.left = '0'
          input.style.top = '0'
          input.style.width = '1px'
          input.style.height = '1px'
          input.style.opacity = '0'
          input.style.pointerEvents = 'none'
          input.style.zIndex = '2147483647'
          // Some desktop WebViews only open the picker for an input attached to
          // the document, unlike Chromium's detached-input path.
          document.body.appendChild(input)
          let cleaned = false
          let timer = 0
          const removeFocusListener = () => window.removeEventListener('focus', onFocus)
          const cleanup = () => {
            if (cleaned) return
            cleaned = true
            if (timer) window.clearTimeout(timer)
            removeFocusListener()
            input.remove()
          }
          // A desktop file dialog can stay open for minutes. Do not delete the
          // input on a short timer while the native dialog is still using it;
          // clean up after the window regains focus (dialog closed).
          const onFocus = () =>
            window.setTimeout(() => {
              // Give a pending change event time to run; only discard the input
              // when the dialog closed without a selection.
              if (!input.files || input.files.length === 0) cleanup()
            }, 500)
          input.addEventListener('change', () => {
            try {
              const file = input.files?.[0]
              if (file) onFile(file)
            } finally {
              cleanup()
            }
          })
          input.addEventListener('cancel', cleanup)
          window.addEventListener('focus', onFocus)
          input.click()
          timer = window.setTimeout(cleanup, 10 * 60_000)
        } catch (error) {
          setState((previous) => ({ ...previous, error: error?.message || String(error) }))
        }
      }

      /** Read a user table file as text, honoring UTF-8/UTF-16 BOMs and GBK CSV. */
      const readTextFile = (file, onText, onError) => {
        const reader = new FileReader()
        reader.onload = () => {
          try {
            const bytes = new Uint8Array(reader.result ?? new ArrayBuffer(0))
            let text
            if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
              text = new TextDecoder('utf-16le').decode(bytes.subarray(2))
            } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
              text = new TextDecoder('utf-16be').decode(bytes.subarray(2))
            } else {
              try {
                text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
              } catch {
                try {
                  text = new TextDecoder('gbk').decode(bytes)
                } catch {
                  text = new TextDecoder().decode(bytes)
                }
              }
            }
            onText(text)
          } catch (error) {
            onError?.(error?.message || String(error))
          }
        }
        reader.onerror = () => onError?.('read failed')
        reader.readAsArrayBuffer(file)
      }

      const startImportTable = () => {
        setInsertMenu(false)
        pickFile('.csv,.tsv,.txt,.md,text/csv,text/tab-separated-values,text/plain,text/markdown', (file) => {
          if (file.size > 2_000_000) {
            setState((previous) => ({ ...previous, error: t('board.tableTooLarge') }))
            return
          }
          readTextFile(file, (text) => {
            const rows = parseTableText(text)
            const [cx, cy] = viewportStageCenter()
            setWindowEditor({
              id: '',
              kind: 'table',
              title: file.name.replace(/\.[^.]+$/, '') || '导入表格',
              rows,
              width: Math.min(900, Math.max(420, (rows[0]?.length ?? 3) * 120)),
              height: Math.min(700, Math.max(220, rows.length * 34 + 44)),
              x: Math.max(0, cx - 250),
              y: Math.max(0, cy - 150),
              busy: false,
              error: tableInputLimited(text) ? t('board.tableLimited') : null,
            })
          }, () => setState((previous) => ({ ...previous, error: t('board.tableReadFailed') })))
        })
      }

      const startImportImage = () => {
        setInsertMenu(false)
        pickFile('image/*', (file) => {
          if (!/^image\//i.test(file.type) && !/\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(file.name)) {
            setState((previous) => ({ ...previous, error: t('board.imageType') }))
            return
          }
          if (file.size > 1_500_000) {
            setState((previous) => ({ ...previous, error: t('board.imageTooLarge') }))
            return
          }
          const reader = new FileReader()
          reader.onload = () => {
            const [cx, cy] = viewportStageCenter()
            setWindowEditor({
              id: '',
              kind: 'image',
              title: file.name.replace(/\.[^.]+$/, '') || '图片',
              src: String(reader.result ?? ''),
              alt: file.name,
              width: 380,
              height: 280,
              x: Math.max(0, cx - 190),
              y: Math.max(0, cy - 140),
              busy: false,
              error: null,
            })
          }
          reader.onerror = () => setState((previous) => ({ ...previous, error: t('board.imageReadFailed') }))
          reader.readAsDataURL(file)
        })
      }

      const startEditWindow = (item) => {
        if (!item) return
        setWindowEditor({
          ...item,
          rows: Array.isArray(item.rows) ? item.rows.map((row) => [...row]) : item.rows,
          busy: false,
          error: null,
        })
      }

      const saveWindow = async () => {
        const editor = windowEditor
        if (!editor || editor.busy) return
        setWindowEditor((current) => (current ? { ...current, busy: true, error: null } : current))
        const title = String(editor.title ?? '').trim() || (editor.kind === 'table' ? '表格' : '图片')
        if (editor.kind === 'image' && !editor.src) {
          setWindowEditor({ ...editor, busy: false, error: '请先选择图片' })
          return
        }
        let rows = editor.rows
        if (editor.kind === 'table') {
          rows = (Array.isArray(editor.rows) ? editor.rows : [[]]).slice(0, 50).map((row) =>
            (Array.isArray(row) ? row : []).slice(0, 20).map((cell) => String(cell ?? '').slice(0, 500)),
          )
          if (rows.length === 0) rows = [['']]
        }
        const id = editor.id || `win-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
        const item = {
          id,
          kind: editor.kind,
          title,
          x: Math.max(0, Number(editor.x) || 0),
          y: Math.max(0, Number(editor.y) || 0),
          width: Math.min(1600, Math.max(160, Number(editor.width) || (editor.kind === 'image' ? 380 : 500))),
          height: Math.min(1200, Math.max(120, Number(editor.height) || 280)),
          ...(editor.kind === 'table' ? { rows } : { src: editor.src, alt: editor.alt || title }),
        }
        const next = cloneBoardCanvas(canvasRef.current)
        next.windows = [...(next.windows ?? []).filter((entry) => entry.id !== id), item]
        try {
          await saveCanvasNow(next)
        } catch (error) {
          setWindowEditor({ ...editor, busy: false, error: error?.message || String(error) })
          return
        }
        setSelected(id)
        setWindowEditor(null)
      }

      /** Outside-click close for the window editor: save valid content. */
      const dismissWindowSaving = () => {
        const editor = windowEditor
        if (!editor || editor.busy) return
        if (editor.kind === 'image' && !editor.src) {
          setWindowEditor(null)
          return
        }
        saveWindow()
      }

      const deleteWindow = async (id) => {
        if (!id) return
        const next = cloneBoardCanvas(canvasRef.current)
        next.windows = (next.windows ?? []).filter((entry) => entry.id !== id)
        try {
          await saveCanvasNow(next)
        } catch {
          return
        }
        if (selectedRef.current === id) setSelected('')
        setWindowEditor(null)
      }

      const removeEntry = async (id) => {
        if (!id || busy !== '') return
        if (!(await askConfirm(t('board.deleteConfirm')))) return
        setBusy(id)
        try {
          const body = await request('action', { method: 'POST', body: boardScope({ action: 'note-delete', id }) })
          setState({ loading: false, board: body.board ?? state.board, error: null })
          const next = cloneBoardCanvas(canvasRef.current)
          delete next.notes[id]
          delete next.drawings[id]
          saveCanvasSoon(next)
        } catch (error) {
          setState((previous) => ({ ...previous, error: error?.message || String(error) }))
        } finally {
          setBusy('')
        }
      }

      /* -------------------------------------------------------------- */
      /* sticky canvas: drag notes and draw strokes                     */
      /* -------------------------------------------------------------- */

      /** Ctrl/Shift snapping: shapes stay square/circular, lines/arrows snap to 45°. */
      const snapShapeEnd = (gesture, world) => {
        const [sx, sy] = gesture.startWorld
        const dx = world[0] - sx
        const dy = world[1] - sy
        const ctrl = gesture.ctrl
        if (!ctrl) return world
        if (gesture.kind === 'line' || gesture.kind === 'arrow') {
          const length = Math.hypot(dx, dy)
          if (length < 1) return world
          const step = Math.PI / 4
          const angle = Math.round(Math.atan2(dy, dx) / step) * step
          return [Math.round(sx + Math.cos(angle) * length), Math.round(sy + Math.sin(angle) * length)]
        }
        const size = Math.max(Math.abs(dx), Math.abs(dy))
        return [sx + (dx < 0 ? -size : size), sy + (dy < 0 ? -size : size)]
      }

      /**
       * Build the shape preview on BOTH layers: the background copy always, plus
       * one copy on every sticky the shape touched (so the sticky shows the
       * clipped part even when the pointer ends outside it).
       */
      const buildShapeCanvas = (gesture) => {
        const next = cloneBoardCanvas(gesture.baseCanvas)
        const start = gesture.startWorld
        const end = snapShapeEnd(gesture, gesture.endWorld)
        next.background.push({
          kind: gesture.kind,
          color: gesture.color,
          width: gesture.width,
          points: [start, end],
        })
        for (const [noteId, offset] of gesture.targets) {
          const local = [
            [start[0] - offset.left, start[1] - offset.top],
            [end[0] - offset.left, end[1] - offset.top],
          ]
          const list = [...(next.drawings[noteId] ?? [])]
          list.push({ kind: gesture.kind, color: gesture.color, width: gesture.width, points: local })
          next.drawings[noteId] = list
        }
        return next
      }

      const setGesture = (gesture) => {
        gestureRef.current = gesture
        const move = (event) => {
          const current = gestureRef.current
          if (!current) return
          if (current.type === 'link') {
            const localPoint = stagePoint(event)
            const under = layerAt(event)
            let targetNoteId = ''
            let targetAnchor = ''
            if (under?.layer === 'note' && under.noteId && under.noteId !== current.fromNoteId) {
              const layout = canvasRef.current.notes[under.noteId] ?? autoBoardLayout(0)
              targetNoteId = under.noteId
              targetAnchor = nearestBoardAnchor(layout, localPoint)
            }
            setLinkPreview((previous) =>
              previous
                ? { ...previous, pointer: localPoint, targetNoteId, targetAnchor }
                : previous,
            )
            return
          }
          if (current.type === 'shape') {
            const under = layerAt(event)
            if (under?.layer === 'note' && drawOnStickyRef.current && under.noteId && !current.targets.has(under.noteId)) {
              current.targets.set(under.noteId, offsetsFromRect(under.rect))
            }
            current.endWorld = stagePoint(event)
            current.ctrl = event.ctrlKey || event.metaKey || event.shiftKey
            const next = buildShapeCanvas(current)
            canvasRef.current = next
            setCanvas(next)
            return
          }
          if (current.type === 'pan') {
            const viewport = viewportRef.current
            if (viewport) {
              viewport.scrollLeft = current.scrollLeft - (event.clientX - current.startX)
              viewport.scrollTop = current.scrollTop - (event.clientY - current.startY)
            }
            return
          }
          if (current.type === 'window-drag') {
            const scale = zoomScale()
            const next = cloneBoardCanvas(canvasRef.current)
            const item = (next.windows ?? []).find((entry) => entry.id === current.windowId)
            if (item) {
              item.x = Math.max(0, Math.min(BOARD_STAGE_W - (Number(item.width) || 480), current.originX + (event.clientX - current.startX) / scale))
              item.y = Math.max(0, Math.min(BOARD_STAGE_H - 80, current.originY + (event.clientY - current.startY) / scale))
              next.windows = (next.windows ?? []).map((entry) => (entry.id === item.id ? item : entry))
              canvasRef.current = next
              setCanvas(next)
            }
            return
          }
          if (current.type === 'window-resize') {
            const scale = zoomScale()
            const next = cloneBoardCanvas(canvasRef.current)
            const item = (next.windows ?? []).find((entry) => entry.id === current.windowId)
            if (item) {
              item.width = Math.min(1600, Math.max(160, Math.round(current.startW + (event.clientX - current.startX) / scale)))
              item.height = Math.min(1200, Math.max(120, Math.round(current.startH + (event.clientY - current.startY) / scale)))
              next.windows = (next.windows ?? []).map((entry) => (entry.id === item.id ? item : entry))
              canvasRef.current = next
              setCanvas(next)
            }
            return
          }
          if (current.type === 'text-drag') {
            const scale = zoomScale()
            const next = cloneBoardCanvas(canvasRef.current)
            const item = (next.texts ?? []).find((entry) => entry.id === current.textId)
            if (item) {
              item.x = Math.max(0, Math.min(BOARD_STAGE_W - (Number(item.width) || 320), current.originX + (event.clientX - current.startX) / scale))
              item.y = Math.max(0, Math.min(BOARD_STAGE_H - 40, current.originY + (event.clientY - current.startY) / scale))
              next.texts = (next.texts ?? []).map((entry) => (entry.id === item.id ? item : entry))
              canvasRef.current = next
              setCanvas(next)
            }
            return
          }
          if (current.type === 'resize') {
            const scale = zoomScale()
            const currentLayout = layoutForNote(current.noteId)
            const doc = currentLayout.kind === 'doc'
            const width = Math.min(doc ? 1200 : 640, Math.max(doc ? 320 : 160, Math.round(current.startW + (event.clientX - current.startX) / scale)))
            const height = Math.min(doc ? 900 : 560, Math.max(doc ? 200 : 120, Math.round(current.startH + (event.clientY - current.startY) / scale)))
            const next = cloneBoardCanvas(canvasRef.current)
            const layout = { ...currentLayout, width, height }
            next.notes[current.noteId] = layout
            canvasRef.current = next
            setCanvas(next)
            return
          }
          if (current.type === 'drag') {
            const next = cloneBoardCanvas(canvasRef.current)
            const layout = { ...(next.notes[current.noteId] ?? autoBoardLayout(0)) }
            const size = noteSize(layout)
            const scale = zoomScale()
            layout.x = Math.max(0, Math.min(BOARD_STAGE_W - size.width, current.originX + (event.clientX - current.startX) / scale))
            layout.y = Math.max(0, Math.min(BOARD_STAGE_H - size.height, current.originY + (event.clientY - current.startY) / scale))
            next.notes[current.noteId] = layout
            canvasRef.current = next
            setCanvas(next)
            return
          }
          const scale = zoomScale()
          const point = [Math.round((event.clientX - current.rect.left) / scale), Math.round((event.clientY - current.rect.top) / scale)]
          if (current.type === 'draw') {
            const stroke = current.stroke
            if (!current.shape) {
              const under = layerAt(event)
              const changed =
                under &&
                (under.layer !== current.layer || (under.layer === 'note' && under.noteId !== current.noteId))
              if (changed) {
                const previous = current.lastWorld ?? [event.clientX, event.clientY]
                const crossScale = zoomScale()
                const local = [
                  Math.round((previous[0] - under.rect.left) / crossScale),
                  Math.round((previous[1] - under.rect.top) / crossScale),
                ]
                const localCurrent = [
                  Math.round((event.clientX - under.rect.left) / crossScale),
                  Math.round((event.clientY - under.rect.top) / crossScale),
                ]
                const next = cloneBoardCanvas(canvasRef.current)
                // Extend the old stroke to the crossing point so the sticky edge
                // is not left with a gap (the sticky's own SVG clips it).
                const oldLocal = [
                  Math.round((event.clientX - current.rect.left) / crossScale),
                  Math.round((event.clientY - current.rect.top) / crossScale),
                ]
                const oldLast = stroke.points[stroke.points.length - 1]
                if (!oldLast || oldLast[0] !== oldLocal[0] || oldLast[1] !== oldLocal[1]) stroke.points.push(oldLocal)
                if (current.layer === 'background') {
                  next.background = [...next.background]
                  next.background[current.strokeIndex] = { ...stroke, points: stroke.points.map((item) => [...item]) }
                } else {
                  const list = [...(next.drawings[current.noteId] ?? [])]
                  list[current.strokeIndex] = { ...stroke, points: stroke.points.map((item) => [...item]) }
                  next.drawings[current.noteId] = list
                }
                const nextStroke = {
                  kind: 'pen',
                  color: stroke.color,
                  width: stroke.width,
                  points: local[0] === localCurrent[0] && local[1] === localCurrent[1] ? [local] : [local, localCurrent],
                }
                let nextIndex
                if (under.layer === 'background') {
                  nextIndex = next.background.length
                  next.background.push(nextStroke)
                } else {
                  const list = [...(next.drawings[under.noteId] ?? [])]
                  nextIndex = list.length
                  list.push(nextStroke)
                  next.drawings[under.noteId] = list
                }
                current.layer = under.layer
                current.noteId = under.noteId
                current.rect = under.rect
                current.stroke = nextStroke
                current.strokeIndex = nextIndex
                current.lastWorld = [event.clientX, event.clientY]
                canvasRef.current = next
                setCanvas(next)
                return
              }
            }
            if (current.shape) {
              const underShape = layerAt(event)
              const shapeChanged =
                underShape &&
                (underShape.layer !== current.layer || (underShape.layer === 'note' && underShape.noteId !== current.noteId))
              if (shapeChanged) {
                const startWorld = current.startWorld ?? [event.clientX, event.clientY]
                const next = cloneBoardCanvas(canvasRef.current)
                if (current.layer === 'background') {
                  next.background = next.background.filter((_, index) => index !== current.strokeIndex)
                } else {
                  const list = (next.drawings[current.noteId] ?? []).filter((_, index) => index !== current.strokeIndex)
                  if (list.length > 0) next.drawings[current.noteId] = list
                  else delete next.drawings[current.noteId]
                }
                current.layer = underShape.layer
                current.noteId = underShape.noteId
                current.rect = underShape.rect
                stroke.points = [
                  [startWorld[0] - underShape.rect.left, startWorld[1] - underShape.rect.top],
                  [event.clientX - underShape.rect.left, event.clientY - underShape.rect.top],
                ]
                let nextIndex
                if (underShape.layer === 'background') {
                  nextIndex = next.background.length
                  next.background.push(stroke)
                } else {
                  const list = [...(next.drawings[underShape.noteId] ?? [])]
                  nextIndex = list.length
                  list.push(stroke)
                  next.drawings[underShape.noteId] = list
                }
                current.strokeIndex = nextIndex
                canvasRef.current = next
                setCanvas(next)
                return
              }
              const startPoint = stroke.points[0]
              const ctrl = event.ctrlKey || event.metaKey || event.shiftKey
              const dx = point[0] - startPoint[0]
              const dy = point[1] - startPoint[1]
              if (ctrl && (current.stroke.kind === 'line' || current.stroke.kind === 'arrow')) {
                // Ctrl/Shift snaps lines and arrows to the nearest cardinal direction.
                stroke.points[1] = Math.abs(dx) >= Math.abs(dy)
                  ? [point[0], startPoint[1]]
                  : [startPoint[0], point[1]]
              } else if (ctrl) {
                const size = Math.max(Math.abs(dx), Math.abs(dy))
                stroke.points[1] = [startPoint[0] + (dx < 0 ? -size : size), startPoint[1] + (dy < 0 ? -size : size)]
              } else {
                stroke.points[1] = point
              }
            } else {
              // Use every coalesced pointer sample and render at most once per
              // animation frame. Cloning the whole board on every pointermove
              // made fast strokes visibly chunky.
              const scale = zoomScale()
              const samples =
                typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [event]
              for (const sample of samples.length > 0 ? samples : [event]) {
                if (stroke.points.length >= 800) break
                const samplePoint = [
                  Math.round((sample.clientX - current.rect.left) / scale),
                  Math.round((sample.clientY - current.rect.top) / scale),
                ]
                const last = stroke.points[stroke.points.length - 1]
                if (last && last[0] === samplePoint[0] && last[1] === samplePoint[1]) continue
                stroke.points.push(samplePoint)
              }
              current.lastWorld = [event.clientX, event.clientY]
              if (!current.renderFrame) {
                current.renderFrame = window.requestAnimationFrame(() => {
                  current.renderFrame = 0
                  setCanvas({ ...canvasRef.current })
                })
              }
              return
            }
            const next = cloneBoardCanvas(canvasRef.current)
            if (current.layer === 'background') {
              next.background = [...next.background]
              next.background[current.strokeIndex] = { ...stroke, points: stroke.points.map((item) => [...item]) }
            } else {
              const list = [...(next.drawings[current.noteId] ?? [])]
              list[current.strokeIndex] = { ...stroke, points: stroke.points.map((item) => [...item]) }
              next.drawings[current.noteId] = list
            }
            canvasRef.current = next
            setCanvas(next)
          } else if (current.type === 'erase') {
            eraseAt(current, point)
          }
        }
        const finish = (event) => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', finish)
          window.removeEventListener('pointercancel', finish)
          const current = gestureRef.current
          gestureRef.current = null
          if (current && current.renderFrame) {
            window.cancelAnimationFrame(current.renderFrame)
            current.renderFrame = 0
          }
          if (current && current.type === 'link') {
            setLinkPreview(null)
            const under = event ? layerAt(event) : null
            if (!under || under.layer !== 'note' || !under.noteId || under.noteId === current.fromNoteId) return
            const localPoint = stagePoint(event)
            const layout = canvasRef.current.notes[under.noteId] ?? autoBoardLayout(0)
            const anchor = nearestBoardAnchor(layout, localPoint)
            const next = cloneBoardCanvas(canvasRef.current)
            next.edges.push({
              id: `eg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
              from: { noteId: current.fromNoteId, anchor: current.fromAnchor },
              to: { noteId: under.noteId, anchor },
              color: inkRef.current,
            })
            saveCanvasSoon(next)
            return
          }
          if (current && current.type !== 'pan') saveCanvasSoon(cloneBoardCanvas(canvasRef.current))
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', finish)
        window.addEventListener('pointercancel', finish)
      }

      const eraseAt = (gesture, point) => {
        const next = cloneBoardCanvas(canvasRef.current)
        const list = gesture.layer === 'background' ? [...next.background] : [...(next.drawings[gesture.noteId] ?? [])]
        const kept = list.filter((stroke) => !boardStrokeHit(stroke, point))
        if (kept.length === list.length) return
        if (gesture.layer === 'background') next.background = kept
        else if (kept.length > 0) next.drawings[gesture.noteId] = kept
        else delete next.drawings[gesture.noteId]
        canvasRef.current = next
        setCanvas(next)
      }

      const beginPointer = (event) => {
        if (event.button !== 0) return
        if (insertMenu) setInsertMenu(false)
        if (clearMenu) setClearMenu(false)
        if (shapeMenu) setShapeMenu(false)
        if (event.target?.closest?.('button') || event.target?.closest?.('.tb-sticky-linkline') || event.target?.closest?.('.tb-sticky-actions')) return
        const stage = stageRef.current
        if (!stage) return
        const windowElement = event.target?.closest?.('.tb-board-window')
        const windowId = windowElement?.getAttribute?.('data-window-id') || ''
        if (windowId) {
          if (toolRef.current !== 'select') return
          if (event.target?.closest?.('.tb-board-window-body')) {
            setSelected(windowId)
            return
          }
          event.preventDefault()
          setSelected(windowId)
          const item = (canvasRef.current.windows ?? []).find((entry) => entry.id === windowId)
          if (item) {
            if (event.target?.closest?.('.tb-board-window-resize')) {
              setGesture({
                type: 'window-resize',
                windowId,
                startX: event.clientX,
                startY: event.clientY,
                startW: Number(item.width) || 480,
                startH: Number(item.height) || 260,
              })
            } else {
              setGesture({
                type: 'window-drag',
                windowId,
                startX: event.clientX,
                startY: event.clientY,
                originX: Number(item.x) || 0,
                originY: Number(item.y) || 0,
              })
            }
          }
          return
        }
        const textElement = event.target?.closest?.('.tb-board-text')
        const textId = textElement?.getAttribute?.('data-text-id') || ''
        if (textId && toolRef.current === 'select') {
          event.preventDefault()
          setSelected(textId)
          const item = (canvasRef.current.texts ?? []).find((entry) => entry.id === textId)
          if (item) {
            setGesture({
              type: 'text-drag',
              textId,
              startX: event.clientX,
              startY: event.clientY,
              originX: Number(item.x) || 0,
              originY: Number(item.y) || 0,
            })
          }
          return
        }
        if (event.target?.closest?.('.tb-doc-body') && toolRef.current === 'select') return
        const noteElement = event.target?.closest?.('.tb-sticky')
        const noteId = noteElement?.getAttribute?.('data-note-id') || ''
        if (toolRef.current === 'link') {
          event.preventDefault()
          if (!noteId) return
          const localPoint = stagePoint(event)
          const layout = layoutForNote(noteId)
          const anchorElement = event.target?.closest?.('.tb-anchor')
          const anchor = anchorElement?.getAttribute?.('data-anchor') || nearestBoardAnchor(layout, localPoint)
          setLinkPreview({ fromNoteId: noteId, fromAnchor: anchor, pointer: localPoint, targetNoteId: '', targetAnchor: '' })
          setGesture({ type: 'link', fromNoteId: noteId, fromAnchor: anchor })
          return
        }
        if (noteId && event.target?.closest?.('.tb-sticky-resize')) {
          event.preventDefault()
          event.stopPropagation()
          setSelected(noteId)
          const layout = layoutForNote(noteId)
          const size = noteSize(layout)
          setGesture({
            type: 'resize',
            noteId,
            startX: event.clientX,
            startY: event.clientY,
            startW: size.width,
            startH: size.height,
          })
          return
        }
        if (toolRef.current === 'select') {
          if (!noteId) {
            event.preventDefault()
            setSelected('')
            const viewport = viewportRef.current
            setGesture({
              type: 'pan',
              startX: event.clientX,
              startY: event.clientY,
              scrollLeft: viewport?.scrollLeft ?? 0,
              scrollTop: viewport?.scrollTop ?? 0,
            })
            return
          }
          event.preventDefault()
          setSelected(noteId)
          const layout = layoutForNote(noteId)
          setGesture({
            type: 'drag',
            noteId,
            startX: event.clientX,
            startY: event.clientY,
            originX: Number(layout.x) || 0,
            originY: Number(layout.y) || 0,
          })
          return
        }
        if (noteId && !drawOnStickyRef.current) {
          // Keep the user's "draw on stickies" choice off; explain why the
          // stroke did not start with a small light toast instead.
          event.preventDefault()
          setSelected(noteId)
          const message = t('board.drawOnStickyNotice')
          setNotice(message)
          window.setTimeout(() => setNotice((current) => (current === message ? null : current)), 3600)
          return
        }
        event.preventDefault()
        const rect = (noteElement ?? stage).getBoundingClientRect()
        const scale = zoomScale()
        const point = [Math.round((event.clientX - rect.left) / scale), Math.round((event.clientY - rect.top) / scale)]
        const layer = noteId ? 'note' : 'background'
        if (toolRef.current === 'eraser') {
          const gesture = { type: 'erase', layer, noteId, rect }
          eraseAt(gesture, point)
          setGesture(gesture)
          return
        }
        const shape = ['rect', 'ellipse', 'line', 'arrow', 'triangle'].includes(toolRef.current)
        if (shape) {
          const baseCanvas = cloneBoardCanvas(canvasRef.current)
          const targets = new Map()
          if (noteId && noteElement) targets.set(noteId, noteOffsets(noteElement))
          const startWorld = stagePoint(event)
          const gesture = {
            type: 'shape',
            kind: toolRef.current,
            color: inkRef.current,
            width: inkWidthRef.current,
            baseCanvas,
            startWorld,
            endWorld: [...startWorld],
            targets,
            ctrl: event.ctrlKey || event.metaKey || event.shiftKey,
          }
          const preview = buildShapeCanvas(gesture)
          canvasRef.current = preview
          setCanvas(preview)
          setGesture(gesture)
          return
        }
        const stroke = { kind: 'pen', color: inkRef.current, width: inkWidthRef.current, points: [point] }
        const next = cloneBoardCanvas(canvasRef.current)
        let strokeIndex
        if (layer === 'background') {
          strokeIndex = next.background.length
          next.background.push(stroke)
        } else {
          const list = [...(next.drawings[noteId] ?? [])]
          strokeIndex = list.length
          list.push(stroke)
          next.drawings[noteId] = list
        }
        canvasRef.current = next
        setCanvas(next)
        setGesture({
          type: 'draw',
          shape,
          layer,
          noteId,
          rect,
          stroke,
          strokeIndex,
          startWorld: [event.clientX, event.clientY],
          lastWorld: [event.clientX, event.clientY],
        })
      }

      const toggleDrawOnSticky = () => {
        setDrawOnSticky((value) => {
          const next = !value
          try {
            window.localStorage.setItem('dsh-timeback:board-draw-on-sticky', next ? '1' : '0')
          } catch {
            // Storage can be disabled.
          }
          return next
        })
      }

      /** Change the drawing colour (recent colours are recorded only once used). */
      const applyInk = (value, options = {}) => {
        const normalized = /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : '#e6b84c'
        setInk(normalized)
        inkRef.current = normalized
        try {
          window.localStorage.setItem('dsh-timeback:board-ink-color', normalized)
        } catch {
          // Storage can be disabled.
        }
        if (options.close === true) setColorOpen(false)
      }

      /** Remember a colour in the recent list after a real stroke used it. */
      const rememberInk = (value) => {
        const normalized = /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value).toLowerCase() : ''
        if (normalized === '') return
        setRecentColors((previous) => {
          const next = [normalized, ...previous.filter((item) => item !== normalized)].slice(0, 8)
          try {
            window.localStorage.setItem('dsh-timeback:board-recent-colors', JSON.stringify(next))
          } catch {
            // Storage can be disabled.
          }
          return next
        })
      }

      const pickScreenColor = async () => {
        setColorHint('')
        if (typeof window === 'undefined' || typeof window.EyeDropper !== 'function') {
          setColorHint(t('board.eyedropperUnsupported'))
          return
        }
        if (window.isSecureContext === false) {
          setColorHint(t('board.eyedropperInsecure'))
          return
        }
        try {
          const result = await new window.EyeDropper().open()
          if (result?.sRGBHex) applyInk(result.sRGBHex, { close: true })
        } catch (error) {
          setColorHint(format(t('board.eyedropperFailed'), { error: error?.message || 'cancelled' }))
        }
      }

      const clearBackground = () => {
        if (canvasRef.current.background.length === 0) return
        saveCanvasSoon({ ...cloneBoardCanvas(canvasRef.current), background: [] })
      }
      const clearSelectedDrawing = () => {
        const id = selectedRef.current
        if (!id || !canvasRef.current.drawings[id]?.length) return
        const next = cloneBoardCanvas(canvasRef.current)
        delete next.drawings[id]
        saveCanvasSoon(next)
      }

      /* -------------------------------------------------------------- */
      /* render                                                          */
      /* -------------------------------------------------------------- */

      const drawingLayer = (strokes, prefix) =>
        h('svg', { className: prefix === 'bg' ? 'tb-board-bgdraw' : 'tb-sticky-draw', width: prefix === 'bg' ? BOARD_STAGE_W : '100%', height: prefix === 'bg' ? BOARD_STAGE_H : '100%' }, ...boardStrokeElements(strokes, prefix))

      const layoutById = new Map()
      entries.forEach((entry, index) => layoutById.set(entry.id, layoutFor(entry, index)))

      const edgeLayer = () => {
        const nodes = []
        for (const edge of canvas.edges ?? []) {
          const fromLayout = layoutById.get(edge.from?.noteId)
          const toLayout = layoutById.get(edge.to?.noteId)
          if (!fromLayout || !toLayout) continue
          const from = boardAnchorPoint(fromLayout, edge.from.anchor)
          const to = boardAnchorPoint(toLayout, edge.to.anchor)
          nodes.push(
            h(
              'g',
              {
                key: edge.id,
                className: 'tb-board-edge',
                onPointerDown: async (event) => {
                  if (toolRef.current !== 'link') return
                  event.stopPropagation()
                  event.preventDefault()
                  if (!(await askConfirm(t('board.edgeDeleteConfirm')))) return
                  const next = cloneBoardCanvas(canvasRef.current)
                  next.edges = next.edges.filter((candidate) => candidate.id !== edge.id)
                  saveCanvasSoon(next)
                },
              },
              h('path', { className: 'tb-board-edge-path', d: boardEdgePath(from, to), stroke: edge.color || '#7aa2ff' }),
              h('circle', { className: 'tb-board-edge-dot', cx: from[0], cy: from[1], r: 3 }),
              h('circle', { className: 'tb-board-edge-dot', cx: to[0], cy: to[1], r: 3 }),
            ),
          )
        }
        if (linkPreview) {
          const fromLayout = layoutById.get(linkPreview.fromNoteId)
          if (fromLayout) {
            const from = boardAnchorPoint(fromLayout, linkPreview.fromAnchor)
            let to = linkPreview.pointer
            if (linkPreview.targetNoteId) {
              const targetLayout = layoutById.get(linkPreview.targetNoteId)
              if (targetLayout) to = boardAnchorPoint(targetLayout, linkPreview.targetAnchor)
            }
            nodes.push(
              h('g', { key: 'link-preview', className: 'tb-board-edge-preview-group' },
                h('path', { className: 'tb-board-edge-preview', d: boardEdgePath(from, to), stroke: ink })),
            )
          }
        }
        return h('svg', { className: 'tb-board-edges', width: BOARD_STAGE_W, height: BOARD_STAGE_H }, ...nodes)
      }

      const stickyFor = (entry, index) => {
        const layout = layoutFor(entry, index)
        const size = noteSize(layout)
        const agent = entry.source === 'agent'
        const isDoc = entry.kind === 'doc' || layout.kind === 'doc'
        return h(
          'article',
          {
            key: entry.id,
            className: `tb-sticky${isDoc ? ' tb-doc' : ''}${agent && !isDoc ? ' link' : ''}${selected === entry.id ? ' selected' : ''}`,
            'data-note-id': entry.id,
            style: {
              left: Number(layout.x) || 0,
              top: Number(layout.y) || 0,
              width: size.width,
              height: size.height,
              zIndex: 100 + (Number(layout.z) || 0),
              background: layout.color || BOARD_COLORS[index % BOARD_COLORS.length],
            },
            onDoubleClick: (event) => {
              event.stopPropagation()
              startEdit(entry)
            },
          },
          h(
            'div',
            { className: 'tb-sticky-head' },
            h('span', { className: 'tb-sticky-src' }, isDoc ? '📄' : agent ? '🔗' : t('board.sourceUser')),
            h('span', { className: 'tb-sticky-title', title: entry.title }, entry.title || (isDoc ? '未命名文档' : '未命名便签')),
            h(
              'div',
              { className: 'tb-sticky-actions' },
              h('button', { type: 'button', title: t('board.openMd'), onClick: (event) => { event.stopPropagation(); openReader(entry.id) } }, '📖'),
              h('button', { type: 'button', title: t('board.edit'), onClick: (event) => { event.stopPropagation(); startEdit(entry) } }, '✎'),
              h('button', { type: 'button', title: t('board.delete'), disabled: busy !== '', onClick: (event) => { event.stopPropagation(); removeEntry(entry.id) } }, '✕'),
            ),
          ),
          isDoc
            ? h(
                'div',
                { className: 'tb-doc-body' },
                ...(entry.body.trim()
                  ? [h('div', { key: 'md', className: 'tb-md' }, ...renderMarkdown(entry.body, `doc-${entry.id}`))]
                  : [h('span', { key: 'empty' }, t('board.empty'))]),
              )
            : agent
            ? h(
                'div',
                { className: 'tb-sticky-body' },
                h(
                  'span',
                  {
                    className: 'tb-sticky-linkline',
                    role: 'link',
                    tabIndex: 0,
                    onClick: (event) => {
                      event.stopPropagation()
                      openReader(entry.id)
                    },
                  },
                  `🔗 ${t('board.openMd')}`,
                ),
                h('div', { className: 'tb-sticky-md' }, ...(entry.body.trim() ? renderMarkdown(entry.body, `sticky-${entry.id}`) : [h('span', { key: 'empty' }, t('board.empty'))])),
              )
            : h('div', { className: 'tb-sticky-body' }, h('div', { className: 'tb-sticky-md' }, ...(entry.body.trim() ? renderMarkdown(entry.body, `sticky-${entry.id}`) : [h('span', { key: 'empty' }, t('board.empty'))]))),
          drawingLayer(canvas.drawings[entry.id] ?? [], `d-${entry.id}`),
          ...BOARD_ANCHORS.map((anchor) =>
            h('div', {
              key: anchor,
              className: `tb-anchor tb-anchor-${anchor}`,
              'data-note-id': entry.id,
              'data-anchor': anchor,
              style:
                anchor === 'top'
                  ? { left: '50%', top: 0 }
                  : anchor === 'right'
                    ? { left: '100%', top: '50%' }
                    : anchor === 'bottom'
                      ? { left: '50%', top: '100%' }
                      : { left: 0, top: '50%' },
            }),
          ),
          h('div', { className: 'tb-sticky-resize', title: t('board.resizeNote'), role: 'separator' }),
        )
      }

      const toolbar = h(
        'div',
        { className: 'tb-board-toolbar' },
        h('button', { type: 'button', className: `tb-tool${tool === 'select' ? ' on' : ''}`, onClick: () => setTool('select') }, t('board.toolSelect')),
        h('button', { type: 'button', className: `tb-tool${tool === 'pen' ? ' on' : ''}`, onClick: () => setTool('pen') }, `✏️ ${t('board.toolPen')}`),
        h('button', { type: 'button', className: `tb-tool${tool === 'eraser' ? ' on' : ''}`, onClick: () => setTool('eraser') }, `🧽 ${t('board.toolEraser')}`),
        h('button', { type: 'button', className: `tb-tool${tool === 'link' ? ' on' : ''}`, title: t('board.anchorsHint'), onClick: () => setTool('link') }, `🔗 ${t('board.toolLink')}`),
        h(
          'div',
          { className: 'tb-shape-wrap' },
          h(
            'button',
            {
              type: 'button',
              className: `tb-tool${BOARD_SHAPES.some(([value]) => value === tool) ? ' on' : ''}`,
              title: t('board.commonShapes'),
              onClick: () => setShapeMenu((value) => !value),
            },
            `${t('board.commonShapes')} ${BOARD_SHAPES.find(([value]) => value === tool)?.[1] ?? '▭'}`,
          ),
          shapeMenu
            ? h(
                'div',
                { className: 'tb-shape-menu', role: 'menu' },
                ...BOARD_SHAPES.map(([value, glyph, key]) =>
                  h(
                    'button',
                    {
                      key: value,
                      type: 'button',
                      role: 'menuitem',
                      onClick: () => {
                        setTool(value)
                        setShapeMenu(false)
                      },
                    },
                    `${glyph} ${t(key)}`,
                  ),
                ),
              )
            : null,
        ),
        h(
          'button',
          { type: 'button', className: 'tb-tool', title: t('board.newText'), onClick: startAddText },
          `T ${t('board.addText')}`,
        ),
        h(
          'div',
          { className: 'tb-window-insert' },
          h(
            'button',
            {
              type: 'button',
              className: `tb-tool${insertMenu ? ' on' : ''}`,
              title: t('board.insertHint'),
              onClick: () => {
                setClearMenu(false)
                setInsertMenu((value) => !value)
              },
            },
            `＋ ${t('board.insert')}`,
          ),
          insertMenu
            ? h(
                'div',
                { className: 'tb-shape-menu tb-insert-menu', role: 'menu' },
                h('button', { type: 'button', role: 'menuitem', onClick: () => startAddTable(3, 3) }, `▦ ${t('board.table')}`),
                h('button', { type: 'button', role: 'menuitem', onClick: startImportTable }, `⇥ ${t('board.importTable')}`),
                h('button', { type: 'button', role: 'menuitem', onClick: startImportImage }, `🖼 ${t('board.importImage')}`),
              )
            : null,
        ),
        h('span', { className: 'tb-board-meta' }, t('board.brushSize')),
        h('input', {
          type: 'range',
          className: 'tb-size-range',
          min: 1,
          max: 8,
          step: 1,
          value: inkWidth,
          'aria-label': t('board.brushSize'),
          onChange: (event) => {
            const next = Math.min(8, Math.max(1, Number(event.target.value) || 2))
            setInkWidth(next)
            try {
              window.localStorage.setItem('dsh-timeback:board-ink-width', String(next))
            } catch {
              // Storage can be disabled.
            }
          },
        }),
        h('span', { className: 'tb-board-meta' }, String(inkWidth)),
        h(
          'div',
          { className: 'tb-color-wrap' },
          h('button', {
            type: 'button',
            className: 'tb-color-btn',
            style: { background: ink },
            title: `${t('board.color')} ${ink}`,
            'aria-label': t('board.colorTitle'),
            onClick: () => setColorOpen((value) => !value),
          }),
          colorOpen
            ? (() => {
                const rgb = hexToRgb(ink)
                return h(
                  'div',
                  { className: 'tb-color-panel', role: 'dialog' },
                  h('div', { className: 'tb-board-meta' }, t('board.colorTitle')),
                  h(
                    'div',
                    { className: 'tb-color-row' },
                    h('span', { className: 'tb-color-label' }, t('board.customColor')),
                    h('input', {
                      type: 'color',
                      value: ink,
                      'aria-label': t('board.customColor'),
                      onChange: (event) => applyInk(event.target.value),
                    }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'tb-tool',
                        title: t('board.eyedropperHint'),
                        onClick: pickScreenColor,
                      },
                      `🎯 ${t('board.eyedropper')}`,
                    ),
                  ),
                  colorHint ? h('div', { className: 'tb-feedback warn', style: { padding: '5px 7px', fontSize: '10.5px' } }, colorHint) : null,
                  h(
                    'div',
                    { className: 'tb-hex-row' },
                    h('span', { className: 'tb-color-label' }, 'HEX'),
                    h('input', {
                      type: 'text',
                      value: ink,
                      spellCheck: false,
                      onChange: (event) => {
                        const value = event.target.value.trim()
                        if (/^#[0-9a-f]{6}$/i.test(value)) applyInk(value)
                      },
                    }),
                  ),
                  h('div', { className: 'tb-color-label' }, t('board.rgb')),
                  ...['R', 'G', 'B'].map((channel, index) =>
                    h(
                      'div',
                      { key: channel, className: 'tb-rgb-row' },
                      h('span', { className: 'tb-color-label' }, channel),
                      h('input', {
                        type: 'range',
                        min: 0,
                        max: 255,
                        step: 1,
                        value: rgb[index],
                        'aria-label': `${t('board.rgb')} ${channel}`,
                        onChange: (event) => {
                          const next = [...rgb]
                          next[index] = Number(event.target.value)
                          applyInk(rgbToHex(next))
                        },
                      }),
                      h('span', null, String(rgb[index])),
                    ),
                  ),
                  h('div', { className: 'tb-color-label' }, t('board.commonColors')),
                  h(
                    'div',
                    { className: 'tb-color-grid' },
                    ...BOARD_INKS.map((value) =>
                      h('button', {
                        key: value,
                        type: 'button',
                        title: value,
                        style: { background: value },
                        onClick: () => applyInk(value, { close: true }),
                      }),
                    ),
                  ),
                  recentColors.length > 0
                    ? h(
                        'div',
                        null,
                        h('div', { className: 'tb-color-label' }, t('board.recentColors')),
                        h(
                          'div',
                          { className: 'tb-color-grid' },
                          ...recentColors.map((value) =>
                            h('button', {
                              key: `recent-${value}`,
                              type: 'button',
                              title: value,
                              style: { background: value },
                              onClick: () => applyInk(value, { close: true }),
                            }),
                          ),
                        ),
                      )
                    : null,
                )
              })()
            : null,
        ),
        h(
          'button',
          {
            type: 'button',
            className: `tb-tool${drawOnSticky ? ' on' : ''}`,
            title: t('board.drawOnStickyHint'),
            onClick: toggleDrawOnSticky,
          },
          drawOnSticky ? t('board.drawOnStickyOn') : t('board.drawOnStickyOff'),
        ),
        h('span', { style: { flex: 1 } }),
        h('button', { type: 'button', className: 'tb-btn', onClick: autoFit }, t('board.center')),
        h(
          'div',
          { className: 'tb-window-insert' },
          h(
            'button',
            {
              type: 'button',
              className: `tb-btn${clearMenu ? ' on' : ''}`,
              title: t('board.clearHint'),
              onClick: () => {
                setInsertMenu(false)
                setClearMenu((value) => !value)
              },
            },
            `🧹 ${t('board.clear')}`,
          ),
          clearMenu
            ? h(
                'div',
                { className: 'tb-shape-menu tb-clear-menu', role: 'menu' },
                h(
                  'button',
                  { type: 'button', role: 'menuitem', disabled: canvas.background.length === 0, onClick: () => { setClearMenu(false); clearBackground() } },
                  t('board.clearBg'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'menuitem',
                    disabled: (canvas.edges ?? []).length === 0,
                    onClick: () => {
                      setClearMenu(false)
                      const next = cloneBoardCanvas(canvasRef.current)
                      next.edges = []
                      saveCanvasSoon(next)
                    },
                  },
                  t('board.clearEdges'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    role: 'menuitem',
                    disabled: !selected || !(canvas.drawings[selected]?.length > 0),
                    onClick: () => { setClearMenu(false); clearSelectedDrawing() },
                  },
                  t('board.clearNote'),
                ),
              )
            : null,
        ),
      )

      return h(
        'div',
        { className: 'tb-board-panel' },
        h(
          'div',
          { className: 'tb-board-head' },
          h('span', { className: 'tb-board-title' }, `📋 ${t('board.title')}`),
          h('span', { className: 'tb-board-sub' }, t('board.subtitle')),
          h('span', { style: { flex: 1 } }),
          h('span', { className: 'tb-muted tb-small' }, format(t('board.count'), { count: entries.length, version: boardVersion })),
          h('button', { type: 'button', className: 'tb-tool', title: t('board.zoomOut'), onClick: () => zoomBy(1 / 1.2) }, '−'),
          h('button', { type: 'button', className: 'tb-tool', title: t('board.zoomReset'), onClick: () => zoomBy(1 / zoomRef.current) }, `${Math.round(zoom * 100)}%`),
          h('button', { type: 'button', className: 'tb-tool', title: t('board.zoomIn'), onClick: () => zoomBy(1.2) }, '+'),
          h('button', { type: 'button', className: 'tb-btn', disabled: state.loading, onClick: refresh }, t('board.refresh')),
          h('button', { type: 'button', className: 'tb-btn primary', onClick: () => startCreate('sticky') }, `+ ${t('board.newSticky')}`),
          h('button', { type: 'button', className: 'tb-btn', onClick: () => startCreate('doc') }, `+ ${t('board.newDoc')}`),
        ),
        toolbar,
        notice ? h('div', { className: 'tb-board-toast', role: 'status' }, notice) : null,
        h('div', { className: 'tb-board-hint-wrap' }, h('span', { className: 'tb-ws-hint' }, `${t('board.stickyHint')} · ${t('board.panHint')}`)),
        state.error ? h('div', { className: 'tb-feedback err' }, format(t('board.error'), { error: state.error })) : null,
        h(
          'div',
          { className: `tb-board-canvas${tool === 'select' ? ' select' : tool === 'link' ? ' link' : ' draw'}`, ref: viewportRef, onPointerDown: beginPointer },
          h(
            'div',
            { className: 'tb-board-world', style: { width: BOARD_STAGE_W * zoom, height: BOARD_STAGE_H * zoom } },
            h(
              'div',
              {
                className: `tb-board-stage${tool === 'link' || linkPreview ? ' show-anchors' : ''}`,
                ref: stageRef,
                style: { width: BOARD_STAGE_W, height: BOARD_STAGE_H, transform: `scale(${zoom})` },
              },
              drawingLayer(canvas.background, 'bg'),
              edgeLayer(),
              ...entries.map((entry, index) => stickyFor(entry, index)),
              ...(canvas.texts ?? []).map((item) =>
                h(
                  'div',
                  {
                    key: item.id,
                    className: `tb-board-text${selected === item.id ? ' selected' : ''}`,
                    'data-text-id': item.id,
                    style: {
                      left: Number(item.x) || 0,
                      top: Number(item.y) || 0,
                      width: Math.min(1200, Math.max(80, Number(item.width) || 320)),
                      color: item.color || '#e6e6e6',
                      fontSize: Math.min(96, Math.max(8, Number(item.fontSize) || 18)),
                      zIndex: 260,
                    },
                    onDoubleClick: (event) => {
                      event.stopPropagation()
                      startEditText(item)
                    },
                  },
                  h('div', { className: 'tb-board-text-content' }, item.text || ''),
                  h(
                    'div',
                    { className: 'tb-board-text-actions' },
                    h(
                      'button',
                      {
                        type: 'button',
                        title: t('board.editText'),
                        onClick: (event) => {
                          event.stopPropagation()
                          startEditText(item)
                        },
                      },
                      '✎',
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        title: t('board.deleteText'),
                        onClick: (event) => {
                          event.stopPropagation()
                          deleteText(item.id)
                        },
                      },
                      '✕',
                    ),
                  ),
                ),
              ),
              ...(canvas.windows ?? []).map((item) =>
                h(
                  'div',
                  {
                    key: item.id,
                    className: `tb-board-window${selected === item.id ? ' selected' : ''}`,
                    'data-window-id': item.id,
                    style: {
                      left: Number(item.x) || 0,
                      top: Number(item.y) || 0,
                      width: Math.min(1600, Math.max(160, Number(item.width) || 480)),
                      height: Math.min(1200, Math.max(120, Number(item.height) || 260)),
                      zIndex: 280,
                    },
                    onDoubleClick: (event) => {
                      if (event.target?.closest?.('.tb-board-window-body')) return
                      event.stopPropagation()
                      startEditWindow(item)
                    },
                  },
                  h(
                    'div',
                    { className: 'tb-board-window-head' },
                    h('span', { className: 'tb-board-window-title', title: item.title }, item.title || (item.kind === 'table' ? t('board.table') : t('board.importImage'))),
                    h(
                      'div',
                      { className: 'tb-board-window-actions' },
                      h(
                        'button',
                        {
                          type: 'button',
                          title: t('board.edit'),
                          onClick: (event) => {
                            event.stopPropagation()
                            startEditWindow(item)
                          },
                        },
                        '✎',
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          title: t('board.delete'),
                          onClick: (event) => {
                            event.stopPropagation()
                            deleteWindow(item.id)
                          },
                        },
                        '✕',
                      ),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'tb-board-window-body' },
                    item.kind === 'table'
                      ? h(
                          'table',
                          null,
                          ...(item.rows ?? [['']]).map((row, rowIndex) =>
                            h(
                              'tr',
                              { key: `row-${rowIndex}` },
                              ...(row ?? []).map((cell, cellIndex) =>
                                h(
                                  'td',
                                  {
                                    key: `cell-${rowIndex}-${cellIndex}`,
                                    contentEditable: true,
                                    suppressContentEditableWarning: true,
                                    onBlur: (event) => {
                                      const text = String(event.currentTarget?.textContent ?? '').replace(/\u00a0/g, '')
                                      const next = cloneBoardCanvas(canvasRef.current)
                                      const target = (next.windows ?? []).find((entry) => entry.id === item.id)
                                      if (!target || !Array.isArray(target.rows)) return
                                      target.rows[rowIndex] = [...(target.rows[rowIndex] ?? [])]
                                      target.rows[rowIndex][cellIndex] = text
                                      next.windows = (next.windows ?? []).map((entry) => (entry.id === item.id ? target : entry))
                                      saveCanvasSoon(next)
                                    },
                                  },
                                  String(cell ?? '') === '' ? '\u00a0' : String(cell),
                                ),
                              ),
                            ),
                          ),
                        )
                      : h('img', { src: item.src, alt: item.alt || item.title || '', draggable: false }),
                  ),
                  h('div', { className: 'tb-board-window-resize', title: t('board.resizeNote') }),
                ),
              ),
            ),
          ),
          state.loading && !state.board ? h('p', { className: 'tb-board-md-empty' }, t('panel.loading')) : null,
          !state.loading &&
          entries.length === 0 &&
          (canvas.texts ?? []).length === 0 &&
          (canvas.windows ?? []).length === 0 &&
          (canvas.background ?? []).length === 0
            ? h('p', { className: 'tb-board-md-empty' }, t('board.empty'))
            : null,
        ),
        h(
          'div',
          { className: 'tb-board-md-pane' },
          h('div', { className: 'tb-board-md-head' }, t('board.mdBelow')),
          sortedEntries.length === 0
            ? h('p', { className: 'tb-board-md-empty' }, t('board.empty'))
            : sortedEntries.map((entry) =>
                h(
                  'section',
                  { key: entry.id, id: `tb-md-${entry.id}`, className: `tb-board-md-item${selected === entry.id ? ' selected' : ''}` },
                  h(
                    'div',
                    { className: 'tb-board-md-item-head' },
                    h('span', { className: 'tb-board-md-item-title' }, entry.title || '未命名便签'),
                    h('span', { className: `tb-chip ${entry.source === 'agent' ? 'ok' : ''}` }, entry.source === 'agent' ? t('board.sourceAgent') : t('board.sourceUser')),
                    h('span', { className: 'tb-board-meta' }, clock(entry.updatedAt)),
                    h(
                      'div',
                      { className: 'tb-board-actions' },
                      h('button', { type: 'button', className: 'tb-btn', onClick: () => openReader(entry.id) }, t('board.reader')),
                      h('button', { type: 'button', className: 'tb-btn', onClick: () => startEdit(entry) }, t('board.edit')),
                      h('button', { type: 'button', className: 'tb-btn danger', disabled: busy !== '', onClick: () => removeEntry(entry.id) }, busy === entry.id ? '…' : t('board.delete')),
                    ),
                  ),
                  entry.body ? h('div', { className: 'tb-md' }, ...renderMarkdown(entry.body, `md-${entry.id}`)) : null,
                ),
              ),
        ),
        (() => {
          const readerEntry = entries.find((entry) => entry.id === readerId)
          if (!readerEntry) return null
          return h(
            'div',
            { className: 'tb-overlay center', onClick: () => setReaderId('') },
            h(
              'div',
              {
                className: 'tb-board-dialog',
                role: 'dialog',
                'aria-modal': true,
                style: { width: 'min(780px, 94vw)', height: '72vh' },
                onClick: (event) => event.stopPropagation(),
              },
              h(
                'div',
                { className: 'tb-detail-head' },
                h('span', { className: 'tb-detail-title' }, `📄 ${readerEntry.title || '未命名便签'}`),
                h('span', { className: 'tb-chip' }, readerEntry.source === 'agent' ? t('board.sourceAgent') : t('board.sourceUser')),
                h('span', { style: { flex: 1 } }),
                h('button', { type: 'button', className: 'tb-btn', onClick: () => { setReaderId(''); startEdit(readerEntry) } }, t('board.edit')),
                h(
                  'button',
                  { type: 'button', className: 'tb-btn danger', disabled: busy !== '', onClick: () => { setReaderId(''); removeEntry(readerEntry.id) } },
                  t('board.delete'),
                ),
                h('button', { type: 'button', className: 'tb-btn primary', onClick: () => setReaderId('') }, t('board.close')),
              ),
              h('div', { className: 'tb-md', style: { flex: 1, overflow: 'auto' } }, ...renderMarkdown(readerEntry.body || '', `reader-${readerEntry.id}`)),
            ),
          )
        })(),
        draft
          ? h(
              'div',
              { className: 'tb-overlay center', onClick: dismissDraftSaving },
              h(
                'div',
                {
                  className: 'tb-board-dialog',
                  role: 'dialog',
                  'aria-modal': true,
                  style: { width: dialogSize.width, height: dialogSize.height },
                  onClick: (event) => event.stopPropagation(),
                },
                h(
                  'div',
                  { className: 'tb-detail-head' },
                  h('span', { className: 'tb-detail-title' }, draft.id ? t('board.edit') : draft.kind === 'doc' ? t('board.newDoc') : t('board.newSticky')),
                  h('span', { style: { flex: 1 } }),
                  h('button', { type: 'button', className: 'tb-btn', title: t('board.resizeHint'), onClick: resetDialogSize }, t('board.resetSize')),
                ),
                h('input', {
                  value: draft.title,
                  placeholder: t('board.titlePlaceholder'),
                  disabled: draft.busy,
                  onChange: (event) => setDraft({ ...draft, title: event.target.value }),
                }),
                h(
                  'div',
                  { className: 'tb-sticky-color-row', style: { flexWrap: 'nowrap', overflow: 'hidden' } },
                  h('span', { className: 'tb-color-label', style: { flex: '0 0 auto' } }, t('board.stickyColor')),
                  h('span', {
                    className: 'tb-sticky-color-preview',
                    style: { background: draft.color || '#ffffff', flex: '0 0 auto' },
                    title: draft.color || '#ffffff',
                  }),
                  ...BOARD_COLORS.map((value) =>
                    h('button', {
                      key: `sticky-${value}`,
                      type: 'button',
                      className: `tb-sticky-color-btn${(draft.color || '#ffffff').toLowerCase() === value ? ' on' : ''}`,
                      style: { background: value, width: 26, height: 26, minWidth: 26, minHeight: 26, flex: '0 0 auto', padding: 0 },
                      title: value,
                      'aria-label': `${t('board.stickyColor')} ${value}`,
                      disabled: draft.busy,
                      onClick: () => setDraft({ ...draft, color: value }),
                    }),
                  ),
                  h('span', { className: 'tb-color-label', style: { marginLeft: 'auto', flex: '0 0 auto' } }, t('md.customColor')),
                  h('input', {
                    type: 'color',
                    className: 'tb-sticky-color-input',
                    value: draft.color || '#ffffff',
                    title: t('board.stickyColor'),
                    disabled: draft.busy,
                    style: { width: 30, height: 26, minWidth: 30, flex: '0 0 auto' },
                    onChange: (event) => setDraft({ ...draft, color: event.target.value }),
                  }),
                ),
                h(MarkdownEditor, {
                  value: draft.body,
                  onChange: (next) => setDraft({ ...draft, body: next }),
                  t,
                  disabled: draft.busy,
                  placeholder: t('board.bodyPlaceholder'),
                }),
                h('div', { className: 'tb-ws-hint' }, `${t('board.resizeHint')} · ${t('board.autosaveHint')}${draft.kind === 'doc' ? ` · ${t('board.docHint')}` : ''}`),
                draft.error ? h('div', { className: 'tb-feedback err' }, format(t('board.error'), { error: draft.error })) : null,
                h(
                  'div',
                  { className: 'tb-note-actions' },
                  h('button', { type: 'button', className: 'tb-btn', disabled: draft.busy, onClick: closeDraft }, t('board.cancel')),
                  h('button', { type: 'button', className: 'tb-btn primary', disabled: draft.busy, onClick: saveDraft }, t('board.save')),
                ),
                h('div', { className: 'tb-resize-handle e', onPointerDown: (event) => beginDialogResize(event, 'e') }),
                h('div', { className: 'tb-resize-handle s', onPointerDown: (event) => beginDialogResize(event, 's') }),
                h('div', { className: 'tb-resize-handle se', onPointerDown: (event) => beginDialogResize(event, 'se') }),
              ),
            )
          : null,
        textEditor
          ? h(
              'div',
              { className: 'tb-overlay center', onClick: dismissTextSaving },
              h(
                'div',
                {
                  className: 'tb-board-dialog tb-text-dialog',
                  role: 'dialog',
                  'aria-modal': true,
                  onClick: (event) => event.stopPropagation(),
                },
                h(
                  'div',
                  { className: 'tb-detail-head' },
                  h('span', { className: 'tb-detail-title' }, textEditor.id ? t('board.editText') : t('board.newText')),
                  h('span', { style: { flex: 1 } }),
                  textEditor.id
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'tb-btn danger',
                          onClick: () => deleteText(textEditor.id),
                        },
                        t('board.deleteText'),
                      )
                    : null,
                ),
                h('textarea', {
                  className: 'tb-text-input',
                  value: textEditor.text ?? '',
                  placeholder: t('board.textPlaceholder'),
                  autoFocus: true,
                  onChange: (event) => setTextEditor((current) => (current ? { ...current, text: event.target.value } : current)),
                }),
                h(
                  'div',
                  { className: 'tb-text-row' },
                  h('span', { className: 'tb-color-label' }, t('board.fontColor')),
                  ...['#e6e6e6', '#2a2418', '#ffffff', '#ff5f56', '#f0b23e', '#3ecf8e', '#38bdf8', '#c084fc', '#f472b6', '#1c4d8f'].map((value) =>
                    h('button', {
                      key: `text-${value}`,
                      type: 'button',
                      className: `tb-text-swatch${String(textEditor.color || '').toLowerCase() === value ? ' on' : ''}`,
                      style: { background: value },
                      title: value,
                      'aria-label': value,
                      onClick: () => setTextEditor((current) => (current ? { ...current, color: value } : current)),
                    }),
                  ),
                  h('input', {
                    type: 'color',
                    value: textEditor.color || '#e6e6e6',
                    title: t('md.customColor'),
                    style: { width: 30, height: 24, padding: 0, border: 0, background: 'transparent' },
                    onChange: (event) => setTextEditor((current) => (current ? { ...current, color: event.target.value } : current)),
                  }),
                ),
                h(
                  'div',
                  { className: 'tb-text-row' },
                  h('span', { className: 'tb-color-label' }, t('board.fontSize')),
                  h('input', {
                    type: 'range',
                    min: 8,
                    max: 72,
                    step: 1,
                    value: Number(textEditor.fontSize) || 18,
                    style: { width: 220 },
                    onChange: (event) => setTextEditor((current) => (current ? { ...current, fontSize: Number(event.target.value) || 18 } : current)),
                  }),
                  h('span', { className: 'tb-board-meta' }, `${Number(textEditor.fontSize) || 18}px`),
                ),
                h(
                  'div',
                  {
                    className: 'tb-text-preview',
                    style: { color: textEditor.color || '#e6e6e6', fontSize: Number(textEditor.fontSize) || 18 },
                  },
                  textEditor.text || t('board.textPlaceholder'),
                ),
                textEditor.error ? h('div', { className: 'tb-feedback err' }, textEditor.error) : null,
                h(
                  'div',
                  { className: 'tb-note-actions' },
                  h('button', { type: 'button', className: 'tb-btn', disabled: textEditor.busy === true, onClick: () => setTextEditor(null) }, t('board.cancel')),
                  h('button', { type: 'button', className: 'tb-btn primary', disabled: textEditor.busy === true, onClick: saveText }, t('board.save')),
                ),
              ),
            )
          : null,
        windowEditor
          ? h(
              'div',
              { className: 'tb-overlay center', onClick: dismissWindowSaving },
              h(
                'div',
                {
                  className: 'tb-board-dialog tb-window-editor-dialog',
                  role: 'dialog',
                  'aria-modal': true,
                  onClick: (event) => event.stopPropagation(),
                },
                h(
                  'div',
                  { className: 'tb-detail-head' },
                  h(
                    'span',
                    { className: 'tb-detail-title' },
                    `${windowEditor.kind === 'table' ? '▦' : '🖼'} ${
                      windowEditor.id ? t('board.edit') : windowEditor.kind === 'table' ? t('board.table') : t('board.importImage')
                    }`,
                  ),
                  h('span', { style: { flex: 1 } }),
                  windowEditor.id
                    ? h(
                        'button',
                        { type: 'button', className: 'tb-btn danger', onClick: () => deleteWindow(windowEditor.id) },
                        t('board.delete'),
                      )
                    : null,
                ),
                h('input', {
                  value: windowEditor.title ?? '',
                  placeholder: t('board.windowTitle'),
                  onChange: (event) => setWindowEditor((current) => (current ? { ...current, title: event.target.value } : current)),
                }),
                windowEditor.kind === 'table'
                  ? h(
                      'div',
                      { className: 'tb-window-editor-body' },
                      h(
                        'div',
                        { className: 'tb-text-row' },
                        h('button', {
                          type: 'button',
                          className: 'tb-btn',
                          onClick: () =>
                            setWindowEditor((current) => {
                              if (!current) return current
                              const rows = (current.rows ?? [[]]).map((row) => [...row])
                              const cols = Math.max(1, ...rows.map((row) => row.length))
                              rows.push(Array.from({ length: cols }, () => ''))
                              return { ...current, rows }
                            }),
                        }, `+ ${t('board.addRow')}`),
                        h('button', {
                          type: 'button',
                          className: 'tb-btn',
                          onClick: () =>
                            setWindowEditor((current) => {
                              if (!current) return current
                              const rows = (current.rows ?? [[]]).map((row) => [...row, ''])
                              return { ...current, rows }
                            }),
                        }, `+ ${t('board.addCol')}`),
                        h('button', {
                          type: 'button',
                          className: 'tb-btn',
                          onClick: () => {
                            const applyRows = (text, name) => {
                              const rows = parseTableText(text)
                              setWindowEditor((current) =>
                                current
                                  ? {
                                      ...current,
                                      rows,
                                      ...(name ? { title: name.replace(/\.[^.]+$/, '') || current.title } : {}),
                                      width: Math.min(900, Math.max(420, (rows[0]?.length ?? 3) * 120)),
                                      height: Math.min(700, Math.max(220, rows.length * 34 + 44)),
                                      error: tableInputLimited(text) ? t('board.tableLimited') : null,
                                    }
                                  : current,
                              )
                            }
                            pickFile('.csv,.tsv,.txt,.md,text/csv,text/tab-separated-values,text/plain,text/markdown', (file) => {
                              if (file.size > 2_000_000) {
                                setWindowEditor((current) => (current ? { ...current, error: t('board.tableTooLarge') } : current))
                                return
                              }
                              readTextFile(file, (text) => applyRows(text, file.name), () =>
                                setWindowEditor((current) => (current ? { ...current, error: t('board.tableReadFailed') } : current)),
                              )
                            })
                          },
                        }, `⇥ ${t('board.fromFile')}`),
                      ),
                      h('textarea', {
                        className: 'tb-text-input',
                        value: tableRowsToText(windowEditor.rows),
                        placeholder: t('board.tableHint'),
                        onChange: (event) => {
                          const rows = parseTableText(event.target.value)
                          setWindowEditor((current) => (current ? { ...current, rows } : current))
                        },
                      }),
                      h(
                        'div',
                        { className: 'tb-table-editor-preview' },
                        h(
                          'table',
                          null,
                          ...(windowEditor.rows ?? [['']]).slice(0, 10).map((row, rowIndex) =>
                            h(
                              'tr',
                              { key: `preview-row-${rowIndex}` },
                              ...(row ?? []).slice(0, 8).map((cell, cellIndex) =>
                                h('td', { key: `preview-cell-${rowIndex}-${cellIndex}` }, String(cell ?? '') === '' ? '\u00a0' : String(cell)),
                              ),
                            ),
                          ),
                        ),
                      ),
                    )
                  : h(
                      'div',
                      { className: 'tb-window-editor-body' },
                      h('div', { className: 'tb-table-editor-preview' }, h('img', { src: windowEditor.src, alt: windowEditor.alt || '' })),
                      h(
                        'div',
                        { className: 'tb-text-row' },
                        h('button', {
                          type: 'button',
                          className: 'tb-btn',
                          onClick: () => {
                            pickFile('image/*', (file) => {
                              const imageType = /^image\//i.test(file.type) || /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(file.name)
                              if (!imageType || file.size > 1_500_000) {
                                setWindowEditor((current) =>
                                  current ? { ...current, error: imageType ? t('board.imageTooLarge') : t('board.imageType') } : current,
                                )
                                return
                              }
                              const reader = new FileReader()
                              reader.onload = () =>
                                setWindowEditor((current) =>
                                  current ? { ...current, src: String(reader.result ?? ''), alt: file.name } : current,
                                )
                              reader.onerror = () => setWindowEditor((current) => (current ? { ...current, error: t('board.imageReadFailed') } : current))
                              reader.readAsDataURL(file)
                            })
                          },
                        }, `🖼 ${t('board.chooseImage')}`),
                      ),
                      h('div', { className: 'tb-ws-hint' }, t('board.imageHint')),
                    ),
                h('div', { className: 'tb-ws-hint' }, windowEditor.kind === 'table' ? t('board.tableHint') : t('board.imageHint')),
                windowEditor.error ? h('div', { className: 'tb-feedback err' }, windowEditor.error) : null,
                h(
                  'div',
                  { className: 'tb-note-actions' },
                  h('button', { type: 'button', className: 'tb-btn', disabled: windowEditor.busy === true, onClick: () => setWindowEditor(null) }, t('board.cancel')),
                  h('button', { type: 'button', className: 'tb-btn primary', disabled: windowEditor.busy === true, onClick: saveWindow }, t('board.save')),
                ),
              ),
            )
          : null,
        confirmDialog
          ? h(
              'div',
              { className: 'tb-overlay center', onClick: () => settleConfirm(false) },
              h(
                'div',
                {
                  className: 'tb-board-dialog tb-branch-dialog tb-confirm-dialog',
                  role: 'alertdialog',
                  'aria-modal': true,
                  onClick: (event) => event.stopPropagation(),
                  onKeyDown: (event) => {
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      settleConfirm(false)
                    }
                  },
                },
                h('div', { className: 'tb-branch-message' }, confirmDialog.message),
                h(
                  'div',
                  { className: 'tb-note-actions' },
                  h('button', { type: 'button', className: 'tb-btn', onClick: () => settleConfirm(false) }, t('board.cancel')),
                  h('button', { type: 'button', className: 'tb-btn primary', autoFocus: true, onClick: () => settleConfirm(true) }, t('panel.confirm')),
                ),
              ),
            )
          : null,
      )
    }

    if (typeof window !== 'undefined' && window.__TIMEBACK_TEST__) {
      window.__TIMEBACK_TEST__.parseTableText = parseTableText
      window.__TIMEBACK_TEST__.tableRowsToText = tableRowsToText
      window.__TIMEBACK_TEST__.edgePanVector = edgePanVector
      window.__TIMEBACK_TEST__.renderMarkdown = renderMarkdown
      window.__TIMEBACK_TEST__.stripMarkdown = stripMarkdown
      window.__TIMEBACK_TEST__.boardEdgePath = boardEdgePath
      window.__TIMEBACK_TEST__.smoothStrokePath = smoothStrokePath
      window.__TIMEBACK_TEST__.MarkdownEditor = MarkdownEditor
      window.__TIMEBACK_TEST__.WorkspacePathSelector = WorkspacePathSelector
      window.__TIMEBACK_TEST__.markdownToEditorHtml = markdownToEditorHtml
      window.__TIMEBACK_TEST__.domToMarkdown = domToMarkdown
      window.__TIMEBACK_TEST__.turnRows = turnRows
      window.__TIMEBACK_TEST__.mergeCardFolder = mergeCardFolder
      window.__TIMEBACK_TEST__.stableSessionColor = stableSessionColor
      window.__TIMEBACK_TEST__.removeFolderMember = removeFolderMember
      window.__TIMEBACK_TEST__.renameCardFolder = renameCardFolder
      window.__TIMEBACK_TEST__.layoutTree = layoutTree
      window.__TIMEBACK_TEST__.turnConversation = turnConversation
      window.__TIMEBACK_TEST__.messageTextOf = messageTextOf
      window.__TIMEBACK_TEST__.CanvasFolderCard = CanvasFolderCard
      window.__TIMEBACK_TEST__.TreeCanvas = TreeCanvas
    }

    return {
      inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs', 'uiWorkspace', 'uiSession', 'sessions', 'contextMenus'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        sessionApi = ctx.sessions ?? null
        console.log(`[timeback] client ${BUILD} loaded`)
        openSessionBridge = (sessionId) => {
          try {
            ctx.uiWorkspace.openSession(sessionId)
            return true
          } catch (error) {
            console.warn('[timeback] openSession failed', error)
            return false
          }
        }
        openPanelBridge = () => {
          try {
            ctx.sidebarRight.openTab(KIND)
          } catch (error) {
            console.warn('[timeback] openTab failed', error)
          }
        }
        openBoardBridge = () => {
          try {
            ctx.sidebarRight.openTab(BOARD_KIND)
          } catch (error) {
            console.warn('[timeback] open board tab failed', error)
          }
        }
        ctx.effect(() => ctx.locale.register(NS, DICT), 'timeback: dictionaries')
        ctx.effect(() => installStyles(), 'timeback: panel styles')

        ctx.effect(
          () =>
            ctx.sidebarRightTabs.register({
              id: ID,
              kind: KIND,
              priority: 'extension',
              title: () => t('type.title'),
              keepMounted: true,
              guide: [
                {
                  id: 'timeback-tree',
                  order: 70,
                  title: () => t('guide.title'),
                  description: () => t('guide.description'),
                  icon: GuideIcon,
                },
              ],
            }),
          'timeback: tab type',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('sidebar.right.pane.tab', () =>
              ctx.slots.register({ name: 'sidebar.right.pane.tab', key: ID, locale: NS }, PanelBoundary),
            ),
          'timeback: panel body',
        )

        ctx.effect(
          () =>
            ctx.sidebarRightTabs.register({
              id: BOARD_ID,
              kind: BOARD_KIND,
              priority: 'extension',
              title: () => t('board.title'),
              keepMounted: true,
              guide: [
                {
                  id: 'timeback-board',
                  order: 71,
                  title: () => t('guide.boardTitle'),
                  description: () => t('guide.boardDescription'),
                  icon: GuideIcon,
                },
              ],
            }),
          'timeback: board tab type',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('sidebar.right.pane.tab', () =>
              ctx.slots.register({ name: 'sidebar.right.pane.tab', key: BOARD_ID, locale: NS }, BoardBoundary),
            ),
          'timeback: board panel body',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('contextMenu.icon', () =>
              ctx.slots.register({ name: 'contextMenu.icon', key: 'timeback.workspace' }, GuideIcon),
            ),
          'timeback: workspace menu icon',
        )

        ctx.effect(
          () =>
            ctx.contextMenus.register({
              id: 'timeback.workspace',
              target: 'workspace',
              order: 40,
              resolve: async (target) => {
                let info
                try {
                  info = await request('action', { method: 'POST', body: { action: 'workspaces', cwd: target.path } })
                } catch {
                  return [{ id: 'timeback.workspace.unavailable', label: t('menu.unavailable'), disabled: true }]
                }
                const enabled = info?.workspace?.enabled === true
                const fixed = info?.mode !== 'workspace'
                return [
                  {
                    id: 'timeback.workspace.toggle',
                    label: enabled ? t('menu.disable') : t('menu.enable'),
                    icon: { key: 'timeback.workspace' },
                    disabled: fixed,
                    failureLabel: t('menu.failure'),
                    run: async () => {
                      await request('action', {
                        method: 'POST',
                        body: { action: 'set-workspace', cwd: target.path, enabled: !enabled },
                      })
                      ctx.contextMenus.notify(enabled ? t('menu.notifyOff') : t('menu.notifyOn'), true)
                    },
                  },
                  { id: 'timeback.workspace.state', label: enabled ? t('menu.stateOn') : t('menu.stateOff'), disabled: true },
                ]
              },
            }),
          'timeback: workspace menu',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('conversation.hero.options', () =>
              ctx.slots.register(
                { name: 'conversation.hero.options', id: 'timeback-recording', order: 20, locale: NS },
                HeroRecordingToggle,
              ),
            ),
          'timeback: new-session recording option',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('conversation.composer.dock', () =>
              ctx.slots.register(
                { name: 'conversation.composer.dock', id: ID, order: 6, locale: NS },
                ComposerPill,
              ),
            ),
          'timeback: composer entry',
        )

        ctx.effect(
          () =>
            ctx.slots.inject('conversation.session.header.utilities', () =>
              ctx.slots.register(
                {
                  name: 'conversation.session.header.utilities',
                  id: ID,
                  order: 32,
                  locale: NS,
                  inject: () => ({
                    open: () => {
                      try {
                        ctx.sidebarRight.openTab(KIND)
                      } catch (error) {
                        console.warn('[timeback] openTab failed', error)
                      }
                    },
                  }),
                },
                HeaderButton,
              ),
            ),
          'timeback: header button',
        )
      },
    }
  },
})
