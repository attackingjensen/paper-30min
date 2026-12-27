---
type: C4 Component
title: 批注面板
status: stable
groma:
  id: readerannotations
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/reader/ReaderAnnotations.tsx
    - scanner: typescript
      file: app/src/renderer/reader/ReaderAnnotations.tsx
description: 展示并编辑当前正文选区的高亮与评论。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/ReaderAnnotations.tsx](../../../../../../app/src/renderer/reader/ReaderAnnotations.tsx) | [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | Invokes supplied callbacks: onClose, onDelete, onEdit, onLocate | react |
