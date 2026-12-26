---
type: C4 Component
title: Parse table
status: stable
groma:
  id: parse-table
  parent: paper-30min
  code:
    - scanner: typescript
      file: app/src/main/parsing/parse-table.ts
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/parsing/parse-table.ts](../../../../app/src/main/parsing/parse-table.ts) | [app/src/main/parsing/parse-convert.ts](../../../../app/src/main/parsing/parse-convert.ts) | Invokes supplied callbacks: placeholder, warn | typescript |
