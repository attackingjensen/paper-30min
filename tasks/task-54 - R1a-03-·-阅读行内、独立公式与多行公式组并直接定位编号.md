---
id: TASK-54
title: R1a-03 · 阅读行内、独立公式与多行公式组并直接定位编号
status: To Do
assignee: []
created_date: '2027-01-02T05:57:15Z'
updated_date: '2027-01-02T06:46:40Z'
field_updated_at:
  content: '2027-01-02T06:46:40.118Z'
labels: []
milestone: m-7
dependencies:
  - TASK-52
references:
  - app/src/renderer/reader/FullReader.tsx
  - app/src/main/arxiv/convert.ts
documentation:
  - doc-15
  - doc-31
  - doc-32
  - doc-33
  - doc-14
decisions:
  - decision-1
  - decision-2
  - decision-5
  - decision-11
type: feature
ordinal: 31000
workflow_history:
  - at: '2027-01-02T05:57:17Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
旧实现为公式定位额外插入段落，排版成功后还显示源码，且难以单独引用多行公式组中的指定行。读者需要完整公式、多行独立编号锚点及不迷路的引用预览跳转。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 两篇真实样本与公式密集样本逐项核对，行内公式、独立公式及多行对齐公式组（每行保留独立 ID 与编号）无遗漏或重复。
- [ ] #2 公式引用支持浮层预览并直接定位目标公式或指定编号行，跳转后支持返回原阅读位置（含 Alt+Left）；无额外编号段落、空白占位或成功时重复源码。
- [ ] #3 渲染失败保留可读来源或原文入口，不使后文消失；覆盖无编号公式与多行对齐。
<!-- AC:END -->
