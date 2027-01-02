---
id: TASK-45
title: E3 · 在原译文和 PDF 之间双向定位并从跨页选区回查
status: In Progress
assignee: []
created_date: '2027-01-01T13:33:03Z'
updated_date: '2027-01-02T01:50:11Z'
field_updated_at:
  status: '2027-01-02T01:50:11.847Z'
  content: '2027-01-02T01:50:11.848Z'
labels: []
milestone: m-5
dependencies:
  - TASK-44
references:
  - app/src/renderer/workspace.ts
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/PdfReader.tsx
  - app/tests/workspace-electron.spec.ts
documentation:
  - doc-6
  - doc-9
  - doc-11
  - doc-14
decisions:
  - decision-10
type: feature
ordinal: 29000
workflow_history:
  - at: '2027-01-01T13:33:09Z'
    status: To Do
  - at: '2027-01-02T01:50:11Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有「定位原页」能打开对应页。读者需要利用 E2 的可靠位置在明确配对的两个视图间往返，遇到多个可能位置时自行选择。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 点击原文或译文按原句定位首个可靠区域并短暂标出相关区域。只有页码时说明仅页级定位，多个目标给候选，无法定位说明原因。普通拖选不触发跳转。
- [ ] #2 点击 PDF 唯一可靠区域返回正文，重叠区域列出候选，空白处不猜最近段。可主动执行「在正文中查找」。跨页选区仅在必要片段都对应同一范围时定位，否则保留选区并解释。本地修正与来源差异明确可见。
- [ ] #3 点击同步可以关闭。高亮随缩放、旋转、调宽重新对齐，切换目标及时清除。只移动指定视图，旧请求不抢焦点，临时高亮不写入 PDF、批注、正式引用或核验。
- [ ] #4 Windows Electron 实测两栏原译文往返、重复区域、跨页成功与拒绝、拖选和旋转，保留目标位置与视觉证据，复核已有同源页级定位及多视图隔离。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
从 origin/main f3f8c5f（#244）在主工作目录创建 feat/task-45-pdf-navigation，开始 E3。
<!-- SECTION:NOTES:END -->
