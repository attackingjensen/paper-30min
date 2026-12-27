---
type: C4 Component
title: 质量检查
status: stable
groma:
  id: check-architecture
  parent: dev-tools
  code:
    - scanner: javascript
      file: app/scripts/check-architecture.mjs
    - scanner: javascript
      file: app/scripts/check-dependencies.mjs
    - scanner: javascript
      file: app/scripts/check-lint.mjs
    - scanner: javascript
      file: app/scripts/floor-guard.mjs
    - scanner: javascript
      file: app/.dependency-cruiser.cjs
    - scanner: javascript
      file: app/scripts/quality-gate.mjs
description: 执行架构、依赖、代码规则和变更约束检查。
---
