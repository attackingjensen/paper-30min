---
type: C4 Component
title: PDF 解析进度
status: stable
groma:
  id: pdftaskstatus
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/PdfTaskStatus.tsx
    - scanner: typescript
      file: app/src/renderer/PdfTaskStatus.tsx
description: 展示解析状态，按已有批次和远端任务号构造恢复请求。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/PdfTaskStatus.tsx](../../../../../../app/src/renderer/PdfTaskStatus.tsx) | [app/src/renderer/ArxivProjectDialog.tsx](../../../../../../app/src/renderer/ArxivProjectDialog.tsx) | Invokes supplied callback: onResume | react |

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/PdfTaskStatus.tsx](../../../../../../app/src/renderer/PdfTaskStatus.tsx) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 发起解析请求 | window.desktop.invoke |
