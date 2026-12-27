---
type: C4 Component
title: arXiv 导入窗口
status: stable
groma:
  id: arxivprojectdialog
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/ArxivProjectDialog.tsx
    - scanner: typescript
      file: app/src/renderer/ArxivProjectDialog.tsx
    - scanner: typescript
      file: app/src/renderer/arxivDiagnostic.ts
      symbol: diagnosticMessage
description: 收集论文标识和位置，展示失败原因、继续导入或改用 PDF 的入口。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/ArxivProjectDialog.tsx](../../../../../../app/src/renderer/ArxivProjectDialog.tsx) | [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | Invokes supplied callbacks: confirmAction, onClose, onCreated, onRecovery | react |

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/ArxivProjectDialog.tsx](../../../../../../app/src/renderer/ArxivProjectDialog.tsx) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 提交论文导入请求 | window.desktop.invoke |
