---
type: Groma Flow
title: 向 Agent 提问并停止回复
groma:
  id: ask-agent
---

展示一轮流式对话。Pi 维护会话，主进程转发会话更新。停止时只处理选中的会话，已收到的片段保留，待执行的补充消息清空。

## Steps

| From | To | Action |
| --- | --- | --- |
| [论文读者](../actors/reader.md "reader") | [Agent 对话面板](../systems/paper-30min/containers/paper-30min-app/components/agentpanel.md "agentpanel") | 在当前会话发送问题。 |
| [Agent 对话面板](../systems/paper-30min/containers/paper-30min-app/components/agentpanel.md "agentpanel") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 提交工程目录、会话编号和问题。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 经 agent:command 发出请求。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 转交会话命令。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [Pi 会话与流式回复](../systems/paper-30min/containers/project-runtime/components/agent-service.md "agent-service") | 找到目标会话并准备输入。 |
| [Pi 会话与流式回复](../systems/paper-30min/containers/project-runtime/components/agent-service.md "agent-service") | [模型配置快照](../systems/paper-30min/containers/project-runtime/components/model-config.md "model-config") | 为本轮回复选择模型配置。 |
| [Pi 会话与流式回复](../systems/paper-30min/containers/project-runtime/components/agent-service.md "agent-service") | [Agent 工具](../systems/paper-30min/containers/project-runtime/components/agent-tools.md "agent-tools") | 装配允许使用的工具，本轮未必调用。 |
| [Pi 会话与流式回复](../systems/paper-30min/containers/project-runtime/components/agent-service.md "agent-service") | [配置的模型服务](../externals/model-api.md "model-api") | 通过 Pi 发出模型请求并接收流式回答。 |
| [Pi 会话与流式回复](../systems/paper-30min/containers/project-runtime/components/agent-service.md "agent-service") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 生成会话更新。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 通过消息端口回传更新。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 推送 agent:changed 事件。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [Agent 对话面板](../systems/paper-30min/containers/paper-30min-app/components/agentpanel.md "agentpanel") | 将更新交给会话面板显示。 |
| [论文读者](../actors/reader.md "reader") | [Agent 对话面板](../systems/paper-30min/containers/paper-30min-app/components/agentpanel.md "agentpanel") | 点击停止回复。 |
| [Agent 对话面板](../systems/paper-30min/containers/paper-30min-app/components/agentpanel.md "agentpanel") | [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 提交指向该工程和会话的 stop 命令。 |
| [窗口预加载接口](../systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md "desktop-bridge") | [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | 经会话通道发送。 |
| [窗口与消息路由](../systems/paper-30min/containers/electron-host/components/main-main.md "main-main") | [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | 转交停止请求。 |
| [工程消息分发](../systems/paper-30min/containers/project-runtime/components/worker.md "worker") | [Pi 会话与流式回复](../systems/paper-30min/containers/project-runtime/components/agent-service.md "agent-service") | 取消指定会话并等待本轮结束，翻译任务继续运行。 |
