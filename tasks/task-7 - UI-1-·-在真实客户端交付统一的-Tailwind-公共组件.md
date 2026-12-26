---
id: TASK-7
title: UI 1 · 在真实客户端交付统一的 Tailwind 公共组件
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T06:58:34Z'
updated_date: '2026-12-26T07:39:37Z'
field_updated_at:
  status: '2026-12-26T07:31:11.096Z'
  assignee: '2026-12-26T07:31:11.096Z'
  content: '2026-12-26T07:39:37.647Z'
labels: []
milestone: m-0
dependencies:
  - TASK-5
  - TASK-6
references:
  - app/src/renderer/ui/Button.tsx
  - app/src/renderer/ui/tokens.css
  - button
documentation:
  - doc-14
  - doc-17
decisions:
  - decision-10
modified_files:
  - app/package-lock.json
  - app/package.json
  - app/src/renderer/ui/tokens.css
  - app/vite.config.ts
  - app/src/renderer/App.tsx
  - app/src/renderer/ArxivProjectDialog.tsx
  - app/src/renderer/MarkdownDocument.tsx
  - app/src/renderer/ProductSkillsForm.tsx
  - app/src/renderer/style.css
  - app/src/renderer/ui/Dialog.tsx
  - app/src/renderer/ui/primitives.css
  - app/knip.jsonc
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/AgentSettingsForm.tsx
  - app/src/renderer/ParsingSettingsForm.tsx
  - app/src/renderer/agent.css
  - app/src/renderer/reader/CorrectionHost.tsx
  - app/src/renderer/select.css
  - app/src/renderer/ui/Choice.tsx
  - app/tests/desktop-agent-model-electron.spec.ts
  - app/tests/desktop.spec.ts
  - app/tests/pdf-import-electron.spec.ts
priority: high
type: enhancement
ordinal: 7000
workflow_history:
  - at: '2026-12-26T06:58:36Z'
    status: To Do
  - at: '2026-12-26T07:31:11Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
统一公共控件，让各页面复用同一套设计标准。全量迁移是里程碑完成条件，公共组件交付时同步清理对应旧规则。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 生产构建本地加载 Tailwind 样式。颜色、字号、间距、圆角、焦点与动效共用一套设计变量，预留主题能力，亮色显示符合已确认的 doc-14。
- [ ] #2 真实业务界面使用统一按钮、字段、选择、弹窗与反馈组件，清退已替换的旧规则，不保留双轨公共组件。
- [ ] #3 在 Electron 验证键盘选择、焦点恢复、遮罩保护、窄窗口、减少动效及正文排版无意外变化，记录性能对照、证据和限制。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 定框与前置检查。用 2e94c95 生产构建按 doc-17 校准，超过 reviewAbove 复测。2. 并行分工。独立输出 Tailwind 构建与变量、基础控件、选择菜单。3. 收敛共享状态。仅主工作树集成，业务值由调用者持有，统一样式由 ui 负责。4. 最小拆分与报告。按构建、控件和菜单逐步验证，Electron 实跑交互、正文与性能，记录证据，沿用一个前端 PR。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
来自 D2 组件一致性复查，实施前的静态核查，未验证 Electron。对照 renderer/ui/primitives.css 的 .button 11px、select.css 的 option 12px/32px/5px、agent.css 的 .model-picker-trigger 11px 和 doc-14。AgentPanel.tsx 的会话与思考等级用 select，模型用自定义搜索菜单。连同 AgentSettingsForm、ParsingSettingsForm、ProductSkillsForm 的选择器一起核对。按组件跨页面比对默认、悬停、当前、键盘焦点、禁用、长文本、窄窗与减少动效。选择项左图标右对勾，操作项无需对勾，搜索和多选保留各自功能。验证方向键不选到关闭按钮，Esc 还焦，Tab 可达关闭按钮。保留原生键盘能力和高影响操作确认。

2e94c95 原版 npm run build、npm run calibrate:runtime 已通过，普通和长文各 10 轮，汇总与样本存 frontend-upgrade/evidence/before。保留原生 select 与 dialog。模型和附件用浏览器 popover，附件与 @ 共用工程材料。
<!-- SECTION:NOTES:END -->
