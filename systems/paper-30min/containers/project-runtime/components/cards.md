---
type: C4 Component
title: 笔记成果检索
status: stable
groma:
  id: cards
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/results/cards.ts
      symbol: scanResultCards
    - scanner: typescript
      file: app/src/main/results/queries.ts
    - scanner: typescript
      file: app/src/main/results/scan.ts
      symbol: scanResultMarkdown
    - scanner: typescript
      file: app/src/main/results/markdown.ts
description: 扫描工程内的 Markdown 引用，生成与当前正文相关的成果卡片。
---

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/results/queries.ts](../../../../../../app/src/main/results/queries.ts) | [app/src/main/annotations/anchor-link.ts](../../../../../../app/src/main/annotations/anchor-link.ts) | 编码来源链接 | encodeAnchorLink |
