---
id: TASK-46
title: E4 · 正文带动原页跟随，手动翻页时暂停并按视图恢复
status: To Do
assignee: []
created_date: '2027-01-01T13:33:12Z'
updated_date: '2027-01-02T05:54:03Z'
field_updated_at:
  content: '2027-01-02T05:54:03.795Z'
labels: []
milestone: m-5
dependencies:
  - TASK-45
references:
  - app/src/renderer/workspace.ts
  - app/src/renderer/PdfReader.tsx
  - app/src/renderer/reader/FullReader.tsx
  - app/tests/desktop-pdf-electron.spec.ts
documentation:
  - doc-6
  - doc-9
  - doc-11
  - doc-13
  - doc-14
decisions:
  - decision-10
type: feature
ordinal: 30000
workflow_history:
  - at: '2027-01-01T13:33:18Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
读者希望连续阅读时原页随正文移动，也需要临时翻看其他页。沿用 E3 的配对、定位精度和高亮，保证多视图切换时互不干扰。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 自动跟随与点击同步可独立开关。仅从正文到 PDF 自动跟随，锚点稳定、目标可靠且满足副本确认条件才滚动。目标已可见时只更新高亮。
- [ ] #2 手动浏览 PDF 暂停跟随，点击正文或选择「继续跟随」可恢复。反向回查不会来回滚动，零匹配或失效目标不得自动跟随。
- [ ] #3 各视图配对分别记住开关和暂停状态。切换语言、页签、目标、本地版本或 PDF 后重新核对有效性，迟到定位不能作用到新组合。
- [ ] #4 在 Windows Electron 核对快速滚动、暂停恢复、反查、低匹配确认、双实例切换与关闭，记录滚动与焦点结果。手动核对原文、译文和无映射样本的实际交互。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
按 decision-11 暂停原 E/F 计划，归档保留记录，未按完成处理。后续按 doc-15 重新评估。
<!-- SECTION:NOTES:END -->
