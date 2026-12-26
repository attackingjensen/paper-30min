---
id: TASK-2
title: 精简阅读页，从更多菜单进入独立原文修正页
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T06:13:22Z'
updated_date: '2026-12-26T15:33:09Z'
field_updated_at:
  status: '2026-12-26T12:34:37.586Z'
  assignee: '2026-12-26T12:17:05.845Z'
  content: '2026-12-26T15:33:09.220Z'
labels: []
milestone: m-0
dependencies: []
documentation:
  - doc-6
  - doc-3
  - doc-14
priority: high
type: feature
ordinal: 2000
workflow_history:
  - at: '2026-12-26T06:13:23Z'
    status: To Do
  - at: '2026-12-26T12:17:05Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T12:34:37Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
原 Beads paper-30min-pfh。R8 试用中，逐段修正按钮打断阅读，顶部低频操作过多。已确认方案 A，将修正集中到独立页面，保留原有结构化编辑和发布保护。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 正文不再逐段显示修正按钮。阅读工具栏保留语言、批注和更多，更多首项为修正原文，并可找到来源与诊断、检查来源更新。
- [x] #2 进入修正页定位当前段落，左侧选段、右侧编辑和预览，切段或返回阅读保留各段草稿，回到原阅读位置和语言。
- [x] #3 文字和行内元素均可修正，预览包含受影响的关联。只有显式确认才发布，基线冲突保留输入且不会覆盖新版本。
- [x] #4 在真实 Electron 中验证往返、冲突和发布，核对阅读锚点、译文失效范围及 Agent 会话恢复。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 TASK-14 验证后的同一分支上改为独立修正视图。工具栏、草稿与位置复用阅读页状态，预览关联沿用工程内变更记录和当前缓存。最后实跑 Electron 发布、冲突、译文与 Agent 恢复。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
与 TASK-14 一同通过 [PR #216](https://github.com/attackingjensen/paper-30min/pull/216) 合入 main（4f5404f）。

阅读工具栏的更多操作首项为修正原文。独立视图保留按段草稿，返回恢复位置和语言。修正预览列出锚点、批注、译文与核验记录影响，发布必须确认，冲突保留原输入。Windows 真实 Electron 阅读和翻译专项 78 项通过。最终分离预览模块后 npm run test:fast -- document-correction.spec.ts result-cards.spec.ts 20 项、生产构建及 11 项 Electron 复验通过，含 PDF 核验、文字与行内公式、拆分删除、段中往返、基线拒绝、局部译文失效及 Agent 会话和未发输入。check:fast、架构、类型感知 lint、Git LF 文件格式通过。依赖审计 0 高危或严重，5 项低中危。受控服务，无付费调用，未验安装包。首轮 CI（aa8cd45）在目录用例失败，修复后的 CI（072dfe0）通过。详见 TASK-14 和 https://github.com/attackingjensen/paper-30min/actions/runs/51948371730

2026-12-26 合入。与 #215 有三个共改文件，无冲突。独立 Windows Electron 对照验证通过（8da96ba 9 项、072dfe0 13 项）。基于最新主干 83587ad 试合并后，生产构建、17 项翻译和工程变更契约、6 项阅读与翻译 Electron 回归通过。已核对远端合并提交文件树与试合并结果一致，已登记 merged，未发布。
<!-- SECTION:FINAL_SUMMARY:END -->
