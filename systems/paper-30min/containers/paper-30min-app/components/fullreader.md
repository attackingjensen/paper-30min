---
type: C4 Component
title: 正文阅读与导航
status: stable
groma:
  id: fullreader
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/reader/FullReader.tsx
    - scanner: typescript
      file: app/src/renderer/reader/FullReader.tsx
      symbol: FullReader
    - scanner: react
      file: app/src/renderer/reader/ReaderNavigation.tsx
    - scanner: typescript
      file: app/src/renderer/reader/ReaderNavigation.tsx
      symbol: ReaderNavigation
    - scanner: react
      file: app/src/renderer/reader/ReaderSentence.tsx
    - scanner: typescript
      file: app/src/renderer/reader/ReaderSentence.tsx
description: 按正文版本读取内容与来源，展示目录、段落、译文和定位结果。
---

打开正文时并行读取文档、来源与版本上下文。用阅读投影排列正文，叠加批注和译文。切换语言时保留可见位置，选区操作交给工作台或对应面板。

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | Invokes supplied callback: onAsk | react |

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 读取正文并请求翻译 | window.desktop |
| [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | [app/src/shared/reader/projection.ts](../../../../../../app/src/shared/reader/projection.ts) | 构建阅读视图 | buildReaderProjection |
| [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | [app/src/renderer/reader/translation-session.ts](../../../../../../app/src/renderer/reader/translation-session.ts) | 处理译文意图 | TranslationSession |
| [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | [app/src/renderer/reader/CorrectionPage.tsx](../../../../../../app/src/renderer/reader/CorrectionPage.tsx) | 打开修正页 | React |
| [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | [app/src/renderer/reader/ReaderAnnotations.tsx](../../../../../../app/src/renderer/reader/ReaderAnnotations.tsx) | 显示批注 | React |
| [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | [app/src/renderer/reader/ReaderResults.tsx](../../../../../../app/src/renderer/reader/ReaderResults.tsx) | 展示关联成果 | React |
| [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | [app/src/renderer/reader/SourcePanel.tsx](../../../../../../app/src/renderer/reader/SourcePanel.tsx) | 查看版本与来源 | React |
| [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | [app/src/renderer/reader/ConflictHost.tsx](../../../../../../app/src/renderer/reader/ConflictHost.tsx) | 显示合并冲突 | React |
