---
id: TASK-5
title: UI 1 · 明确全量迁移范围与 Rare UI 组件复用清单
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T06:58:13Z'
updated_date: '2026-12-26T07:02:08Z'
field_updated_at:
  status: '2026-12-26T07:02:08.411Z'
  assignee: '2026-12-26T07:02:08.411Z'
  content: '2026-12-26T07:02:08.412Z'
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
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
已确认自有界面全面迁移 Tailwind CSS。D 原型验证了六个 Rare UI 组件，尚未证明它们适合正式客户端。需要明确复用边界，避免遗留两套样式。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 列出工作台、Agent、阅读、修正、设置、导入、Markdown、PDF 等页面的样式入口、公共组件与旧规则退出条件，区分自有代码和第三方样式。
- [ ] #2 逐项评估 Prompt Box、Model Picker、AI Status、Streaming Response、Rail TOC、Scroll Progress，明确保留、适配或自行实现的理由，记录版本、依赖、署名和源码分发限制，解决不了的许可问题不得带入产品。
- [ ] #3 明确 Tailwind 与 Motion 的构建和样式边界，覆盖根字号、全局重置、类名冲突、设计变量、资源本地化与性能对照方式。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
按区域核查现有样式和迁移退出条件，逐个核对 D 样例与上游许可证，整理构建边界和性能复验步骤。
<!-- SECTION:PLAN:END -->
