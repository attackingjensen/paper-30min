---
type: C4 Component
title: 本地工程与版本存储
status: stable
groma:
  id: project-core
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/project-core.ts
description: 维护工程清单、来源快照、正文版本和当前版本指针。
---

在工程目录读取来源和指定版本的正文。提交时核对基线、保存版本文件并切换当前版本。遇到未完成的发布，先检查已有内容再恢复。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/project-core.ts](../../../../../../app/src/main/project-core.ts) | [app/src/main/project-writer.ts](../../../../../../app/src/main/project-writer.ts) | 串行提交版本 | withProjectWriteLock |
