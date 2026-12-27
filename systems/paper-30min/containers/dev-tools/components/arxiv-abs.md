---
type: C4 Component
title: 回归样例
status: stable
groma:
  id: arxiv-abs
  parent: dev-tools
  code:
    - scanner: typescript
      file: app/tests/fixtures/arxiv-abs.ts
    - scanner: typescript
      file: app/tests/fixtures/arxiv-latexml.ts
    - scanner: typescript
      file: app/tests/fixtures/reader/complex-document.ts
    - scanner: typescript
      file: app/tests/fixtures/reader/complex-files.ts
    - scanner: typescript
      file: app/tests/fixtures/document-selection.ts
    - scanner: typescript
      file: app/tests/fixtures/document-tree.ts
    - scanner: typescript
      file: app/tests/legacy-project.ts
      symbol: writeLegacyProject
    - scanner: javascript
      file: app/tests/fixtures/project-core-writer.mjs
description: 为导入、正文定位和工程写入测试提供可复用输入。
---
