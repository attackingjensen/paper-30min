---
type: C4 Component
title: Pi 会话与流式回复
status: stable
groma:
  id: agent-service
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/agent-service.ts
      symbol: AgentService
    - scanner: typescript
      file: app/src/main/chat-materials.ts
  technology: Pi SDK
description: 按工程和会话处理提问、补充、流式更新与停止。
---

新一轮请求准备输入和工具后交给 Pi。停止仅作用于指定会话，清理排队消息并保留已收到的片段。会话历史与翻译任务分开管理。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/agent-service.ts](../../../../../../app/src/main/agent-service.ts) | [app/src/main/model-config.ts](../../../../../../app/src/main/model-config.ts) | 固定本轮模型 | modelSnapshot |
| [app/src/main/agent-service.ts](../../../../../../app/src/main/agent-service.ts) | [app/src/main/agent-tools.ts](../../../../../../app/src/main/agent-tools.ts) | 装配工程工具 | Pi SDK |
| [Pi 会话与流式回复](agent-service.md "agent-service") | [配置的模型服务](../../../../../externals/model-api.md "model-api") | 请求流式回复 | Pi SDK |
| [app/src/main/agent-service.ts](../../../../../../app/src/main/agent-service.ts) | [app/src/main/worker.ts](../../../../../../app/src/main/worker.ts) | 回传会话变化 | ChatUpdate |
| [app/src/main/agent-service.ts](../../../../../../app/src/main/agent-service.ts) | [app/src/main/product-skills.ts](../../../../../../app/src/main/product-skills.ts) | 读取或保存技能 | ProductSkills |
