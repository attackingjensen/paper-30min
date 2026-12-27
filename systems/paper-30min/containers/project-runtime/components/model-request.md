---
type: C4 Component
title: 翻译模型请求
status: stable
groma:
  id: model-request
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/translation/model-request.ts
    - scanner: typescript
      file: app/src/main/translation/model-io.ts
description: 组装翻译输入，调用模型服务并校验回答的结构与对应关系。
---

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [翻译模型请求](model-request.md "model-request") | [配置的模型服务](../../../../../externals/model-api.md "model-api") | 请求翻译 | 兼容模型接口 |
