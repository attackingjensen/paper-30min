---
type: C4 Component
title: 翻译调度与补译
status: stable
groma:
  id: run
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/translation/run.ts
description: 按工程、正文版本和目标语言组织翻译，管理重试和停止。
---

锁定本次模型配置，从已提交内容里找出仍需生成的单元。停止后不再调度后续批次，已经提交的合法译文仍可读取。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/translation/run.ts](../../../../../../app/src/main/translation/run.ts) | [app/src/main/translation/task.ts](../../../../../../app/src/main/translation/task.ts) | 调度翻译单元 | runTranslationTask |
| [app/src/main/translation/run.ts](../../../../../../app/src/main/translation/run.ts) | [app/src/main/model-config.ts](../../../../../../app/src/main/model-config.ts) | 固定模型配置 | modelSnapshot |
| [app/src/main/translation/run.ts](../../../../../../app/src/main/translation/run.ts) | [app/src/main/translation/model-request.ts](../../../../../../app/src/main/translation/model-request.ts) | 发送翻译输入 | TranslationModelSession |
| [app/src/main/translation/run.ts](../../../../../../app/src/main/translation/run.ts) | [app/src/main/translation/store.ts](../../../../../../app/src/main/translation/store.ts) | 提交有效译文 | commitTranslationUnit |
| [app/src/main/translation/run.ts](../../../../../../app/src/main/translation/run.ts) | [app/src/main/task-registry.ts](../../../../../../app/src/main/task-registry.ts) | 停止目标语言翻译 | stopProject |
