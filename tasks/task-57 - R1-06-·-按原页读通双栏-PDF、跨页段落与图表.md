---
id: TASK-57
title: R1-06 · 按原页读通双栏 PDF、跨页段落与图表
status: To Do
assignee: []
created_date: '2027-01-02T05:57:27Z'
labels: []
milestone: m-7
dependencies:
  - TASK-56
references:
  - app/src/renderer/reader/FullReader.tsx
  - app/src/main/parsing/parse-convert.ts
  - app/src/main/parsing/parse-tree.ts
documentation:
  - doc-15
  - doc-31
  - doc-32
  - doc-33
  - doc-18
decisions:
  - decision-1
  - decision-2
  - decision-5
  - decision-11
  - decision-6
type: feature
ordinal: 34000
workflow_history:
  - at: '2027-01-02T05:57:29Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
解析服务返回的块需要按真实论文语义展示。当前转换可能误断缩写、把金额当公式、错配题注或丢失章节层级。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 真实双栏和无 HTML 论文对照原页检查顺序、跨页衔接、页眉页脚、章节与文献。缩写、小数、美元金额及公式正确区分。
- [ ] #2 多面板图、上下题注、表头与跨度、相对路径图片、公式及失败时的原文表示可核对。
- [ ] #3 正文可找到对应原页，坐标不可靠时只给可信范围。无额外核验登记或自动跟随要求。
<!-- AC:END -->
