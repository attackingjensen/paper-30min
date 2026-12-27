---
type: Groma Flow
title: 翻译正文并单独停止
groma:
  id: translate-paper
---

以尚未缓存的译文为例。每个请求使用本次翻译的配置。停止后不再派发下一批，已在途的请求可能计费，已提交的合法译文仍可读。

## Steps

| From | To | Action |
| --- | --- | --- |
| [论文读者](../actors/reader.md "reader") | [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | 选择目标语言。 |
| [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | [译文视图与操作](../systems/paper-30min/containers/paper-30min-app/components/translation-session.md "translation-session") | 判断是否需要读取现有译文或请求生成。 |
| [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 读取译文后，符合启动条件时提交翻译命令。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 发送工程请求。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 转交翻译任务。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | 进入可取消任务的处理路径。 |
| [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | [任务登记与取消](../systems/paper-30min/containers/project-runtime/components/task-registry.md "task-registry") | 登记翻译操作。 |
| [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | [翻译调度与补译](../systems/paper-30min/containers/project-runtime/components/run.md "run") | 按工程、版本和语言启动翻译。 |
| [翻译调度与补译](../systems/paper-30min/containers/project-runtime/components/run.md "run") | [模型配置快照](../systems/paper-30min/containers/project-runtime/components/model-config.md "model-config") | 固定本轮使用的模型和服务配置。 |
| [翻译调度与补译](../systems/paper-30min/containers/project-runtime/components/run.md "run") | [翻译单元执行](../systems/paper-30min/containers/project-runtime/components/task.md "task") | 调度未完成的翻译单元。 |
| [翻译调度与补译](../systems/paper-30min/containers/project-runtime/components/run.md "run") | [翻译模型请求](../systems/paper-30min/containers/project-runtime/components/model-request.md "model-request") | 在生成回调中发送待翻译内容。 |
| [翻译模型请求](../systems/paper-30min/containers/project-runtime/components/model-request.md "model-request") | [配置的模型服务](../externals/model-api.md "model-api") | 请求译文并验证结果。 |
| [翻译调度与补译](../systems/paper-30min/containers/project-runtime/components/run.md "run") | [译文索引与缓存](../systems/paper-30min/containers/project-runtime/components/translation-store.md "translation-store") | 逐单元保存已通过校验的译文。 |
| [论文读者](../actors/reader.md "reader") | [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | 在后续单元仍运行时点击停止翻译。 |
| [正文阅读与导航](../systems/paper-30min/containers/paper-30min-app/components/fullreader.md "fullreader") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 提交带工程和目标语言的 coreTranslationStop。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 发送停止命令。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 转交停止请求。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | 直接分派停止命令。 |
| [正文查询与命令分发](../systems/paper-30min/containers/project-runtime/components/core-commands.md "core-commands") | [翻译调度与补译](../systems/paper-30min/containers/project-runtime/components/run.md "run") | 指定工程和目标语言。 |
| [翻译调度与补译](../systems/paper-30min/containers/project-runtime/components/run.md "run") | [任务登记与取消](../systems/paper-30min/containers/project-runtime/components/task-registry.md "task-registry") | 取消匹配的任务并等待落定，其他会话继续运行。 |
