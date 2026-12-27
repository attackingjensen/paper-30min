---
type: C4 Component
title: 运行时基线
status: stable
groma:
  id: runtime-baseline
  parent: dev-tools
  code:
    - scanner: javascript
      file: app/scripts/runtime-baseline.mjs
    - scanner: javascript
      file: app/scripts/runtime-summary.mjs
description: 复现客户端场景，汇总性能对照数据。
---
