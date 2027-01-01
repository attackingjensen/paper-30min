---
id: TASK-42
title: 缩短 Windows Electron CI 等待时间
status: To Do
assignee: []
created_date: '2027-01-01T12:54:22Z'
labels: []
dependencies: []
references:
  - .github/workflows/ci.yml
documentation:
  - doc-17
ordinal: 26000
workflow_history:
  - at: '2027-01-01T12:54:23Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
主干运行 53085728292 的 14 分钟里有近 13 分钟在等待桌面回归。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 保留全部门禁、用例和跳过范围，实测端到端提速，目标至少两倍，争取四倍
- [ ] #2 PR 披露 30 天时间、成本和风险
<!-- AC:END -->
