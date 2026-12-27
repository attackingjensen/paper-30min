---
type: C4 Component
title: 工程会话与文件操作
status: stable
groma:
  id: project-service
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/project-service.ts
description: 打开和关闭工程，管理工作区、文件访问和工程写入权。
---

普通文件操作由 dispatch 处理。runCore 核对工程并安排核心操作。关闭视图时清理对应工程的任务，整个应用退出时由 worker 协调收尾。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/project-service.ts](../../../../../../app/src/main/project-service.ts) | [app/src/main/project-writer.ts](../../../../../../app/src/main/project-writer.ts) | 取得工程写入权 | retainProjectWriter |
| [app/src/main/project-service.ts](../../../../../../app/src/main/project-service.ts) | [app/src/main/project-core.ts](../../../../../../app/src/main/project-core.ts) | 打开工程清单 | openProject |
| [app/src/main/project-service.ts](../../../../../../app/src/main/project-service.ts) | [app/src/main/project-files.ts](../../../../../../app/src/main/project-files.ts) | 列出工作区文件 | listProjectFiles |
| [app/src/main/project-service.ts](../../../../../../app/src/main/project-service.ts) | [app/src/main/pdf/snapshot.ts](../../../../../../app/src/main/pdf/snapshot.ts) | 保存本地原件 | snapshotLocalPdf |
