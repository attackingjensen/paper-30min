---
id: TASK-17
title: UI 6 · 完成全量 Tailwind 迁移与跨页面验收
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T09:12:42Z'
updated_date: '2026-12-26T14:43:27Z'
field_updated_at:
  status: '2026-12-26T14:43:27.202Z'
  assignee: '2026-12-26T14:43:27.202Z'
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
