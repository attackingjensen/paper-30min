---
type: C4 Component
title: arXiv 正文转换
status: stable
groma:
  id: convert
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/arxiv/convert.ts
description: 把保存的 HTML、公式和关联资产转换成可发布的结构化正文。
---

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/arxiv/convert.ts](../../../../../../app/src/main/arxiv/convert.ts) | [app/src/main/revision-publication.ts](../../../../../../app/src/main/revision-publication.ts) | 发布初始正文 | publishRevision |
