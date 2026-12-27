---
id: TASK-22
title: A2 · 从任一引用精确往返原文或译文并说明失效原因
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T02:21:57Z'
updated_date: '2026-12-27T03:41:27Z'
field_updated_at:
  status: '2026-12-27T03:32:34.686Z'
  assignee: '2026-12-27T03:32:34.686Z'
  content: '2026-12-27T03:41:27.418Z'
labels: []
milestone: m-1
dependencies: []
references:
  - app/src/main/results/queries.ts
  - app/src/main/results/cards.ts
  - app/src/renderer/reader/ReaderResults.tsx
  - app/src/renderer/MarkdownDocument.tsx
  - app/tests/reader-electron.spec.ts
documentation:
  - doc-3
  - doc-6
  - doc-7
  - doc-8
decisions:
  - decision-10
type: enhancement
ordinal: 6000
workflow_history:
  - at: '2026-12-27T02:21:59Z'
    status: To Do
  - at: '2026-12-27T03:32:34Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-4 盘点确认 reader-electron 已覆盖长文原文引用和打开第二处链接。当前范围跳转只取首句，实际查询未传入退役记录。读者需要知道具体引用的是哪一段、还有哪些成果指向这里，以及原文或翻译变化后为何无法再定位。复用既有链接和批注，在单窗格即可验收。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 原文和译文的跨句、跨段与句内引用均可从指定 Markdown 链接回到对应语言和范围。仅在原视图标精确范围，另一语言按原句提示，相交标记可查看全部关联成果。
- [ ] #2 能从卡片打开同文件中的指定一次引用，包括行内与引用式链接。内容变动先复核该次位置，无法确认时明确提示，不跳到相似文字或相邻位置。
- [ ] #3 仅移动且证据吻合时仍可定位。错误论文、无效链接、原文修改、目标删除和译文变化给出对应原因，保留可复核的摘录。单个失效项不影响其他有效引用。
- [ ] #4 在同一格式 2 工程用 Windows Electron 串联批注创建与编辑、重复和相交引用、原译文往返及修订后诊断，保留宽窄窗证据。删除原生批注不删除笔记成果。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先核对格式 2、稳定锚点和 Markdown 位置证据。独立工作树实现精确范围、指定链接复核与失效诊断。再用同一工程跑 Windows Electron 宽窄窗往返，复核差异后提交一个 PR。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
从 origin/main 53a6503 新建 feat/task-22-citation-navigation。Windows Electron 在原版同一工程中创建、编辑、删除批注和打开引用式第二处成功，返回后未标出跨段三个实际片段。新用例将这组操作与原译文切换、相交标记和修订诊断串联。
<!-- SECTION:NOTES:END -->
