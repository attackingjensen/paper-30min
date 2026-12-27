---
type: C4 Component
title: 工程消息分发
status: stable
groma:
  id: worker
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/worker.ts
description: 接收主进程消息，分派普通工程操作、核心命令与会话请求。
---

长任务按需取回模型或解析设置。上传确认须同时匹配操作和确认编号。收到退出请求后拒绝新工作，停止任务和会话，等待工程服务关闭。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/worker.ts](../../../../../../app/src/main/worker.ts) | [app/src/main/project-service.ts](../../../../../../app/src/main/project-service.ts) | 分派工程操作 | ProjectService.dispatch |
| [app/src/main/worker.ts](../../../../../../app/src/main/worker.ts) | [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | 分派核心请求 | runCoreRequest |
| [app/src/main/worker.ts](../../../../../../app/src/main/worker.ts) | [app/src/main/agent-service.ts](../../../../../../app/src/main/agent-service.ts) | 分派会话操作 | AgentService.dispatch |
| [app/src/main/worker.ts](../../../../../../app/src/main/worker.ts) | [app/src/main/main.ts](../../../../../../app/src/main/main.ts) | 请求配置或推送事件 | parentPort.postMessage |
