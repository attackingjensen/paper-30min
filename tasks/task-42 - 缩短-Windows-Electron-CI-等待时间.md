---
id: TASK-42
title: 缩短 Windows Electron CI 等待时间
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T12:54:22Z'
updated_date: '2027-01-01T14:35:31Z'
field_updated_at:
  status: '2027-01-01T14:35:31.156Z'
  assignee: '2027-01-01T12:54:36.714Z'
  content: '2027-01-01T14:35:31.157Z'
labels: []
dependencies: []
references:
  - .github/workflows/ci.yml
  - https://github.com/attackingjensen/paper-30min/pull/243
documentation:
  - doc-17
modified_files:
  - .github/workflows/ci.yml
  - app/scripts/electron-shards.mjs
  - app/scripts/electron-shards.test.mjs
ordinal: 26000
workflow_history:
  - at: '2027-01-01T12:54:23Z'
    status: To Do
  - at: '2027-01-01T12:54:36Z'
    from: To Do
    status: In Progress
  - at: '2027-01-01T13:09:06Z'
    checked: {ac: [1, 2]}
  - at: '2027-01-01T14:35:31Z'
    from: In Progress
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
主干运行 53085728292 的 14 分钟里有近 13 分钟在等待桌面回归。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 保留全部门禁、用例和跳过范围，实测端到端提速，目标至少两倍，争取四倍
- [x] #2 PR 披露 30 天时间、成本和风险
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
使用原生 Playwright 分片，保留 Windows 专项单次执行及独立报告。对照主干测试清单与 Actions 实测。

按最近一次成功主干 Electron 报告对当前用例做最长优先分配。共用单一历史快照，保留八片和无历史回退，核对真实运行覆盖。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
主干 53085728292 用时 845 秒。分支 53141883064 和 PR 53142469388 分别 195、210 秒。三轮均通过 807+9+331，跳过 3。Playwright 清单 334 项逐项一致。按 112 次首轮成功预计每月少等 12.85 小时，费用不变。八机并发会增加机器用时。未做五轮交替，不能证明稳定四倍。等待评审，未合并。

9fefe9e 按最近成功主干的 331 项耗时均衡八片。真实清单和八份成功报告 334 个 ID、状态与主干一致。历史负载 146 至 252 秒收窄至 183 至 189 秒，不代表实际提速。四项单测、类型感知 lint 和变更文件格式通过。本机全仓格式另报既有文件，Linux 格式通过。53145105499 首轮两个桌面断言失败，同提交仅重跑 5、6 后十项通过，未改用例。已 finish ci-win-243。PR 未合并。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #243 已合入 main，提交 231a6482。十项检查通过，独立比对两端 334 个用例明细一致，四项分片单测通过。两项桌面断言经重跑通过，未证明稳定四倍。
<!-- SECTION:FINAL_SUMMARY:END -->
