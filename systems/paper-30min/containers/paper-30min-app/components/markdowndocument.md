---
type: C4 Component
title: Markdown 笔记
status: stable
groma:
  id: markdowndocument
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/MarkdownDocument.tsx
    - scanner: typescript
      file: app/src/renderer/MarkdownDocument.tsx
      symbol: MarkdownDocument
    - scanner: typescript
      file: app/src/renderer/useMarkdownDocuments.ts
description: 管理打开的笔记和未保存草稿，处理保存冲突与来源链接跳转。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/MarkdownDocument.tsx](../../../../../../app/src/renderer/MarkdownDocument.tsx) | [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | Invokes supplied callbacks: onOpen, onPaperLink | react |

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/MarkdownDocument.tsx](../../../../../../app/src/renderer/MarkdownDocument.tsx) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 定位正文引用 | window.desktop.query |
| [app/src/renderer/useMarkdownDocuments.ts](../../../../../../app/src/renderer/useMarkdownDocuments.ts) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 保存笔记 | window.desktop.invoke |
