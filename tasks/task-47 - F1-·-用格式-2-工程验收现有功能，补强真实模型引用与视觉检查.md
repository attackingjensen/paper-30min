---
id: TASK-47
title: F1 · 用格式 2 工程验收现有功能，补强真实模型引用与视觉检查
status: To Do
assignee: []
created_date: '2027-01-01T13:34:10Z'
updated_date: '2027-01-02T05:54:07Z'
field_updated_at:
  content: '2027-01-02T05:54:07.520Z'
labels: []
milestone: m-6
dependencies: []
references:
  - app/tests/legacy-project.ts
  - app/tests/desktop-fixture.ts
  - app/tests/desktop.spec.ts
  - app/tests/desktop-agent-runtime-electron.spec.ts
  - CONSTRAINTS.md
documentation:
  - doc-2
  - doc-5
  - doc-10
  - doc-12
  - doc-16
  - doc-18
decisions:
  - decision-1
  - decision-10
type: task
ordinal: 31000
workflow_history:
  - at: '2027-01-01T13:34:11Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
工作台仍有正常流程测试使用格式 1 样本。真实 Pi 用例读取旧客户端 SQLite，视觉用例仅凭工具次数和单个分数无法核实公式或扫描页，记忆卡片的引用断言只要求路径或页码之一。停用旧工程前，必须保住有效覆盖。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 普通读写、PDF、Agent、工程事件和工作区的正向回归均能使用隔离格式 2 工程，旧格式样本仅保留明确的识别与保护检查。覆盖变化可追溯，遵守 CONSTRAINTS、M1/W2 和既有缺陷回归要求。
- [ ] #2 真实 Pi、记忆卡片和视觉用例使用受支持的隔离配置与格式 2 材料，不读旧书库或历史产物中的凭据。缺少授权或配置时不发送请求，真实验证关闭追踪，指南与实际入口一致。
- [ ] #3 引用同时校验正确文件、页码和对应内容。区分工具读到的页面与回答准确性，覆盖表格数字、公式和无文字层扫描页，缺扫描样本不能声称已验。不能自动判定的内容列明人工对照项。
- [ ] #4 以受控正反样本证明错文件、错页、缺证据与错误内容可被发现。记录迁移前后覆盖、跳过和限制，不扩大环境跳过。实际外部服务调用归 F3。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
按 decision-11 暂停原 E/F 计划，归档保留记录，未按完成处理。后续按 doc-15 重新评估。
<!-- SECTION:NOTES:END -->
