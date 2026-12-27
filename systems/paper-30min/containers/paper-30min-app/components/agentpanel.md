---
type: C4 Component
title: Agent 对话面板
status: stable
groma:
  id: agentpanel
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/AgentPanel.tsx
    - scanner: typescript
      file: app/src/renderer/AgentPanel.tsx
      symbol: AgentPanel
    - scanner: react
      file: app/src/renderer/AgentMessage.tsx
    - scanner: typescript
      file: app/src/renderer/AgentMessage.tsx
      symbol: AgentMessage
    - scanner: react
      file: app/src/renderer/AgentReferences.tsx
    - scanner: typescript
      file: app/src/renderer/AgentReferences.tsx
      symbol: AgentReferences
    - scanner: typescript
      file: app/src/renderer/session-drafts.ts
      symbol: SessionDrafts
description: 按工程和会话保留输入，展示流式回复、补充消息和引用。
---

用户发送后可继续排队补充，也可停止当前会话。面板订阅会话更新，遇到历史缺口时重新读取，切换会话时保留各自草稿。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/AgentPanel.tsx](../../../../../../app/src/renderer/AgentPanel.tsx) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 提交会话操作 | window.desktop.agent |
| [app/src/renderer/AgentPanel.tsx](../../../../../../app/src/renderer/AgentPanel.tsx) | [app/src/shared/chat-updates.ts](../../../../../../app/src/shared/chat-updates.ts) | 合并会话更新 | mergeChatUpdate |
