---
id: TASK-8
title: 本机真实模型验证复用加密配置
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T08:41:13Z'
updated_date: '2026-12-26T08:41:24Z'
field_updated_at:
  status: '2026-12-26T08:41:24.772Z'
  assignee: '2026-12-26T08:41:24.772Z'
  content: '2026-12-26T08:41:24.772Z'
labels: []
dependencies: []
documentation:
  - doc-18
ordinal: 8000
workflow_history:
  - at: '2026-12-26T08:41:13Z'
    status: To Do
  - at: '2026-12-26T08:41:24Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在隔离的桌面测试中复用已有供应商凭据，避免手动传递密钥。授权只适用于本机项目验证。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 只在仓库外保留新的加密配置，测试入口不传入明文凭据。
- [ ] #2 关闭追踪，通过隔离的真实模型验证并检查输出不含密钥。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
使用现有 AgentSettingsStore 和 Electron safeStorage 写入本机隔离目录。只登记目录引用，不全局开启付费调用。使用固定样例复验，关闭追踪并对产物做无回显检查。
<!-- SECTION:PLAN:END -->
