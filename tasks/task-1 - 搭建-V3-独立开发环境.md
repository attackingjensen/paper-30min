---
id: TASK-1
title: 搭建 V3 独立开发环境
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T09:11:13Z'
updated_date: '2026-12-26T09:14:24Z'
field_updated_at:
  status: '2026-12-26T09:14:24.596Z'
  assignee: '2026-12-26T09:11:28.642Z'
  content: '2026-12-26T09:14:24.596Z'
labels: []
dependencies: []
modified_files:
  - AGENTS.md
  - README.md
  - .gitignore
ordinal: 1000
workflow_history:
  - at: '2026-12-26T09:11:13Z'
    status: To Do
  - at: '2026-12-26T09:11:28Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T09:14:24Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
V3 将独立设计产品。两个版本需要并行开发，任务、规格和架构资料分别维护。本次只初始化环境。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 GitHub 的 v3、v3-backlog、v3-groma 各自拥有独立的提交历史，V2 分支不受影响。
- [x] #2 按 V3 文档从 GitHub 重新克隆后，Backlog 和 Groma 能在主目录独立使用。
- [x] #3 AGENTS.md 明确工作树和 PR 目标，未引入 V2 资料或 Flutter 应用。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
分别验证三个工作树和资料工具，检查提交范围，向 GitHub 推送三个分支，再从远端克隆并复验。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
核对 GitHub 引用和独立根提交。首次推送后 V2 三个分支与推送前一致。随后 V2 独立新增的界面任务未出现在 V3。按 README 全新克隆，backlog doctor 通过，groma plugin list 找到 Backlog，groma scan 和 groma view --plain 均成功。未创建应用，尚无扫描器和组件。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
V3 主干只含开发规则、恢复说明和资料目录排除规则。两个工具各用独立分支，Backlog 默认端口为 6422。已实测从 GitHub 恢复。
<!-- SECTION:FINAL_SUMMARY:END -->
