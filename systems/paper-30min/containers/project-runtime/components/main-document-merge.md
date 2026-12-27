---
type: C4 Component
title: 候选版本与冲突处理
status: stable
groma:
  id: main-document-merge
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/document/merge.ts
    - scanner: typescript
      file: app/src/main/document/candidate-store.ts
description: 保存待合并的候选版本，记录冲突处理结果并发布确认后的正文。
---

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/document/merge.ts](../../../../../../app/src/main/document/merge.ts) | [app/src/main/revision-publication.ts](../../../../../../app/src/main/revision-publication.ts) | 发布合并结果 | publishRevision |
