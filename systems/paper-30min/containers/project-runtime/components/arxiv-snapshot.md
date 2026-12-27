---
type: C4 Component
title: arXiv 版本和来源快照
status: stable
groma:
  id: arxiv-snapshot
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/arxiv/snapshot.ts
      symbol: fetchArxivSnapshot
    - scanner: typescript
      file: app/src/main/arxiv/fetch.ts
    - scanner: typescript
      file: app/src/main/arxiv/reference.ts
    - scanner: typescript
      file: app/src/main/arxiv/transport.ts
      symbol: arxivFetch
    - scanner: typescript
      file: app/src/main/arxiv/version.ts
description: 解析论文标识，取回指定版本的页面和资产并保存来源证据。
---

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [arXiv 版本和来源快照](arxiv-snapshot.md "arxiv-snapshot") | [arXiv](../../../../../externals/arxiv-org.md "arxiv-org") | 下载论文来源 | HTTPS |
