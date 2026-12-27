---
id: TASK-23
title: 缩短全量回归与 PR CI，清理低价值测试
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T02:38:39Z'
labels: []
dependencies: []
references:
  - app/tests
  - .github/workflows/ci.yml
documentation:
  - doc-17
ordinal: 7000
workflow_history:
  - at: '2026-12-27T02:38:39Z'
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
后续开发需要可信、快速的反馈，保住已捕获实际错误的场景。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 十次完整回归建立基线并辨别偶发失败
- [ ] #2 审计近30天 PR 与本地 Agent 失败，标记优质测试并分类清理
- [ ] #3 PR 给出同口径前后实测、CI 耗时、成本及限制
<!-- AC:END -->
