---
type: C4 Component
title: 正文合并冲突
status: stable
groma:
  id: conflicthost
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/reader/ConflictHost.tsx
    - scanner: typescript
      file: app/src/renderer/reader/ConflictHost.tsx
      symbol: ConflictHost
description: 让读者核对候选内容与本地修改，选择如何处理冲突。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/ConflictHost.tsx](../../../../../../app/src/renderer/reader/ConflictHost.tsx) | [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | Invokes supplied callback: onPublished | react |

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/ConflictHost.tsx](../../../../../../app/src/renderer/reader/ConflictHost.tsx) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 保存冲突处理结果 | window.desktop.invoke |
