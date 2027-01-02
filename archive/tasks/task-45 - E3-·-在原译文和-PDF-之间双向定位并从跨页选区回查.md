---
id: TASK-45
title: E3 · 在原译文和 PDF 之间双向定位并从跨页选区回查
status: In Progress
assignee: []
created_date: '2027-01-01T13:33:03Z'
updated_date: '2027-01-02T05:53:59Z'
field_updated_at:
  status: '2027-01-02T01:50:11.847Z'
  content: '2027-01-02T05:53:59.507Z'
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
  - at: '2027-01-02T02:18:58Z'
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有「定位原页」能打开对应页。读者需要利用 E2 的可靠位置在明确配对的两个视图间往返，遇到多个可能位置时自行选择。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 点击原文或译文按原句定位首个可靠区域并短暂标出相关区域。只有页码时说明仅页级定位，多个目标给候选，无法定位说明原因。普通拖选不触发跳转。
- [x] #2 点击 PDF 唯一可靠区域返回正文，重叠区域列出候选，空白处不猜最近段。可主动执行「在正文中查找」。跨页选区仅在必要片段都对应同一范围时定位，否则保留选区并解释。本地修正与来源差异明确可见。
- [x] #3 点击同步可以关闭。高亮随缩放、旋转、调宽重新对齐，切换目标及时清除。只移动指定视图，旧请求不抢焦点，临时高亮不写入 PDF、批注、正式引用或核验。
- [x] #4 Windows Electron 实测两栏原译文往返、重复区域、跨页成功与拒绝、拖选和旋转，保留目标位置与视觉证据，复核已有同源页级定位及多视图隔离。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
从 origin/main f3f8c5f（#244）在主工作目录创建 feat/task-45-pdf-navigation，开始 E3。

本地实现：只为可见配对绑定双向导航，按正文版本检查目标；依据 E2 的解析区域、文本区域、页码和候选页导航。主动查找逐页检查所有选区矩形。核对 tmp/validation/task-45/evidence/comparison.png 五张视觉证据，包括第 2 页原文、旋转译文、主动回查、跨页成功和拒绝。重复文本只提供已证实的候选页，不虚构同页多个位置。未做 TASK-46 自动跟随。

主会话复验：app 下 npm run build 成功；npx playwright test pdf-mapping pdf-reference-electron workspace-electron desktop-pdf-electron -g "pdf-mapping|desktop-pdf-electron|双栏定位到已显示|自选 PDF 只配对|同源对照保留|PDF 翻页后立即移动" 23/23 通过（Windows Electron 15，映射契约 8）。覆盖拖选、旋转、缩放调宽、关闭同步、重叠选择、跨页保留及同源页级和多视图隔离。截图见 tmp/validation/task-45/evidence/review/。早期零匹配翻页曾失败一次，独立复跑及本次通过。未跑全套，待提交和 PR 合入。

按 decision-11 暂停原 E/F 计划，归档保留记录，未按完成处理。后续按 doc-15 重新评估。已有本地验收记录，未确认合入，R4 按需复用。
<!-- SECTION:NOTES:END -->
