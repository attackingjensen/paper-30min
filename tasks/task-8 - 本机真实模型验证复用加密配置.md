---
id: TASK-8
title: 本机真实模型验证复用加密配置
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T08:41:13Z'
updated_date: '2026-12-26T08:44:37Z'
field_updated_at:
  status: '2026-12-26T08:44:37.078Z'
  assignee: '2026-12-26T08:41:24.772Z'
  content: '2026-12-26T08:44:37.079Z'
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
  - at: '2026-12-26T08:44:37Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在隔离的桌面测试中复用已有供应商凭据，避免手动传递密钥。授权只适用于本机项目验证。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 只在仓库外保留新的加密配置，测试入口不传入明文凭据。
- [x] #2 关闭追踪，通过隔离的真实模型验证并检查输出不含密钥。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
使用现有 AgentSettingsStore 和 Electron safeStorage 写入本机隔离目录。只登记目录引用，不全局开启付费调用。使用固定样例复验，关闭追踪并对产物做无回显检查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
使用本机用户已有长期授权，范围限于本项目可信代码的隔离测试和固定样例。已验证 Electron 重启后可用，用户环境只登记目录引用。3ed8b95 下运行 npx playwright test -g 'STE-99 真实模型' --trace=off，1 项通过。检查加密配置和该用例输出未发现明文凭据或 trace 包。未运行真实视觉和旧客户端兼容用例，未删除历史本机副本。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已在仓库外启用加密测试配置并实跑记忆卡片。doc-18 记录按需使用方法，授权详情仅保留在本机。
<!-- SECTION:FINAL_SUMMARY:END -->
