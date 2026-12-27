---
type: C4 Component
title: 工作台与页签
status: stable
groma:
  id: app
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/App.tsx
    - scanner: typescript
      file: app/src/renderer/App.tsx
      symbol: App
    - scanner: react
      file: app/src/renderer/main.tsx
    - scanner: typescript
      file: app/src/renderer/main.tsx
    - scanner: typescript
      file: app/src/renderer/usePanelLayout.ts
      symbol: usePanelLayout
    - scanner: react
      file: app/src/renderer/DocumentTabs.tsx
    - scanner: typescript
      file: app/src/renderer/DocumentTabs.tsx
description: 在首页与工程之间切换，协调文档、面板和当前会话。
---

打开工程后恢复页签和阅读位置，订阅工程变化。正文选区可以交给 Agent，笔记中的来源链接可以返回阅读页。离开工程时通知后台释放当前视图。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 请求工程操作 | window.desktop |
| [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | 显示正文 | React |
| [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | [app/src/renderer/PdfTaskStatus.tsx](../../../../../../app/src/renderer/PdfTaskStatus.tsx) | 启动首次或恢复解析 | runPdfImport |
| [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | [app/src/renderer/AgentPanel.tsx](../../../../../../app/src/renderer/AgentPanel.tsx) | 显示当前会话 | React |
| [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | [app/src/renderer/MarkdownDocument.tsx](../../../../../../app/src/renderer/MarkdownDocument.tsx) | 打开笔记 | React |
| [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | [app/src/renderer/PdfReader.tsx](../../../../../../app/src/renderer/PdfReader.tsx) | 打开原页 | React |
