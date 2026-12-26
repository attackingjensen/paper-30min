---
id: TASK-9
title: 统一验证产物路径和本机授权查询入口
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T08:53:56Z'
updated_date: '2026-12-26T08:54:52Z'
field_updated_at:
  status: '2026-12-26T08:54:10.224Z'
  assignee: '2026-12-26T08:54:10.224Z'
  content: '2026-12-26T08:54:52.167Z'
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
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让新会话沿用验证产物生命周期，避免新增散落目录或在历史备份中查找密钥。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 项目入口明确自定义产物唯一目录、套件固定输出和禁放内容。
- [ ] #2 新会话能在不显示密钥的情况下找到本机授权，缺失时不误用历史配置。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
沿用现有生命周期，补充 AGENTS.md 与客户端指南，仓库级忽略历史目录。用新进程验证路径读取，检查 Git 忽略与生命周期测试。
<!-- SECTION:PLAN:END -->
