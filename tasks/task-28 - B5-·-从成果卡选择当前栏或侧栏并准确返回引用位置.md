---
id: TASK-28
title: B5 · 从成果卡选择当前栏或侧栏并准确返回引用位置
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T04:22:14Z'
updated_date: '2026-12-29T16:43:03Z'
field_updated_at:
  status: '2026-12-29T16:43:03.705Z'
  assignee: '2026-12-29T16:01:46.077Z'
  content: '2026-12-29T16:43:03.705Z'
labels: []
milestone: m-2
dependencies:
  - TASK-24
references:
  - app/src/renderer/reader/ReaderResults.tsx
  - app/src/renderer/App.tsx
  - app/src/renderer/MarkdownDocument.tsx
  - app/tests/reader-results-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/236
documentation:
  - doc-9
  - doc-8
  - doc-6
  - doc-14
  - doc-16
decisions:
  - decision-10
modified_files:
  - app/src/main/project-service.ts
  - app/src/renderer/App.tsx
  - app/src/renderer/MarkdownDocument.tsx
  - app/src/renderer/reader/ReaderResults.tsx
  - app/src/renderer/reader/ResultMarks.tsx
  - app/src/renderer/useMarkdownDocuments.ts
  - app/src/renderer/workspace.ts
  - app/src/shared/contracts.ts
  - app/src/shared/markdown-references.ts
  - app/src/shared/results.ts
  - app/tests/reader-results-electron.spec.ts
  - app/tests/result-open-preferences.spec.ts
type: feature
ordinal: 12000
workflow_history:
  - at: '2026-12-27T04:22:17Z'
    status: To Do
  - at: '2026-12-29T16:01:46Z'
    from: To Do
    status: In Progress
  - at: '2026-12-29T16:43:03Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-21、22 已交付单栏草稿一致性与精确往返。双栏中读者还要能决定在哪里打开笔记或精解，同时保留另一侧的阅读和编辑现场。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 成果卡始终可显式选当前栏或侧栏打开。笔记和精解能分别设置本机默认打开位置，未指定时默认当前栏，单次明确选择优先。偏好不随工程搬迁。
- [x] #2 侧开以发起栏为准，按 doc-9 复用已有视图。重复引用能打开指定的那一次，从笔记链接回到匹配的正文语言和范围，非目标视图位置、模式与草稿保持不变。
- [x] #3 打开失败、文件移动、冲突草稿或正文已变时重新核对目标，无法确认明确提示。快速切栏或改换目标后，迟到的打开结果不能抢焦点或跳错页。
- [x] #4 在 Windows Electron 使用格式 2 工程从左右两侧验证偏好、显式选择、重复与失效引用、相交成果和往返，复核 TASK-21、22 已交付行为。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
沿用工作区按发起栏路由，区分本机默认偏好和单次明确选择。用格式 2 工程实测双向定位、重复和失效引用、草稿冲突与迟到读取，复核 TASK-21 与 22。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-21/22 与 B5 的 Windows 生产构建测试 12/12，复现挂住第二次 readMarkdown、期间发布正文会沿用旧定位的问题，已让最终读取与正文、文件变更复核在同一次导航内完成；新增文件移走与迟到回链验证。check:fast、architecture、type-aware、依赖审计、最新 15 项成果/偏好/窗格契约通过。等待最终复核与 PR。

PR #236 已在 feat/task-28-result-panes 推送 4f4338d5291f64f312962ab0f1011499884d7f6d。最终版补主进程在同一请求内核对成果磁盘版本和工程头，移走文件后无需等待 watcher 更新即可拒绝。生产构建、6 项 Windows 核心桌面重测、静态和依赖检查通过，等待独立验证和 Electron CI。

PR #236 head 4f4338d5291f，Windows 和 Ubuntu 远端 Electron CI 均通过，0 未解评审线程，合入 main 为 86ffd7a6ae08，已核对父提交与预期合并树。独立验收 verify_b5 PASS。基准9/9（首个 worker 启动异常后单跑1/1），本次全12/12首轮通过。独立旧配置与工程搬迁补验 parent/head 均通过，确认旧配置默认当前栏、分别设置和单次选择、重启和新 profile 不带偏好。 本机隐藏 Windows Electron、隔离配置与受控数据；没有调用真实外部模型或做安装发布验证。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
成果卡可按笔记和精解分别设置本机默认位置并逐次选择窗格，按发起栏精确复用引用与原译文回链。文件移动、正文变化和迟到请求不会挤掉当前阅读和编辑现场。
<!-- SECTION:FINAL_SUMMARY:END -->
