---
id: TASK-23
title: 缩短全量回归与 PR CI，清理低价值测试
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T02:38:39Z'
updated_date: '2026-12-27T05:31:02Z'
field_updated_at:
  content: '2026-12-27T05:31:02.531Z'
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
- [ ] #1 审计近30天 PR 与本地 Agent 失败，标记优质测试并分类清理
- [ ] #2 PR 给出同口径前后实测、CI 耗时、成本及限制
- [ ] #3 按用户最新要求用九轮完整回归建立基线，识别偶发失败
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 定框，固定同机 npm test 十轮及近30天 PR 全程时钟，差距不超过轮间波动不宣称提速。2. 并行按模块分片检查全部测试，先核实历史失败。3. 汇总保留、精简、删除及保护清单，按约束登记后修改，逐项复验。4. 复跑本地及实际 CI，提交 PR 对照。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-27 02:38 至 12-27 02:38 UTC，47 个真实 PR 共 79 次运行、89 次尝试、178 个任务。52 次首轮通过中位 651 秒，最慢任务均为 Windows，Electron 步骤中位 576 秒。9 个提交同 SHA 重跑恢复（10 次失败），另有 4 次取消前已有失败门禁。已逐条核对 22 个失败任务。omp 5 个主会话及 16 个相关记录有窗内事件，配合 22 个验证目录及 Codex 补证。12 个分片完成 936 个 Playwright 和 4 个 Node 用例初审，逐条复核中。

用户确认第九轮结束即收口；CI 如未下降仅报告，另案处理。保留 53a6503 原始工作树完成全套，#221/#222 在采样期间进入主干。
<!-- SECTION:NOTES:END -->
