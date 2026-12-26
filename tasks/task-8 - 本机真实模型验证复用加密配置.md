---
id: TASK-8
title: 本机真实模型验证复用加密配置
status: To Do
assignee: []
created_date: '2026-12-26T08:41:13Z'
labels: []
dependencies: []
documentation:
  - doc-18
ordinal: 8000
workflow_history:
  - at: '2026-12-26T08:41:13Z'
    status: To Do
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
