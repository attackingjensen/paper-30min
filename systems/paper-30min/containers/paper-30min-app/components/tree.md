---
type: C4 Component
title: 正文树与稳定锚点
status: stable
groma:
  id: tree
  parent: paper-30min-app
  code:
    - scanner: typescript
      file: app/src/shared/document/tree.ts
    - scanner: typescript
      file: app/src/shared/document/anchor.ts
    - scanner: typescript
      file: app/src/shared/document/changeset.ts
    - scanner: typescript
      file: app/src/shared/document/correction.ts
    - scanner: typescript
      file: app/src/shared/document/merge.ts
description: 描述章节、单元、句子和版本差异，支持定位、修正与合并。
---
