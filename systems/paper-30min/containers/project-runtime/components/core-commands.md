---
type: C4 Component
title: 正文查询与命令分发
status: stable
groma:
  id: core-commands
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/core-commands.ts
description: 区分只读查询、版本变更、可取消的长任务和状态查询。
---

runCoreRequest 先登记长任务，再由工程服务核对请求。任务状态和定向停止可直接分发。dispatchCoreCommand 将请求交给导入、修正、批注或翻译实现。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/task-registry.ts](../../../../../../app/src/main/task-registry.ts) | 登记可停止任务 | TaskRegistry.run |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/project-service.ts](../../../../../../app/src/main/project-service.ts) | 核对工程请求 | ProjectService.runCore |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/project-core.ts](../../../../../../app/src/main/project-core.ts) | 读取正文版本 | readRevisionDocument |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/arxiv/import.ts](../../../../../../app/src/main/arxiv/import.ts) | 启动论文导入 | importArxivPaper |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/parsing/pdf-import.ts](../../../../../../app/src/main/parsing/pdf-import.ts) | 启动或恢复解析 | importPdfToCurrent |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/document/correction.ts](../../../../../../app/src/main/document/correction.ts) | 发布原文修正 | publishDocumentCorrections |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/translation/run.ts](../../../../../../app/src/main/translation/run.ts) | 启动或停止翻译 | runProjectTranslation / stopTranslationTasks |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/annotations/commands.ts](../../../../../../app/src/main/annotations/commands.ts) | 修改批注 | mutateAnnotation |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/results/queries.ts](../../../../../../app/src/main/results/queries.ts) | 查询成果与链接 | results/queries |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/document/merge.ts](../../../../../../app/src/main/document/merge.ts) | 发布合并候选 | publishDocumentMergeCandidate |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/annotations/store.ts](../../../../../../app/src/main/annotations/store.ts) | 读取批注 | readAnnotationStore |
| [app/src/main/core-commands.ts](../../../../../../app/src/main/core-commands.ts) | [app/src/main/correction-preview.ts](../../../../../../app/src/main/correction-preview.ts) | 预览修正影响 | coreCorrectionPreview |
