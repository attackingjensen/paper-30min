---
id: TASK-52
title: R1-01 · 从真实 arXiv 链接打开原文并离线续读
status: To Do
assignee: []
created_date: '2027-01-02T05:56:34Z'
labels: []
milestone: m-7
dependencies: []
references:
  - app/src/renderer/reader/FullReader.tsx
  - app/src/main/arxiv/import.ts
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
ordinal: 29000
workflow_history:
  - at: '2027-01-02T05:56:35Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
读者导入一篇论文后应能直接开始阅读。以一份当前文档贯通实际桌面路径，保留现有壳与可复用的下载能力。用新工程验证，不覆盖已有目录。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Windows 客户端从真实链接或编号进入可选中复制的正文，标题、作者、摘要、章节与自然段顺序对照原文正确，大纲可跳转。
- [ ] #2 本地保留原始 HTML 和可用资源，离线重开可续读，无模型调用、候选发布或版本选择。
- [ ] #3 正文块可直接定位，分句不改变排版，Fig. 1、Eq. (3)、et al.、小数等不误断，真实样本对照结果可查。
- [ ] #4 不可用的 HTML 给出原因和 PDF 路径，不自动上传。验证旧工程和用户文件未被覆盖。
<!-- AC:END -->
