---
id: TASK-23
title: 缩短全量回归与 PR CI，清理低价值测试
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T02:38:39Z'
updated_date: '2026-12-27T02:39:20Z'
field_updated_at:
  content: '2026-12-27T02:39:20.669Z'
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 定框，固定同机 npm test 十轮及近30天 PR 全程时钟，差距不超过轮间波动不宣称提速。2. 并行按模块分片检查全部测试，先核实历史失败。3. 汇总保留、精简、删除及保护清单，按约束登记后修改，逐项复验。4. 复跑本地及实际 CI，提交 PR 对照。
<!-- SECTION:PLAN:END -->
