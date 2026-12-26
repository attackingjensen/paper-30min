---
id: TASK-17
title: UI 6 · 完成全量 Tailwind 迁移与跨页面验收
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T09:12:42Z'
updated_date: '2026-12-26T14:57:46Z'
field_updated_at:
  status: '2026-12-26T14:43:27.202Z'
  assignee: '2026-12-26T14:43:27.202Z'
  content: '2026-12-26T14:57:46.435Z'
labels: []
milestone: m-0
dependencies:
  - TASK-2
  - TASK-10
  - TASK-12
  - TASK-13
  - TASK-14
  - TASK-15
  - TASK-16
references:
  - app/src/renderer/main.tsx
  - app/src/renderer/ui/tokens.css
  - app/src/renderer/style.css
documentation:
  - doc-14
  - doc-9
  - doc-13
  - doc-17
priority: high
type: task
ordinal: 17000
workflow_history:
  - at: '2026-12-26T09:12:46Z'
    status: To Do
  - at: '2026-12-26T14:43:27Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
按里程碑完成标准核对整个客户端，发现并清除各页面迁移后遗留的旧规则与交互差异。以 TASK-5 的覆盖清单和 TASK-7 的实测记录为参照。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 逐页核对全部自有界面已采用统一 Tailwind 体系，移除被替代的旧样式和重复组件。逐项说明保留的设计变量、第三方样式与特殊规则的用途和边界。
- [ ] #2 在真实 Electron 对照 doc-14 检查主要流程、长文本、禁用与选中态、键盘焦点、弹层、窄窗和减少动效，确认阅读位置、编辑草稿与 Agent 会话不丢失。
- [ ] #3 按 doc-17 核对生产构建的普通和长文性能，记录基线、波动和异常复测结论。汇总回归结果、视觉证据与未验范围，列明仍阻碍合入的问题。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 前置核对 TASK-5、7 和现行样式入口，在 f14fa11 生产构建按 doc-17 校准自然波动。2. 隔离工作树并行核查工作台及公共控件、阅读与冲突处理、Agent 与设置，清除旧规则，保留特殊样式边界。3. 共享控件、界面状态与验证输出集中集成，审计与性能采样分开。4. 分区复核改动，再以跨页 Electron 回归、窄窗与键盘实测、生产性能对照和 CI 验收，按项记录证据与限制。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
对照 TASK-5 覆盖表与 TASK-7 校准记录，以 PR #219 合并后的 f14fa11 为改动前样本。当前脚本比 2e94c95 新增翻译通知数和查询数，已在原生产构建固定 1440×960、缩放 1、受控服务下运行 calibrate:runtime，普通与长文各 10 次通过，校准数据存 ui-tailwind-17/evidence/before。390×740、保留左栏的笔记列表实测长文件名引起内容区额外横向滚动 607px，改动后同输入为 0，既有页签条独立滚动。基线与新图见 evidence/old、new 的 notes-mobile.png。

按 TASK-5 和 doc-14 逐区核对。main.tsx 引入 Tailwind v4（tw 前缀，不引入 Preflight），tokens.css 声明 theme、base、utilities 的层序。设计变量映射 4px 间距、13/14px 控件与消息、6/10px 圆角，保留 canvas、surface、text、border、accent、focus 及 danger、warning、success、info 状态色和遮罩、阴影，供 tw、编辑器和 PDF 主题共用。保留本地字体、box-sizing、2px 键盘轮廓和 110/100/350ms 控件、弹层、面板动效，减少动效时关闭。Lucide 尺寸只约束自有图标。移除旧 row、between、pill、tiny、muted、error 等通用类与重叠的手写选中样式。静态核对剩余变量及动态状态类均有使用位置。

页面清单 ① 首页、最近工程、侧栏、页签、面板、普通文件与笔记列表沿用 home.css、style.css 的 tw 规则和 Button。运行时宽度变量、滚动条、容器断点、拖拽即刻响应保留。② 通用弹窗、文件位置、arXiv 与 PDF 确认复用 Field/Dialog/InlineMessage，原生 dialog 遮罩、焦点和 sticky 页脚尺寸保留。③ Agent 会话、附件、模型菜单、设置和解析共享按钮、凭据标题和状态，保留原生 select 的 picker 与对勾、popover 锚点、Base UI 焦点、工具详情和富文本。PDF 恢复条由 PdfTaskStatus 自行引入样式。④ 正文、批注、来源、修正、冲突采用同一控件、数据标记和窄窗容器规则，保留选区定位、浏览器 highlight、宽表与公式局部滚动。⑤ Markdown 外壳和反馈用 tw，CodeMirror 保留编辑器主题、搜索面板和选区规则。KaTeX 样式字体限数学排版。PDF 外壳与窄窗工具用 tw，EmbedPDF 通过主题和 Shadow DOM 适配选区，内部渲染与 PDFium WASM 不改。没有新增依赖、外部资源或 Rare UI 源码。
<!-- SECTION:NOTES:END -->
