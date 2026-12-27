---
type: C4 Component
title: 批注存储与迁移
status: stable
groma:
  id: annotations-store
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/annotations/store.ts
    - scanner: typescript
      file: app/src/main/annotations/commands.ts
      symbol: mutateAnnotation
    - scanner: typescript
      file: app/src/main/annotations/migrate.ts
      symbol: inheritAnnotations
description: 按版本读写批注，在正文变更时迁移可定位的标记。
---
