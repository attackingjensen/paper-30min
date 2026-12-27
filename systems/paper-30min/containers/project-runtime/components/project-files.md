---
type: C4 Component
title: 工程文件清单与移动
status: stable
groma:
  id: project-files
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/project-files.ts
    - scanner: typescript
      file: app/src/main/managed-rename.ts
description: 列出工作区文件或成果笔记，处理受管文件的改名和移动。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/managed-rename.ts](../../../../../../app/src/main/managed-rename.ts) | [app/src/main/project-service.ts](../../../../../../app/src/main/project-service.ts) | Invokes supplied callback: beforeReplace | typescript |
