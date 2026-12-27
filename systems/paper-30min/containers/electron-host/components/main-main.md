---
type: C4 Component
title: 窗口与消息路由
status: stable
groma:
  id: main-main
  parent: electron-host
  code:
    - scanner: typescript
      file: app/src/main/main.ts
    - scanner: typescript
      file: app/src/main/arxiv/fixture-command.ts
description: 创建隔离窗口和工程进程，分发 IPC 请求与订阅事件。
---

窗口请求经对应的 IPC 通道到达。转发时用请求编号匹配回复。会话和工程变更另行推送，PDF 上传确认还要匹配操作身份。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/main.ts](../../../../../../app/src/main/main.ts) | [app/src/main/worker.ts](../../../../../../app/src/main/worker.ts) | 转交工程请求 | utilityProcess.postMessage |
| [app/src/main/main.ts](../../../../../../app/src/main/main.ts) | [app/src/main/agent-settings.ts](../../../../../../app/src/main/agent-settings.ts) | 读取服务配置 | safeStorage |
| [app/src/main/main.ts](../../../../../../app/src/main/main.ts) | [app/src/main/project-watcher.ts](../../../../../../app/src/main/project-watcher.ts) | 订阅工程变化 | watchProject |
| [app/src/main/main.ts](../../../../../../app/src/main/main.ts) | [窗口预加载接口](../../paper-30min-app/components/desktop-bridge.md "desktop-bridge") | 推送窗口事件 | Electron IPC |
