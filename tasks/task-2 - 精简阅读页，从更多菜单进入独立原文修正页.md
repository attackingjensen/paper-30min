---
id: TASK-2
title: 精简阅读页，从更多菜单进入独立原文修正页
status: To Do
assignee: []
created_date: '2026-12-26T06:13:22Z'
updated_date: '2026-12-26T06:58:40Z'
field_updated_at:
  content: '2026-12-26T06:58:40.105Z'
labels: []
milestone: m-0
dependencies: []
documentation:
  - doc-6
  - doc-3
  - doc-14
priority: high
type: feature
ordinal: 2000
workflow_history:
  - at: '2026-12-26T06:13:23Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
原 Beads paper-30min-pfh。R8 试用中，逐段修正按钮打断阅读，顶部低频操作过多。已确认方案 A，将修正集中到独立页面，保留原有结构化编辑和发布保护。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 正文不再逐段显示修正按钮。阅读工具栏保留语言、批注和更多，更多首项为修正原文，并可找到来源与诊断、检查来源更新。
- [ ] #2 进入修正页定位当前段落，左侧选段、右侧编辑和预览，切段或返回阅读保留各段草稿，回到原阅读位置和语言。
- [ ] #3 文字和行内元素均可修正，预览包含受影响的关联。只有显式确认才发布，基线冲突保留输入且不会覆盖新版本。
- [ ] #4 在真实 Electron 中验证往返、冲突和发布，核对阅读锚点、译文失效范围及 Agent 会话恢复。
<!-- AC:END -->
