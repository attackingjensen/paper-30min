---
type: C4 Component
title: PDF 原页查看器
status: stable
groma:
  id: pdfreader
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/PdfReader.tsx
    - scanner: typescript
      file: app/src/renderer/PdfReader.tsx
      symbol: PdfReader
description: 加载工程内 PDF，显示页码、缩放和旋转，回传当前位置。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/PdfReader.tsx](../../../../../../app/src/renderer/PdfReader.tsx) | [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | Invokes supplied callback: onPosition | react |

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/PdfReader.tsx](../../../../../../app/src/renderer/PdfReader.tsx) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 读取原页文件 | window.desktop.query |
