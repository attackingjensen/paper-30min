---
id: TASK-41
title: D6 · 停止同工程任一会话或翻译不干扰其他任务
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:38:03Z'
updated_date: '2026-12-27T07:41:16Z'
field_updated_at:
  status: '2026-12-27T07:41:16.378Z'
  assignee: '2026-12-27T06:50:08.146Z'
  content: '2026-12-27T07:41:16.378Z'
labels: []
milestone: m-4
dependencies: []
references:
  - app/tests/desktop-agent-runtime-electron.spec.ts
  - app/tests/translation-electron.spec.ts
  - app/src/main/agent-service.ts
  - app/src/main/translation/run.ts
  - https://github.com/attackingjensen/paper-30min/pull/225
documentation:
  - doc-7
  - doc-10
  - doc-13
  - doc-17
decisions:
  - decision-10
modified_files:
  - app/tests/translation-electron.spec.ts
type: task
ordinal: 25000
workflow_history:
  - at: '2026-12-27T06:38:04Z'
    status: To Do
  - at: '2026-12-27T06:50:08Z'
    from: To Do
    status: In Progress
  - at: '2026-12-27T07:41:16Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-1 已临时验证两条会话和同工程翻译的定向停止。将这些场景纳入常规回归，覆盖准备期与流式回复期间，保留现有停止语义。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 两会话和翻译同时运行时，分别停止任一会话或翻译，目标不再发新请求，其他两项能继续并完成。保留已收片段和合规在途译文，清除未执行补充。
- [x] #2 两会话均在准备时单独停止其一，被停止方不发送，另一方正常回复。关闭工程时的整体退出仍按原规则处理。
- [x] #3 受控服务与 Windows Electron 分别核对每项任务的请求数、终态和重开后的内容。保留 TASK-23 既有有效断言和环境跳过边界，无需真实付费服务。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 test/task-41-stop 分支用回环服务区分两个会话和同一工程翻译。Windows Electron 对照三种停止目标、准备时停止、重开后的请求与落盘内容。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
分支 test/task-41-stop，62d3f8a。Windows Electron 定向 15 项、非桌面 12 项、构建、类型、架构、凭据、lint 和差异检查通过。准备阶段停止 A 后 A 新请求 0、B 1。流式分别停 A、B、翻译时，受控服务实收 A/B/翻译请求为 1/2/4、2/1/4、2/2/3，翻译含 1 次元数据。仅目标连接中断，重开不重发，停止的会话保留片段与未发送标识。临时原型生成的 Electron Local State 曾触发凭据扫描，按生命周期清理后原门禁通过。未调用付费模型。待独立验收与 CI。

PR #225，独立验证 verify_d6_pi 对比 6609e99 与 62d3f8a。原版 R7/Pi 10 项通过，提交版 Electron 18 项（含 D6 四项）及非桌面 11 项通过。独立检查实收次数、旧断言和重启结果，结论 PASS。

与 #224 组合的 D6/R7 六项独立回归通过。#225 双平台 CI 通过（actions/runs/52073022099）。本机全量一次模型设置用例在 Electron 首窗口创建前退出，正在分离启动故障和业务断言并复验。

#225 已确认合入 main 744365a。Ubuntu 非桌面 716/716，Windows 专项 9/9、全量桌面 214 通过，仅 3 项既有 W2 环境跳过（actions/runs/52073022099）。本机 check:full 多轮，分别出现模型设置首窗退出、arxiv-transport:162 和 desktop:1723 的 Playwright worker 在 0 ms 退出（3221226505），涉及三条均在同一 head 上各自单 worker 重跑三次通过。两轮本机桌面分别通过 213 项，失败项不同，D6 和 R7 全过。完整单轮通过依据为 Windows CI。测试未加重试或扩大跳过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
三种定向停止和双会话准备期停止纳入 Windows 常规回归。按任务记录回环请求、停止终态、持久化片段、排队补充与重开结果。独立验收通过，#225 已合并。
<!-- SECTION:FINAL_SUMMARY:END -->
