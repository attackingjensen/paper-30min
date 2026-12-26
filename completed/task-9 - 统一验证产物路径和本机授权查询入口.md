---
id: TASK-9
title: 统一验证产物路径和本机授权查询入口
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T08:53:56Z'
updated_date: '2026-12-26T15:33:17Z'
field_updated_at:
  status: '2026-12-26T08:55:46.212Z'
  assignee: '2026-12-26T08:54:10.224Z'
  content: '2026-12-26T15:33:17.254Z'
labels: []
dependencies: []
references:
  - AGENTS.md
  - app/README.md
documentation:
  - doc-18
modified_files:
  - AGENTS.md
  - app/README.md
  - .gitignore
ordinal: 9000
workflow_history:
  - at: '2026-12-26T08:53:57Z'
    status: To Do
  - at: '2026-12-26T08:54:10Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T08:55:46Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让新会话沿用验证产物生命周期，避免新增散落目录或在历史备份中查找密钥。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 项目入口明确自定义产物唯一目录、套件固定输出和禁放内容。
- [x] #2 新会话能在不显示密钥的情况下找到本机授权，缺失时不误用历史配置。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
沿用现有生命周期，补充 AGENTS.md 与客户端指南，仓库级忽略历史目录。用新进程验证路径读取，检查 Git 忽略与生命周期测试。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
196f244，PR https://github.com/attackingjensen/paper-30min/pull/213 。git check-ignore 核对自定义目录、历史目录及套件输出。独立 PowerShell 进程从用户级变量定位本机授权，未显示凭据。npm run test:validation 4 项通过，文档格式、差异和凭据检查通过。仅更新说明和忽略规则，未清理历史数据，未运行产品全量回归。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
项目入口列出统一归档目录、按需真实模型授权与 gh 操作方式。PR #213 已合入 main（19a9d12），主线新会话可直接读取这些说明。
<!-- SECTION:FINAL_SUMMARY:END -->
