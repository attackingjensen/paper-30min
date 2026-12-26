---
id: TASK-20
title: 更新前端重构后的 Groma 架构图与关键调用流程
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T15:36:52Z'
updated_date: '2026-12-26T15:37:08Z'
field_updated_at:
  content: '2026-12-26T15:37:08.602Z'
labels: []
dependencies: []
references:
  - app/src/main/project-service.ts
documentation:
  - doc-15
  - doc-13
decisions:
  - decision-10
type: docs
ordinal: 5000
workflow_history:
  - at: '2026-12-26T15:36:52Z'
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
首次扫描早于前端重构，自动识别的命令和组件无法说明真实运行边界。读者需要从架构图找到功能入口并沿实际调用回到代码。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 按当前主干重新扫描，架构图标明主要模块职责、运行边界与源码入口。
- [ ] #2 关键用户操作可以沿有方向的调用流程查到实现，区分现有行为与规格目标。
- [ ] #3 复扫核对人工说明和关系，检查链接、查阅入口及限制。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
对照 53a6503 重扫并检查文件归属。按现有进程和职责整理结构，核实导入、阅读、翻译、对话的调用后录入流程，更新查阅说明。复扫、检查链接和流程，验收后归档。
<!-- SECTION:PLAN:END -->
