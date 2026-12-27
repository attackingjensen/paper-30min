---
type: C4 Component
title: 原文修正页
status: stable
groma:
  id: correctionhost
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/reader/CorrectionHost.tsx
    - scanner: typescript
      file: app/src/renderer/reader/CorrectionHost.tsx
      symbol: CorrectionHost
    - scanner: typescript
      file: app/src/renderer/reader/correction-draft.ts
    - scanner: react
      file: app/src/renderer/reader/CorrectionPage.tsx
    - scanner: typescript
      file: app/src/renderer/reader/CorrectionPage.tsx
      symbol: CorrectionPage
description: 管理分段草稿，预览受影响的引用和译文，确认后请求发布。
---

预览与发布绑定读取时的正文版本。发布前由用户确认，遇到冲突保留输入，退出修正后回到阅读位置。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/CorrectionHost.tsx](../../../../../../app/src/renderer/reader/CorrectionHost.tsx) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 预览或发布修正 | window.desktop |
