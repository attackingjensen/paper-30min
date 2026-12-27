---
type: Groma Flow
title: 从 arXiv 导入论文
groma:
  id: import-arxiv
---

这里展示首次 HTML 导入成功的路径。导入过程记录已锁定的版本和已保存的快照。需要改用 PDF 时，另走上传确认流程。

## Steps

| From | To | Action |
| --- | --- | --- |
| [论文读者](../actors/reader.md "reader") | [arXiv 导入窗口](../systems/paper-30min/containers/paper-30min-app/components/arxivprojectdialog.md "arxivprojectdialog") | 填入论文标识，选择工程位置。 |
| [arXiv 导入窗口](../systems/paper-30min/containers/paper-30min-app/components/arxivprojectdialog.md "arxivprojectdialog") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 提交 coreArxivImport 和操作编号。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 通过 project:command 传入请求。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 转交导入命令。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | 识别导入任务并安排执行。 |
| [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | [任务登记与取消](../systems/paper-30min/containers/project-runtime/components/task-registry.md "task-registry") | 先登记操作，使准备阶段也能响应停止。 |
| [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | [工程会话与文件操作](../systems/paper-30min/containers/project-runtime/components/project-service.md "project-service") | 核对请求后进入导入处理。 |
| [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | [arXiv 导入与更新](../systems/paper-30min/containers/project-runtime/components/import.md "import") | 创建工程并解析要导入的论文版本。 |
| [arXiv 导入与更新](../systems/paper-30min/containers/project-runtime/components/import.md "import") | [arXiv 版本和来源快照](../systems/paper-30min/containers/project-runtime/components/arxiv-snapshot.md "arxiv-snapshot") | 按确定的版本获取并保留来源。 |
| [arXiv 版本和来源快照](../systems/paper-30min/containers/project-runtime/components/arxiv-snapshot.md "arxiv-snapshot") | [arXiv](../externals/arxiv-org.md "arxiv-org") | 下载所需的论文页面和关联资源。 |
| [arXiv 导入与更新](../systems/paper-30min/containers/project-runtime/components/import.md "import") | [arXiv 正文转换](../systems/paper-30min/containers/project-runtime/components/convert.md "convert") | 用已保存的快照构建正文树。 |
| [arXiv 正文转换](../systems/paper-30min/containers/project-runtime/components/convert.md "convert") | [正文版本发布](../systems/paper-30min/containers/project-runtime/components/revision-publication.md "revision-publication") | 提交转换结果及其来源标识。 |
| [正文版本发布](../systems/paper-30min/containers/project-runtime/components/revision-publication.md "revision-publication") | [本地工程与版本存储](../systems/paper-30min/containers/project-runtime/components/project-core.md "project-core") | 保存初始正文版本并更新当前版本。 |
