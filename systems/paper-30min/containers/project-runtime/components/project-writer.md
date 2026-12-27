---
type: C4 Component
title: 工程写入权
status: stable
groma:
  id: project-writer
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/project-writer.ts
description: 按工程目录持有和释放写入权，协调同一工程的写操作。
---
