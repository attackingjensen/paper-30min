---
id: TASK-53
title: R1a-02 · 完整阅读单图、多面板子图、灯箱放大与引用预览
status: To Do
assignee: []
created_date: '2027-01-02T05:57:11Z'
updated_date: '2027-01-02T06:46:35Z'
field_updated_at:
  content: '2027-01-02T06:46:35.261Z'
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
ordinal: 30000
workflow_history:
  - at: '2027-01-02T05:57:13Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
两篇真实论文的组合图已下载却因降级消毒丢失，且 20 面板大图在正文中难以看清细节。图组、子图与题注应保留语义、网格顺序与独立标识，并提供放大查看及引用预览返回。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 2612.46242v1 两组各 20 张子图和 2609.10522v1 两张子图按原顺序/网格、子图独立 ID 与对应题注在阅读正文完整可见，离线可复看。
- [ ] #2 点击单图或子图支持灯箱放大、缩放平移与核对题注；文中图表引用支持浮层预览、点击跳到对应图或子图，并提供返回跳转前位置（含 Alt+Left）。
- [ ] #3 检查 SVG、资源缺失与不支持的组合，安全展示或提供明确原文定位，不执行来源脚本，不静默丢图。
<!-- AC:END -->
