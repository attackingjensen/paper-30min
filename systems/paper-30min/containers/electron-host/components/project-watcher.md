---
type: C4 Component
title: 工程变更通知
status: stable
groma:
  id: project-watcher
  parent: electron-host
  code:
    - scanner: typescript
      file: app/src/main/project-watcher.ts
description: 合并文件监听和翻译提交产生的通知，标出需要重读的对象。
---
