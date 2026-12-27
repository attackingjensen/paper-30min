---
id: TASK-33
title: C3 · 读者按实际对照范围登记并复查 PDF 核验
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:25Z'
updated_date: '2026-12-27T07:43:43Z'
field_updated_at:
  status: '2026-12-27T07:43:43.980Z'
  assignee: '2026-12-27T06:57:50.626Z'
  content: '2026-12-27T07:43:43.980Z'
labels: []
milestone: m-3
dependencies: []
references:
  - app/src/main/pdf/verification.ts
  - app/src/renderer/reader/SourcePanel.tsx
  - app/tests/pdf-verification.spec.ts
  - app/tests/reader-source-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/226
documentation:
  - doc-3
  - doc-5
  - doc-6
  - doc-13
  - doc-16
decisions:
  - decision-10
modified_files:
  - |-
    app/src/main/core-commands.ts
    app/src/main/pdf/verification.ts
    app/src/main/project-core.ts
    app/src/renderer/reader/FullReader.tsx
    app/src/renderer/reader/ReaderVerification.tsx
    app/src/renderer/reader/SourcePanel.tsx
    app/src/shared/contracts.ts
    app/src/shared/verification.ts
    app/tests/pdf-core-commands.spec.ts
    app/tests/pdf-import-electron.spec.ts
    app/tests/pdf-verification.spec.ts
type: feature
ordinal: 17000
workflow_history:
  - at: '2026-12-27T06:37:26Z'
    status: To Do
  - at: '2026-12-27T06:57:50Z'
    from: To Do
    status: In Progress
  - at: '2026-12-27T07:43:43Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
当前能展示核验记录，底层已有读者确认与 Agent 证据校验。读者需要自行标记真正对照过的范围并看懂后续变更。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 可从正文选择可核验范围，预览来源身份、版本、页与覆盖内容，明确确认才登记为读者核验。仅有页码不得宣称精确区域，取消、无来源或版本已变不写记录。
- [x] #2 重开能复查操作者与范围。同源未改或仅移动保留，修改提示重验，换源标明历史，删除、拆分、合并保留失效原因，后增内容不继承。
- [x] #3 核验失败或损坏提供诊断与重试，不误报无记录或全文已核验。普通阅读、讨论和翻译不受门槛限制。
- [x] #4 在 Windows Electron 验证确认、取消、基线竞争、修订后重开，核对界面和持久记录。Agent 不能借读者入口绕过证据校验。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 feat/task-33-reader-check 分支复用主进程的核验范围解析。读者先查看来源、实际范围和页级限制，再按预览确认。验证旧基线拒绝、阅读与 Agent 入口隔离、重开与修订后范围。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
f22bae1 增加核验预览查询，主进程按原文锚点和来源页级信息复算，在工程写锁内重新检查版本及 PDF。原版针对新查询失败；修改后 npm run typecheck 及 pdf-core-commands、pdf-verification、pdf-reparse、revision-publication 合计 61 项通过。

Windows 选取原文 page 的 [6,10) 区间，实测页级说明、取消不写、确认、重开与修改后重验提示。审查发现混有越界页的核验可能漏算必查页。先用有效页加第 99 页复现，再将页码校验放入预览与登记共用流程，任一无效均拒绝。版本过期由主进程类型区分，界面无需判断中文报错。修复后 62 项非桌面通过。

提交 a9139aa，main 1d4f8c2。静态检查、架构、类型感知 lint、构建和 CI 双平台通过（actions/runs/52074918708）。独立树比较 a9b5863 与 PR，Windows 单 worker 跑 pdf-import-electron 及 reader-source-electron 的确认、取消、旧基线竞争、重开、损坏、诊断定位和原页定位等 6 项通过，非桌面 pdf-core-commands、pdf-verification、pdf-reparse、revision-publication 62 项通过。合并前再与 #225 组合验证 9 项全过。仅原文精确选区可登记，页面仅作页级参考。移动、换源、拆分、删除与新增不继承由非桌面覆盖，未逐种重跑桌面。受控服务，无付费请求。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
读者可对原文选区预览并确认 PDF 核验，重开复查原范围和修订影响。损坏记录提供诊断和重试，读者入口拒绝 Agent 身份。已独立验证并随 #226 合入 main。
<!-- SECTION:FINAL_SUMMARY:END -->
