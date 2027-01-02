---
id: TASK-49
title: F3 · 分别验收真实 arXiv、百度解析与模型查证和成果保存
status: To Do
assignee: []
created_date: '2027-01-01T13:34:23Z'
updated_date: '2027-01-02T05:54:15Z'
field_updated_at:
  content: '2027-01-02T05:54:15.519Z'
labels: []
milestone: m-6
dependencies:
  - TASK-47
references:
  - app/README.md
  - app/tests/desktop.spec.ts
  - app/tests/agent-actions-electron.spec.ts
  - app/tests/agent-results-electron.spec.ts
  - app/tests/translation-electron.spec.ts
documentation:
  - doc-4
  - doc-5
  - doc-7
  - doc-10
  - doc-18
  - doc-19
decisions:
  - decision-1
  - decision-6
  - decision-10
type: task
ordinal: 33000
workflow_history:
  - at: '2027-01-01T13:34:28Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
受控服务和旧客户端的成功记录无法证明新版对真实服务的兼容性。用 F1 的格式 2 样本，在实际授权范围内分开报告网络导入、云端解析、翻译及 Agent 的结果。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 记录目标提交、场景、样本与适用授权。按 doc-18 和本机授权说明核对服务、上传材料及费用，真实百度单独确认。隔离配置并关闭追踪，不记录凭据、原始私有内容或签名地址。未授权部分不调用，明确列为未验。
- [ ] #2 真实 arXiv 核对固定版本、来源与离线重开。真实百度核对确认界面、实际任务号、模型、PDF 摘要、结果与恢复行为，不为验证重复提交收费任务。
- [ ] #3 真实模型覆盖翻译、Pi 会话与工具重开、明确授权保存成果及视觉查证。核对真实路径、页码、锚点与原文，对照表格、公式和扫描原页，分别记录自动断言和人工结论。
- [ ] #4 按实际供应商、模型和场景逐项标明结果、复验条件及限制。受控或跳过不算真实通过，尚缺必要证据时保留未完成项，最终候选变化后标明需复验范围。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
按 decision-11 暂停原 E/F 计划，归档保留记录，未按完成处理。后续按 doc-15 重新评估。
<!-- SECTION:NOTES:END -->
