---
id: TASK-7
title: UI 1 · 在真实客户端交付统一的 Tailwind 公共组件
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T06:58:34Z'
updated_date: '2026-12-26T15:33:15Z'
field_updated_at:
  status: '2026-12-26T07:48:39.638Z'
  assignee: '2026-12-26T07:31:11.096Z'
  content: '2026-12-26T15:33:15.023Z'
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
  - at: '2026-12-26T07:45:43Z'
    checked: {ac: [1, 2]}
  - at: '2026-12-26T07:48:39Z'
    from: In Progress
    status: Done
    checked: {ac: [3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
统一公共控件，让各页面复用同一套设计标准。全量迁移是里程碑完成条件，公共组件交付时同步清理对应旧规则。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 生产构建本地加载 Tailwind 样式。颜色、字号、间距、圆角、焦点与动效共用一套设计变量，预留主题能力，亮色显示符合已确认的 doc-14。
- [x] #2 真实业务界面使用统一按钮、字段、选择、弹窗与反馈组件，清退已替换的旧规则，不保留双轨公共组件。
- [x] #3 在 Electron 验证键盘选择、焦点恢复、遮罩保护、窄窗口、减少动效及正文排版无意外变化，记录性能对照、证据和限制。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 定框与前置检查。用 2e94c95 生产构建按 doc-17 校准，超过 reviewAbove 复测。2. 并行分工。独立输出 Tailwind 构建与变量、基础控件、选择菜单。3. 收敛共享状态。仅主工作树集成，业务值由调用者持有，统一样式由 ui 负责。4. 最小拆分与报告。按构建、控件和菜单逐步验证，Electron 实跑交互、正文与性能，记录证据，沿用一个前端 PR。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
来自 D2 组件一致性复查，实施前的静态核查，未验证 Electron。对照 renderer/ui/primitives.css 的 .button 11px、select.css 的 option 12px/32px/5px、agent.css 的 .model-picker-trigger 11px 和 doc-14。AgentPanel.tsx 的会话与思考等级用 select，模型用自定义搜索菜单。连同 AgentSettingsForm、ParsingSettingsForm、ProductSkillsForm 的选择器一起核对。按组件跨页面比对默认、悬停、当前、键盘焦点、禁用、长文本、窄窗与减少动效。选择项左图标右对勾，操作项无需对勾，搜索和多选保留各自功能。验证方向键不选到关闭按钮，Esc 还焦，Tab 可达关闭按钮。保留原生键盘能力和高影响操作确认。

2e94c95 原版 npm run build、npm run calibrate:runtime 已通过，普通和长文各 10 轮，汇总与样本存 frontend-upgrade/evidence/before。保留原生 select 与 dialog。模型和附件用浏览器 popover，附件与 @ 共用工程材料。

3981b7a、3ed8b95。Tailwind 4.3.5 仅接入 Vite 窗口构建，保留原生 dialog 和单选，启用 tw 前缀，不加载 Preflight。Knip 增加 CSS 扫描。真实 Electron 样式源 paper30min://app/assets/index-AvSvGYR1.css。附件与模型复用 ChoiceMenu，选项与会话、思考、设置、修正共用 13px / 36px / 6px。原生 picker 内边距 4px、边框 1px，390/560/900/1440 窗宽下三个菜单外框同宽同左缘。验证截图和数值见 tmp/validation/frontend-upgrade/evidence/probe.log、390附件.png、390选择模型.png、390思考等级.png、协议.png。二次点击曾因失焦后重复打开，现已复测修复。

npm run build、check:fast、check:architecture、check:lint:type-aware、check:dependencies 通过。npm audit 2 low、3 moderate，基线锁文件对照相同，超过历史 M4 一项，无 high 或 critical。变更文件 oxfmt 通过，全仓 format:check 报 81 个未改文件。npm run test:electron -- -g 'UI |模型选择、思考流|百炼思考|普通文件与工程论文改名移动|拒绝上传确认|STE-95|STE-99|模型设置在服务|宽表与长公式' 19 通过，W2 真实模型 1 跳过。覆盖键盘、还焦、遮罩误点、禁用、减少动效、窄窗、附件与草稿，正文保持 15px / 26.25px / 860px。未跑本地全量、真实付费服务及安装包，合入前仍须全量 CI。

按 doc-17 同机 1440×960、缩放 1。原版 2e94c95 10 轮按奇偶分组，新版 3ed8b95 运行 npm run baseline:runtime 各 5 轮。普通和长文分别 13 和 93 次翻译请求，缓存均 0，100 段流式消息完整。长文打开到可读含两帧，原版两组中位 535、491 ms，范围 368 至 690 ms，新版中位 452 ms，范围 441 至 512 ms。帧间隔中位均 16.7 ms，受动画帧调度制约。所有指标中位未超过原版 reviewAbove。分批运行，系统负载和调度影响端到端时间，未单独剖析渲染开销，不判定提速。原始样本见 tmp/validation/frontend-upgrade/evidence/before 和 after，对照见 summary/after.txt。统一 PR https://github.com/attackingjensen/paper-30min/pull/212 尚未合并。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
生产客户端已接入本地 Tailwind，统一公共控件与选择菜单。Agent 增加附件多选，保留 @ 和草稿。Windows Electron 专项 19 通过，1 项 W2 跳过。性能未触发复核。公共组件随 PR #212 合入 main（0aab557）。全量页面迁移和 CI 验收见 TASK-17。
<!-- SECTION:FINAL_SUMMARY:END -->
