---
type: C4 Component
title: 译文视图与操作
status: stable
groma:
  id: translation-session
  parent: paper-30min-app
  code:
    - scanner: typescript
      file: app/src/renderer/reader/translation-session.ts
    - scanner: react
      file: app/src/renderer/reader/TranslationControls.tsx
    - scanner: typescript
      file: app/src/renderer/reader/TranslationControls.tsx
      symbol: TranslationControls
description: 协调语言切换、译文重读、补译、重译和停止操作。
---

根据界面意图、当前版本和运行状态生成下一条请求。迟到的命令回执不能覆盖已收到的终态。实际请求由阅读页发送。

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/TranslationControls.tsx](../../../../../../app/src/renderer/reader/TranslationControls.tsx) | [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | Invokes supplied callbacks: onAction, onSwitch | react |
