---
type: C4 Component
title: 构建与启动
status: stable
groma:
  id: dev
  parent: dev-tools
  code:
    - scanner: javascript
      file: app/scripts/dev.mjs
    - scanner: javascript
      file: app/scripts/build-worker.mjs
    - scanner: javascript
      file: app/scripts/start.mjs
    - scanner: typescript
      file: app/vite.config.ts
description: 组织开发窗口、工程进程构建和生产目录启动。
---
