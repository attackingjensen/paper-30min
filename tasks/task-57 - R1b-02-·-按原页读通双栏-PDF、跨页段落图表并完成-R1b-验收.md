---
id: TASK-57
title: R1b-02 · 按原页读通双栏 PDF、跨页段落图表并完成 R1b 验收
status: To Do
assignee: []
created_date: '2027-01-02T05:57:27Z'
updated_date: '2027-01-02T06:46:57Z'
field_updated_at:
  content: '2027-01-02T06:46:57.795Z'
labels: []
milestone: m-12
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
解析服务返回的块需要按真实论文语义还原，并在确定性块 ID 下支持离线重转。结合双栏和无 arXiv HTML 真实 PDF 完成桌面实测验收。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 真实双栏和无 HTML 论文对照原页检查阅读顺序、跨页衔接、页眉页脚、章节层级、定理/列表与文献；缩写、小数、美元金额及公式正确区分。
- [ ] #2 多面板图、上下题注、表头与跨度、相对路径图片、公式及失败时的原文表示可核对，内容块采用确定性标识以支持离线重转。
- [ ] #3 正文可找到对应原页，坐标不可靠时只给可信范围；无额外核验登记或自动跟随要求。
- [ ] #4 记录真实 PDF 样本的打开、滚动、原页定位、离线重开与资源占用证据，给出 R1b 通过或阻塞结论。
<!-- AC:END -->
