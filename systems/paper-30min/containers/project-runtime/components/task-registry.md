---
type: C4 Component
title: 任务登记与取消
status: stable
groma:
  id: task-registry
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/task-registry.ts
description: 按操作编号管理准备、执行、提交、取消及完成状态。
---

每次操作有独立的取消信号。按工程和语言停止翻译时只选择匹配的活动任务，等待操作落定。Agent 会话有自己的停止入口。
