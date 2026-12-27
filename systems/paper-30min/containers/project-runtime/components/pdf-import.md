---
type: C4 Component
title: PDF 导入与恢复
status: stable
groma:
  id: pdf-import
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/parsing/pdf-import.ts
    - scanner: typescript
      file: app/src/main/pdf/fallback-import.ts
description: 协调首次解析、按批次恢复、重新解析和正文发布。
---

先取回解析结果并保存解析快照，再从快照生成正文。重新解析时保留候选版本供核对，避免覆盖已有修正。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/parsing/pdf-import.ts](../../../../../../app/src/main/parsing/pdf-import.ts) | [app/src/main/parsing/baidu-task.ts](../../../../../../app/src/main/parsing/baidu-task.ts) | 执行解析任务 | executeNewPdfParse |
| [app/src/main/parsing/pdf-import.ts](../../../../../../app/src/main/parsing/pdf-import.ts) | [app/src/main/parsing/parse-convert.ts](../../../../../../app/src/main/parsing/parse-convert.ts) | 保存快照并转换正文 | publishParseDocument |
