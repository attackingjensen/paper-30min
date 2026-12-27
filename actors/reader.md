---
type: C4 Actor
title: 论文读者
status: stable
groma:
  id: reader
description: 导入和精读论文，对照原文并整理笔记。
---

打开单篇论文工程，阅读正文、核查原页、提问并记录笔记。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [论文读者](reader.md "reader") | [arXiv 导入窗口](../systems/paper-30min/containers/paper-30min-app/components/arxivprojectdialog.md "arxivprojectdialog") | 提交论文编号 | UI |
| [论文读者](reader.md "reader") | [PDF 解析进度](../systems/paper-30min/containers/paper-30min-app/components/pdftaskstatus.md "pdftaskstatus") | 继续解析 | UI |
| [论文读者](reader.md "reader") | [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | 阅读与选择正文 | UI |
| [论文读者](reader.md "reader") | [原文修正页](../systems/paper-30min/containers/paper-30min-app/components/correctionhost.md "correctionhost") | 确认原文修正 | UI |
| [论文读者](reader.md "reader") | [Agent 对话面板](../systems/paper-30min/containers/paper-30min-app/components/agentpanel.md "agentpanel") | 发送或停止回复 | UI |
| [论文读者](reader.md "reader") | [工作台与页签](../systems/paper-30min/containers/paper-30min-app/components/app.md "app") | 使用论文工作台 | 桌面界面 |
