---
type: Groma Flow
title: 确认上传并解析 PDF
groma:
  id: parse-pdf
---

从已有 PDF 原件快照开始。这里展示首次确认并成功发布的路径。拒绝确认不上传。恢复时先核对已有任务和解析快照，避免重复提交。

## Steps

| From | To | Action |
| --- | --- | --- |
| [论文读者](../actors/reader.md "reader") | [工作台与页签](../systems/paper-30min/containers/paper-30min-app/components/app.md "app") | 从工程发起 PDF 解析。 |
| [工作台与页签](../systems/paper-30min/containers/paper-30min-app/components/app.md "app") | [PDF 解析进度](../systems/paper-30min/containers/paper-30min-app/components/pdftaskstatus.md "pdftaskstatus") | 调用 runPdfImport 构造首次解析请求。 |
| [PDF 解析进度](../systems/paper-30min/containers/paper-30min-app/components/pdftaskstatus.md "pdftaskstatus") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 提交 corePdfImport、来源快照和操作编号。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 通过工程命令通道发送。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 转发任务，按需提供解析配置。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | 分派 PDF 导入任务。 |
| [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | [任务登记与取消](../systems/paper-30min/containers/project-runtime/components/task-registry.md "task-registry") | 登记任务并提供可停止的信号。 |
| [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | [PDF 导入与恢复](../systems/paper-30min/containers/project-runtime/components/pdf-import.md "pdf-import") | 进入导入流程。 |
| [PDF 导入与恢复](../systems/paper-30min/containers/project-runtime/components/pdf-import.md "pdf-import") | [云端解析任务](../systems/paper-30min/containers/project-runtime/components/baidu-task.md "baidu-task") | 读取原件，核对已有任务，准备确认信息。 |
| [云端解析任务](../systems/paper-30min/containers/project-runtime/components/baidu-task.md "baidu-task") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 调用确认回调，等待用户答复。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 发送带操作编号和确认编号的请求。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 推送 pdf:uploadConfirm。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [工作台与页签](../systems/paper-30min/containers/paper-30min-app/components/app.md "app") | 展示待上传内容，等待读者决定。 |
| [工作台与页签](../systems/paper-30min/containers/paper-30min-app/components/app.md "app") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 读者确认后回传选择。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 经 pdf:uploadConfirmReply 返回答复。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 转交答复，核对两个编号及确认值。 |
| [云端解析任务](../systems/paper-30min/containers/project-runtime/components/baidu-task.md "baidu-task") | [百度 PDF 解析服务](../externals/pdf-cloud.md "pdf-cloud") | 确认有效后提交，保存任务号，查询进度并下载结果。 |
| [PDF 导入与恢复](../systems/paper-30min/containers/project-runtime/components/pdf-import.md "pdf-import") | [解析快照与正文转换](../systems/paper-30min/containers/project-runtime/components/parse-snapshot.md "parse-snapshot") | 整理解析快照，再按页转换为结构化正文。 |
| [解析快照与正文转换](../systems/paper-30min/containers/project-runtime/components/parse-snapshot.md "parse-snapshot") | [正文版本发布](../systems/paper-30min/containers/project-runtime/components/revision-publication.md "revision-publication") | 发布转换后的初始正文。 |
| [正文版本发布](../systems/paper-30min/containers/project-runtime/components/revision-publication.md "revision-publication") | [本地工程与版本存储](../systems/paper-30min/containers/project-runtime/components/project-core.md "project-core") | 核对基线并推进当前版本。 |
