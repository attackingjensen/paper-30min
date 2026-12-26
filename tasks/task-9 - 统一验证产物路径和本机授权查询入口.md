---
id: TASK-9
title: 统一验证产物路径和本机授权查询入口
status: To Do
assignee: []
created_date: '2026-12-26T08:53:56Z'
labels: []
dependencies: []
references:
  - AGENTS.md
  - app/README.md
documentation:
  - doc-18
ordinal: 9000
workflow_history:
  - at: '2026-12-26T08:53:57Z'
    status: To Do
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
