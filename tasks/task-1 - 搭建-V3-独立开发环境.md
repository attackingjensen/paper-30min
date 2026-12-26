---
id: TASK-1
title: 搭建 V3 独立开发环境
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T09:11:13Z'
updated_date: '2026-12-26T09:11:28Z'
field_updated_at:
  status: '2026-12-26T09:11:28.642Z'
  assignee: '2026-12-26T09:11:28.642Z'
  content: '2026-12-26T09:11:28.642Z'
labels: []
dependencies: []
ordinal: 1000
workflow_history:
  - at: '2026-12-26T09:11:13Z'
    status: To Do
  - at: '2026-12-26T09:11:28Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
V3 将独立设计产品。两个版本需要并行开发，任务、规格和架构资料分别维护。本次只初始化环境。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 GitHub 的 v3、v3-backlog、v3-groma 各自拥有独立的提交历史，V2 分支不受影响。
- [ ] #2 按 V3 文档从 GitHub 重新克隆后，Backlog 和 Groma 能在主目录独立使用。
- [ ] #3 AGENTS.md 明确工作树和 PR 目标，未引入 V2 资料或 Flutter 应用。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
分别验证三个工作树和资料工具，检查提交范围，向 GitHub 推送三个分支，再从远端克隆并复验。
<!-- SECTION:PLAN:END -->
