---
type: C4 Component
title: 云端解析任务
status: stable
groma:
  id: baidu-task
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/parsing/baidu-task.ts
description: 确认上传后提交 PDF，保存远端任务号，查询并下载解析结果。
---

用户拒绝时不上传。恢复时核对已有批次、解析快照和远端任务身份。本机停止等待不表示服务商撤销了已受理的任务。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/parsing/baidu-task.ts](../../../../../../app/src/main/parsing/baidu-task.ts) | [app/src/main/worker.ts](../../../../../../app/src/main/worker.ts) | 请求上传确认 | confirmUpload |
| [云端解析任务](baidu-task.md "baidu-task") | [百度 PDF 解析服务](../../../../../externals/pdf-cloud.md "pdf-cloud") | 提交并查询解析任务 | HTTPS |
