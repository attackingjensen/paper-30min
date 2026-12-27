---
id: TASK-41
title: D6 · 停止同工程任一会话或翻译不干扰其他任务
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T06:38:03Z'
updated_date: '2026-12-27T06:56:41Z'
field_updated_at:
  status: '2026-12-27T06:50:08.146Z'
  assignee: '2026-12-27T06:50:08.146Z'
  content: '2026-12-27T06:56:41.873Z'
labels: []
milestone: m-4
dependencies: []
references:
  - app/tests/desktop-agent-runtime-electron.spec.ts
  - app/tests/translation-electron.spec.ts
  - app/src/main/agent-service.ts
  - app/src/main/translation/run.ts
documentation:
  - doc-7
  - doc-10
  - doc-13
  - doc-17
decisions:
  - decision-10
type: task
ordinal: 25000
workflow_history:
  - at: '2026-12-27T06:38:04Z'
    status: To Do
  - at: '2026-12-27T06:50:08Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-1 已临时验证两条会话和同工程翻译的定向停止。将这些场景纳入常规回归，覆盖准备期与流式回复期间，保留现有停止语义。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 两会话和翻译同时运行时，分别停止任一会话或翻译，目标不再发新请求，其他两项能继续并完成。保留已收片段和合规在途译文，清除未执行补充。
- [ ] #2 两会话均在准备时单独停止其一，被停止方不发送，另一方正常回复。关闭工程时的整体退出仍按原规则处理。
- [ ] #3 受控服务与 Windows Electron 分别核对每项任务的请求数、终态和重开后的内容。保留 TASK-23 既有有效断言和环境跳过边界，无需真实付费服务。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 test/task-41-stop 分支用回环服务区分两个会话和同一工程翻译。Windows Electron 对照三种停止目标、准备时停止、重开后的请求与落盘内容。
<!-- SECTION:PLAN:END -->
