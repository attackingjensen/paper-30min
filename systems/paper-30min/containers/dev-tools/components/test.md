---
type: C4 Component
title: 回归测试入口
status: stable
groma:
  id: test
  parent: dev-tools
  code:
    - scanner: javascript
      file: app/scripts/test.mjs
    - scanner: typescript
      file: app/playwright.config.ts
      symbol: testOutputRoot
    - scanner: typescript
      file: app/playwright.fast.config.ts
    - scanner: typescript
      file: app/playwright.perf.config.ts
    - scanner: typescript
      file: app/playwright.electron.config.ts
    - scanner: typescript
      file: app/playwright.audit.config.ts
    - scanner: typescript
      file: app/tests/desktop-fixture.ts
    - scanner: typescript
      file: app/tests/desktop-pdf.audit.ts
    - scanner: typescript
      file: app/tests/runtime.perf.ts
    - scanner: typescript
      file: app/tests/reader-actions.ts
    - scanner: typescript
      file: app/tests/workspace-sample.ts
      symbol: measureWorkspace
    - scanner: javascript
      file: app/tests/runtime-summary.spec.mjs
description: 组织 Playwright 套件、桌面测试环境和专项走查。
---
