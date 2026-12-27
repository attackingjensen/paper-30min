---
id: TASK-32
title: C2 · 从已发布正文重新解析 PDF 或离线重转并恢复中断任务
status: To Do
assignee: []
created_date: '2026-12-27T06:37:22Z'
labels: []
milestone: m-3
dependencies: []
references:
  - app/src/renderer/PdfTaskStatus.tsx
  - app/src/main/parsing/pdf-import.ts
  - app/tests/pdf-import-electron.spec.ts
documentation:
  - doc-3
  - doc-5
  - doc-6
  - doc-13
decisions:
  - decision-6
  - decision-10
type: feature
ordinal: 16000
workflow_history:
  - at: '2026-12-27T06:37:22Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
首次导入和恢复已交付。读者需要在保留当前正文的前提下，对同一原件重新解析或复用已下载资料生成候选。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 从已有 PDF 来源明确区分离线重转与重新上传。前者不联网，后者逐次展示文件、服务、模型、费用风险并要求确认，拒绝时零上传。
- [ ] #2 提交结果不明时重开也不自动补交。可核对或关联任务号，按原服务和原件继续查询。停止等待、超时及恢复均说明远端受理状态。
- [ ] #3 候选保留原件与手工修正，冲突可逐项解决，用户确认且基线仍有效才发布。拒绝、失败和重开不破坏上次可读版本。
- [ ] #4 Windows Electron 使用受控解析服务，从界面核对请求次数、任务号、离线候选、冲突处理、发布与中断恢复。真实服务验收归 F3。
<!-- AC:END -->
