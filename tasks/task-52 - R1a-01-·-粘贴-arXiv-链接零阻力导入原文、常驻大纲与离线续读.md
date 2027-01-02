---
id: TASK-52
title: R1a-01 · 粘贴 arXiv 链接零阻力导入原文、常驻大纲与离线续读
status: To Do
assignee: []
created_date: '2027-01-02T05:56:34Z'
updated_date: '2027-01-02T06:47:15Z'
field_updated_at:
  content: '2027-01-02T06:47:15.832Z'
labels: []
milestone: m-7
dependencies:
  - TASK-59
references:
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/ArxivProjectDialog.tsx
  - app/src/main/arxiv/import.ts
  - app/src/main/main.ts
documentation:
  - doc-15
  - doc-31
  - doc-32
  - doc-33
  - doc-14
  - doc-1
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
读者粘贴一篇论文链接后应能直接开始阅读，不必先手填工程名或反复点下拉菜单找目录。以 formatVersion 3 单份当前正文与确定性块 ID 贯通桌面阅读主路径，同时补齐文内查找并修复本地图片协议无缓存重复跨进程读写。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Windows 客户端粘贴真实 arXiv 链接或编号即可自动按论文标题或 ID 命名导入并进入可选中复制的正文，标题、作者、摘要、章节与自然段顺序对照原文正确，左栏常驻可收起大纲可高亮当前节并点击跳转。
- [ ] #2 以 formatVersion: 3 本地保留原始 HTML 和可用资源，内容块使用确定性 ID（来源元素 ID 或稳定哈希），离线重开可恢复阅读位置，无模型调用、候选发布或版本选择。
- [ ] #3 内置文内查找（Ctrl+F 匹配计数、上下跳转、高亮与 Esc 关闭）及防误断英文分句（Fig. 1、Eq. (3)、et al.、小数等不误断且不改变排版），真实样本对照结果可查。
- [ ] #4 不可用的 HTML 给出原因和直接打开 PDF 原件入口，不自动上传；验证旧 v1/v2 工程未被覆盖，且本地资源加载不再因 no-store 反复跨进程全字节读写。
<!-- AC:END -->
