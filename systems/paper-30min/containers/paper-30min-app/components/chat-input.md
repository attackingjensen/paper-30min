---
type: C4 Component
title: 会话输入与更新契约
status: stable
groma:
  id: chat-input
  parent: paper-30min-app
  code:
    - scanner: typescript
      file: app/src/shared/chat-input.ts
    - scanner: typescript
      file: app/src/shared/chat-updates.ts
      symbol: mergeChatUpdate
    - scanner: typescript
      file: app/src/shared/product-skills.ts
description: 组织会话材料和技能信息，按版本合并流式消息与完整快照。
---
