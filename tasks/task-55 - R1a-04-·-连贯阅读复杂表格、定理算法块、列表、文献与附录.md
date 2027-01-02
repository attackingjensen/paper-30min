---
id: TASK-55
title: R1a-04 · 连贯阅读复杂表格、定理算法块、列表、文献与附录
status: To Do
assignee: []
created_date: '2027-01-02T05:57:19Z'
updated_date: '2027-01-02T06:46:44Z'
field_updated_at:
  content: '2027-01-02T06:46:44.433Z'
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
ordinal: 32000
workflow_history:
  - at: '2027-01-02T05:57:21Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
保留现有表格转换的有效部分并补齐表头/数据区分与学术定理算法容器块，确保数据、结构与参考文献可直接预览核对，不再向单元格塞入任务控件。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 按来源逐表核对首篇 27 张数据表与第二篇复杂表，明确区分表头与数据格，保留合并跨度、行内公式/格式、题注和窄窗完整查看；表格格内无任务按钮。
- [ ] #2 定理、引理、定义、证明与算法容器块，以及列表层级、代码、脚注、参考文献和附录顺序可核对；文献引用支持浮层预览与跳转返回，未解析时明确保留原始标记。
- [ ] #3 无法结构化的内容采用安全静态展示或回到来源入口，不静默丢失。
<!-- AC:END -->
