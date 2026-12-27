---
type: C4 Component
title: 解析快照与正文转换
status: stable
groma:
  id: parse-snapshot
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/parsing/parse-snapshot.ts
    - scanner: typescript
      file: app/src/main/parsing/parse-tree.ts
    - scanner: typescript
      file: app/src/main/parsing/parse-image.ts
    - scanner: typescript
      file: app/src/main/parsing/parse-table.ts
    - scanner: typescript
      file: app/src/main/parsing/parse-convert.ts
description: 整理云端返回的页面、表格和图像，生成正文及可回查的来源证据。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/parsing/parse-convert.ts](../../../../../../app/src/main/parsing/parse-convert.ts) | [app/src/main/parsing/pdf-import.ts](../../../../../../app/src/main/parsing/pdf-import.ts) | Invokes supplied callback: onCandidateBuilt | typescript |

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/parsing/parse-convert.ts](../../../../../../app/src/main/parsing/parse-convert.ts) | [app/src/main/revision-publication.ts](../../../../../../app/src/main/revision-publication.ts) | 发布解析正文 | publishRevision |
| [app/src/main/parsing/parse-convert.ts](../../../../../../app/src/main/parsing/parse-convert.ts) | [app/src/main/pdf/page-crop.ts](../../../../../../app/src/main/pdf/page-crop.ts) | 裁切原页区域 | cropPdfPageRegions |
