---
type: C4 Component
title: 批注与引用格式
status: stable
groma:
  id: records
  parent: paper-30min-app
  code:
    - scanner: typescript
      file: app/src/shared/annotations/records.ts
    - scanner: typescript
      file: app/src/shared/annotations/commands.ts
      symbol: AnnotationMutation
    - scanner: typescript
      file: app/src/shared/results.ts
    - scanner: typescript
      file: app/src/shared/markdown-references.ts
      symbol: markdownRenderer
    - scanner: typescript
      file: app/src/shared/annotations/migrate.ts
      symbol: migrateAnnotations
description: 定义批注变更和迁移规则，识别笔记中指向论文的引用。
---
