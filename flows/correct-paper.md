---
type: Groma Flow
title: 预览并发布原文修正
groma:
  id: correct-paper
---

预览和发布相互独立。读者先检查修正影响，再提交。提交阶段按基线重新应用修正，遇到冲突保留输入。

## Steps

| From | To | Action |
| --- | --- | --- |
| [论文读者](../actors/reader.md "reader") | [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | 在阅读工具栏选择修正原文。 |
| [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | [原文修正页](../systems/paper-30min/containers/paper-30min-app/components/correctionhost.md "correctionhost") | 进入独立修正页并保留阅读位置。 |
| [原文修正页](../systems/paper-30min/containers/paper-30min-app/components/correctionhost.md "correctionhost") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 用 coreCorrectionPreview 查询修正对正文和引用的影响。 |
| [论文读者](../actors/reader.md "reader") | [原文修正页](../systems/paper-30min/containers/paper-30min-app/components/correctionhost.md "correctionhost") | 查看预览后确认发布。 |
| [原文修正页](../systems/paper-30min/containers/paper-30min-app/components/correctionhost.md "correctionhost") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 提交 coreCorrectionPublish，携带基线和修正内容。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 通过工程命令通道发送。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 转交发布请求。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | 分派版本变更命令。 |
| [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | [原文修正与预览](../systems/paper-30min/containers/project-runtime/components/main-document-correction.md "main-document-correction") | 按原始版本重新计算修正后的文档与变更。 |
| [原文修正与预览](../systems/paper-30min/containers/project-runtime/components/main-document-correction.md "main-document-correction") | [正文版本发布](../systems/paper-30min/containers/project-runtime/components/revision-publication.md "revision-publication") | 把新正文和基线交给统一发布入口。 |
| [正文版本发布](../systems/paper-30min/containers/project-runtime/components/revision-publication.md "revision-publication") | [本地工程与版本存储](../systems/paper-30min/containers/project-runtime/components/project-core.md "project-core") | 调用 commitRevision 并传入版本迁移回调。 |
| [本地工程与版本存储](../systems/paper-30min/containers/project-runtime/components/project-core.md "project-core") | [工程写入权](../systems/paper-30min/containers/project-runtime/components/project-writer.md "project-writer") | 在工程写入锁内检查版本并提交。 |
| [正文版本发布](../systems/paper-30min/containers/project-runtime/components/revision-publication.md "revision-publication") | [原页核验记录](../systems/paper-30min/containers/project-runtime/components/pdf-verification.md "pdf-verification") | 在迁移回调中核对原页证据。 |
| [正文版本发布](../systems/paper-30min/containers/project-runtime/components/revision-publication.md "revision-publication") | [译文索引与缓存](../systems/paper-30min/containers/project-runtime/components/translation-store.md "translation-store") | 继承仍有效的译文。 |
| [正文版本发布](../systems/paper-30min/containers/project-runtime/components/revision-publication.md "revision-publication") | [批注存储与迁移](../systems/paper-30min/containers/project-runtime/components/annotations-store.md "annotations-store") | 迁移可定位的批注。 |
