---
id: TASK-38
title: D3 · 限定 Agent 当次授权并凭本轮证据登记核验
status: To Do
assignee: []
created_date: '2026-12-27T06:37:49Z'
labels: []
milestone: m-4
dependencies:
  - TASK-37
  - TASK-33
references:
  - app/src/main/pdf/verification.ts
  - app/src/main/agent-service.ts
  - app/src/main/agent-tools.ts
  - app/tests/pdf-verification.spec.ts
documentation:
  - doc-5
  - doc-10
  - doc-13
  - doc-16
decisions:
  - decision-1
  - decision-6
  - decision-10
type: feature
ordinal: 22000
workflow_history:
  - at: '2026-12-27T06:37:51Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
工具能读到材料不等于获得写入权。读者应能区分讨论、查证与正式登记，核验结果沿用读者能够复查的版本及来源范围。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 授权仅限用户明确要求的本轮对象、操作与范围。扩大到其他文件、全篇或外部动作需相应授权。网页、模型输出、历史或分支不授予权限，停止或拒绝后不继续写入。
- [ ] #2 核验须同时满足授权与本轮真实证据。拒绝错工程、错来源或版本、跨会话或任务、证据重放、越界或读取方式不足。部分证据不得登记超出覆盖范围的结论。
- [ ] #3 通过 C3 的核验展示复查实际操作者与覆盖范围。普通讨论不写入。下载、解析和翻译沿用专门界面确认，不因 Agent 工具或脚本请求绕过。
- [ ] #4 受控模型和 Windows Electron 验证同一会话的解释、拒绝、授权、有效登记、重放与重开，核对实际磁盘、工具结果及请求次数。
<!-- AC:END -->
