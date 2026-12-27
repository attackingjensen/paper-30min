---
type: C4 Component
title: 阅读投影与选区
status: stable
groma:
  id: projection
  parent: paper-30min-app
  code:
    - scanner: typescript
      file: app/src/shared/reader/projection.ts
    - scanner: typescript
      file: app/src/shared/reader/position.ts
    - scanner: typescript
      file: app/src/shared/reader/diagnostics.ts
    - scanner: typescript
      file: app/src/shared/reader/reader-selection.ts
    - scanner: typescript
      file: app/src/shared/reader/selection.ts
    - scanner: typescript
      file: app/src/shared/reader/translation-selection.ts
    - scanner: typescript
      file: app/src/shared/reader/translation-view.ts
description: 按阅读顺序组织正文和译文，将选区、定位和诊断对应到原文。
---
