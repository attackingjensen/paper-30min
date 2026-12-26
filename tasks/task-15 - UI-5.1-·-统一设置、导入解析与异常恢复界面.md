---
id: TASK-15
title: UI 5.1 · 统一设置、导入解析与异常恢复界面
status: In Progress
assignee: []
created_date: '2026-12-26T09:12:33Z'
updated_date: '2026-12-26T13:45:41Z'
field_updated_at:
  status: '2026-12-26T13:31:31.031Z'
  content: '2026-12-26T13:45:41.947Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/AgentSettingsForm.tsx
  - app/src/renderer/ParsingSettingsForm.tsx
  - app/src/renderer/ProductSkillsForm.tsx
  - app/src/renderer/ArxivProjectDialog.tsx
documentation:
  - doc-14
  - doc-2
  - doc-4
  - doc-5
  - doc-10
  - doc-12
  - doc-13
priority: medium
type: enhancement
ordinal: 15000
workflow_history:
  - at: '2026-12-26T09:12:34Z'
    status: To Do
  - at: '2026-12-26T13:31:31Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T13:45:41Z'
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让读者能完成服务配置，并在 PDF 或 arXiv 导入中断后找到原因和继续入口。承接 UI 2.1 创建后的界面，保持已有服务与数据保护边界。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 模型、代理、搜索、解析和产品 Skill 设置使用统一 Tailwind 表单。字段错误与保存结果可辨，切换时保护未保存内容，密钥不回显。
- [x] #2 PDF 解析、核验及 arXiv 导入更新可辨认来源、当前阶段、失败原因与可用恢复操作。上传须明确确认，取消后不上传。
- [x] #3 在 Electron 用受控服务验证配置往返、失败重试、重开继续与窄窗操作。未就绪、旧工程及不可用状态提供相应说明，已可读内容仍可访问。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先核对 main 与配置、上传、恢复契约。独立工作树分开改设置表单、导入恢复、核验与更新。由主工作树统一接入导航和验证，按可单独验收的界面收敛，跑 Electron 后再做 TASK-16，共用一个 PR。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
设置表单 9b42ed6。旧版 Electron 已复现离开丢草稿；模型多服务、代理错误、搜索密钥、解析 Token 和 Skill 重载确认复验通过。来源更新受控 404 后重试、停止及核验损坏重读通过。现行格式 1 工作台测试仍要求读写旧开发工程，本任务保留兼容并标注旧格式，未执行 doc-12 中停用旧开发工程的变更。

Windows 构建、check:fast 与 Electron 通过。desktop、reader-source、reader-conflict、pdf-import、arxiv-import、arxiv-pdf-fallback 覆盖窄窗、旧书库不写入、旧工程标识、未就绪、核验损坏、更新中断。修正测试在重开后仍引用旧窗口的问题后，复跑回执缺失、拒绝上传后重开、远端失败后窄窗重开，三项通过。取消重试不新增上传，补号继续沿用原服务任务。
<!-- SECTION:NOTES:END -->
