---
type: C4 Component
title: 翻译单元执行
status: stable
groma:
  id: task
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/translation/task.ts
description: 安排并发单元，按取消信号和单元结果决定后续处理。
---
