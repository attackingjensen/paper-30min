---
id: TASK-5
title: UI 1 · 明确全量迁移范围与 Rare UI 组件复用清单
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T06:58:13Z'
updated_date: '2026-12-26T15:33:11Z'
field_updated_at:
  status: '2026-12-26T07:10:22.006Z'
  assignee: '2026-12-26T07:02:08.411Z'
  content: '2026-12-26T15:33:11.108Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/main.tsx
  - app/src/renderer/AgentPanel.tsx
documentation:
  - doc-14
  - doc-15
decisions:
  - decision-10
priority: high
type: spike
ordinal: 5000
workflow_history:
  - at: '2026-12-26T06:58:14Z'
    status: To Do
  - at: '2026-12-26T07:02:08Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T07:10:22Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
已确认自有界面全面迁移 Tailwind CSS。D 原型验证了六个 Rare UI 组件，尚未证明它们适合正式客户端。需要明确复用边界，避免遗留两套样式。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 列出工作台、Agent、阅读、修正、设置、导入、Markdown、PDF 等页面的样式入口、公共组件与旧规则退出条件，区分自有代码和第三方样式。
- [x] #2 逐项评估 Prompt Box、Model Picker、AI Status、Streaming Response、Rail TOC、Scroll Progress，明确保留、适配或自行实现的理由，记录版本、依赖、署名和源码分发限制，解决不了的许可问题不得带入产品。
- [x] #3 明确 Tailwind 与 Motion 的构建和样式边界，覆盖根字号、全局重置、类名冲突、设计变量、资源本地化与性能对照方式。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
按区域核查现有样式和迁移退出条件，逐个核对 D 样例与上游许可证，整理构建边界和性能复验步骤。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基准 2e94c95。核对 app/src/renderer、doc-14、doc-15、decision-10。迁移范围覆盖全部自有界面，同一分支 feat/frontend-upgrade、一个 PR，保留 Electron、React 和工程运行时。以下路径相对 app/src/renderer。

- 工作台与首页：main.tsx 导入 ui/tokens.css、style.css、select.css、ui/primitives.css。App.tsx 迁移文件树、页签、三栏、拖拽手柄，保留运行时尺寸。复用 ui 下 Button、IconButton、Dialog、ConfirmDialog、Field、Feedback 的交互，保留 Base UI Field、原生选择器与必要的 ::picker(select) 适配。
- Agent、设置：AgentPanel、AgentSettingsForm 共用 agent.css，AgentMessage 单独核查富文本。ProductSkillsForm 和设置外框还用 style.css，解析设置用 parsing.css。导入及恢复：App、ArxivProjectDialog 表单、路径与上传确认散在 ui/primitives.css，PDF 恢复条依赖 ParsingSettingsForm 间接加载 parsing.css，随调用方迁出。
- 阅读、修正与冲突：reader/FullReader 引入 reader/reader.css，覆盖 ReaderSentence、TranslationControls、SourcePanel、CorrectionHost、ConflictHost。保留选区定位和锚点，把 reader-jump-target 切换改为数据状态。MarkdownDocument 的 markdown.css 与 style.css 中 PDF 容器同步迁移。保留 KaTeX 样式字体、CodeMirror 主题接口、EmbedPDF 内部样式、PDFium WASM 和 PdfReader 的 Shadow DOM 选区适配。
- 每区检查正常、空、加载、失败、禁用、键盘、窄窗。app/tests 下 desktop-fixture、desktop-agent-model-electron、reader-selection-electron 等依赖旧类名的用例同步切到角色或稳定属性，保留原断言。随调用迁移删除旧选择器、导入和未用变量。最终全量 Windows Electron 回归，除统一主题、必要的浏览器伪元素、富文本、第三方适配与动态几何，不保留第二套手写样式。

Rare UI 快照 https://github.com/swamimalode07/rare-ui/tree/3f3bd9b7aa87763955e0ce8ed135937b0f0aa7f1/components/ui ，站点 0.1.0，组件无独立版本。上游 React 19.2.4、Tailwind 4、Motion ^12.40.0。独立 D 锁定 React/DOM 19.3.1、Tailwind 3.4.17、Motion 15.0.3、clsx 2.1.1、tailwind-merge 3.7.3、lucide-react 1.96.0、react-use-measure 2.1.7。客户端 React 19.3.0、lucide-react 1.55.0、Base UI 1.9.0。不要照搬样例依赖。
https://github.com/swamimalode07/rare-ui/blob/3f3bd9b7aa87763955e0ce8ed135937b0f0aa7f1/LICENSE 允许作为产品一部分使用，要求保留 © 2026 Swami Malode、许可全文与源码署名，并提供可见 https://rareui.com 链接。禁止销售、再许可或再分发组件本身，含打包和移植。公开仓库中可提取源码的界限存疑，正式产品只参考交互，独立实现，不提交其源码或移植版。
1. Prompt Box 自研。AgentPanel 允许仅附件、生成中补充、独立停止，保留草稿、@、输入法和显式思考等级。上游要求文本，生成中禁发。
2. Model Picker 复用现有模型目录，自研就近搜索菜单，保留未选态、服务和 ID 搜索，不默认回退首项。
3. AI Status 自研状态文字，按真实处理、压缩、停止和失败呈现，不加测宽和计时依赖。
4. Streaming Response 保留 AgentMessage 的 Markdown、KaTeX、链接和远端图片限制，保留工具详情、选区和滚动跟随，不逐字重放。
5. Rail TOC 沿用 FullReader 容器内锚点定位，仅参考章节高亮，避免全局 ID 干扰多视图。
6. Scroll Progress 从当前阅读器派生进度，避免另测标题和二次滚动干扰语言切换及位置恢复。

建议在 app/vite.config.ts 仅给 renderer 接入 Tailwind v4 Vite 插件，显式扫描 renderer 的静态完整类名。theme 与 utilities 同设 prefix(tw)，不导入 Preflight，迁移期间旧样式放低优先级层。保留 13px 根字号，统一映射 ui/tokens.css，明确定义像素档，不套用默认 rem 比例。保持相对资源路径、CSP、离线字体图标。普通过渡用 CSS，Motion 只用于确有需要的复杂面板。减少动态时显式关闭淡入等非必要过渡。拖拽、长文、流式更新不做布局动画。
性能按 doc-17。固定同一 Windows 机器、1440×960、缩放 1、本地模型，先在原生产构建 npm run calibrate:runtime，然后前后构建分别 npm run baseline:runtime，普通与长文交替各五次，复跑前保存样本。比较冷暖启动、正文可见、输入、流式帧间隔、CPU、内存及产物体积。超过基线波动再复测，不用新版本重定阈值。此任务只确定方法，没有测量性能。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按 2e94c95 的样式导入、页面调用、测试选择器和 Rare UI 固定快照核查，已列出自有样式退出条件、六项复用结论与构建和性能复验方法。公开源码分发边界未明确，正式产品独立实现。TASK-7 已在真实客户端验证公共组件。
<!-- SECTION:FINAL_SUMMARY:END -->
