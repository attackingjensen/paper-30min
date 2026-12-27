---
id: TASK-4
title: 核对 v2 已交付能力并重新规划后续主线
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T06:23:28Z'
updated_date: '2026-12-27T02:14:42Z'
field_updated_at:
  content: '2026-12-27T02:14:42.225Z'
  status: '2026-12-27T02:14:42.225Z'
  assignee: '2026-12-27T02:14:42.225Z'
labels: []
dependencies: []
documentation:
  - doc-15
  - doc-12
  - doc-18
  - doc-19
decisions:
  - decision-10
priority: medium
type: task
ordinal: 4000
workflow_history:
  - at: '2026-12-26T06:23:31Z'
    status: To Do
  - at: '2026-12-27T02:14:42Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
R0 至 R8 重构已完成，近期还有前端组件选型、独立原文修正页、翻译通知优化和形式化验证评估。待近期工作收尾后，依据届时的应用重新确定 v2.0.0 范围。能力地图包含尚未实现的目标，旧阶段的拆分和依赖不再沿用。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 对照能力地图逐项记录已交付、部分完成、未实现或待核实的行为，附代码、测试或实际操作证据，标明仍需用户决定的问题。
- [ ] #2 与用户确认版本范围与暂缓项，覆盖批注和成果回链、工作区、Agent、PDF 对照、旧工程保护及发布准备。核对真实服务测试对旧书库的依赖、引用和视觉验证缺口、安装与性能验收。
- [ ] #3 按确认的交付目标建立里程碑并说明真实依赖，仅细拆首个阶段。批量建票前由用户核对目标和顺序，避免重复已完成的工作。
- [ ] #4 主线重新规划完成后，在交付时提醒用户删除本机的 Beads 退役备份（~/.local/share/paper-30min/archives/beads-20261226/）。提醒时说明远端已无完整备份，不自动删除。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以 main 53a6503 为核对基线，追溯 Phase 6–8 的原目标，对照 doc-15 和现行规格逐项查实现与测试。先提交范围、顺序和首阶段交付目标供用户审核，确认后按里程碑建档，仅拆首阶段。
<!-- SECTION:PLAN:END -->
