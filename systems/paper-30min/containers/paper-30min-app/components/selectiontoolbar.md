---
type: C4 Component
title: 选区操作
status: stable
groma:
  id: selectiontoolbar
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/reader/SelectionToolbar.tsx
    - scanner: typescript
      file: app/src/renderer/reader/SelectionToolbar.tsx
      symbol: SelectionToolbar
description: 从正文选区发起批注、提问或复制来源链接。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/SelectionToolbar.tsx](../../../../../../app/src/renderer/reader/SelectionToolbar.tsx) | [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | Invokes supplied callback: onDismiss | react |
