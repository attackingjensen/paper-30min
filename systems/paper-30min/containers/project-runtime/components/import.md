---
type: C4 Component
title: arXiv 导入与更新
status: stable
groma:
  id: import
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/arxiv/import.ts
    - scanner: typescript
      file: app/src/main/arxiv/lineage.ts
      symbol: arxivLineageReference
    - scanner: typescript
      file: app/src/main/arxiv/update.ts
description: 创建工程、记录导入进度，按已锁定的论文版本继续导入或检查更新。
---

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/arxiv/import.ts](../../../../../../app/src/main/arxiv/import.ts) | [app/src/main/arxiv/snapshot.ts](../../../../../../app/src/main/arxiv/snapshot.ts) | 获取指定版本 | fetchArxivSnapshot |
| [app/src/main/arxiv/import.ts](../../../../../../app/src/main/arxiv/import.ts) | [app/src/main/arxiv/convert.ts](../../../../../../app/src/main/arxiv/convert.ts) | 转换已存来源 | convertArxivSnapshot |
