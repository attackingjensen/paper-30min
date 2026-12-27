---
type: Groma Flow
title: 打开工程并阅读正文
groma:
  id: open-paper
---

以已有正文的工程为例。工作台先恢复工程和页签，阅读页再按当前版本读取文档。查询本身不会启动模型。

## Steps

| From | To | Action |
| --- | --- | --- |
| [论文读者](../actors/reader.md "reader") | [工作台与页签](../systems/paper-30min/containers/paper-30min-app/components/app.md "app") | 选择本地论文工程，打开正文页签。 |
| [工作台与页签](../systems/paper-30min/containers/paper-30min-app/components/app.md "app") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 以工程目录发出 open 命令。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 通过 project:command 提交打开请求。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 转发带请求编号的工程命令。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [工程会话与文件操作](../systems/paper-30min/containers/project-runtime/components/project-service.md "project-service") | 读取工程清单，恢复工作区信息并返回结果。 |
| [工作台与页签](../systems/paper-30min/containers/paper-30min-app/components/app.md "app") | [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | 为选中的论文挂载阅读页。 |
| [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 先查询 coreOpen，再按当前版本读取文档、来源与版本上下文。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 通过 project:query 发送只读请求。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 将查询交给工程进程。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | 按核心查询类型分派。 |
| [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | [本地工程与版本存储](../systems/paper-30min/containers/project-runtime/components/project-core.md "project-core") | 读取指定版本的正文树，经原通道返回。 |
| [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | [阅读投影与选区](../systems/paper-30min/containers/paper-30min-app/components/projection.md "projection") | 把正文树转换为按阅读顺序排列的段落、句子和定位信息。 |
