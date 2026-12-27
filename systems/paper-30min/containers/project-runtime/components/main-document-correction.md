---
type: C4 Component
title: 原文修正与预览
status: stable
groma:
  id: main-document-correction
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/document/correction.ts
      symbol: publishDocumentCorrections
    - scanner: typescript
      file: app/src/main/document/correction-engine.ts
    - scanner: typescript
      file: app/src/main/correction-preview.ts
      symbol: previewDocumentCorrections
description: 根据修正输入计算正文变化，预览影响并按基线发布。
---

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/document/correction.ts](../../../../../../app/src/main/document/correction.ts) | [app/src/main/revision-publication.ts](../../../../../../app/src/main/revision-publication.ts) | 提交修正版本 | publishRevision |
