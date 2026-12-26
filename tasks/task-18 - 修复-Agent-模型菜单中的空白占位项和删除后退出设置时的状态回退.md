---
id: TASK-18
title: 修复 Agent 模型菜单中的空白占位项和删除后退出设置时的状态回退
status: In Progress
assignee: []
created_date: '2026-12-26T11:27:54Z'
updated_date: '2026-12-26T13:12:48Z'
field_updated_at:
  status: '2026-12-26T13:12:48.156Z'
  content: '2026-12-26T13:12:48.156Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/AgentSettingsForm.tsx
  - app/src/renderer/AgentPanel.tsx
  - app/src/main/agent-settings.ts
  - app/src/renderer/App.tsx
documentation:
  - doc-10
  - doc-13
  - doc-14
decisions:
  - decision-10
priority: medium
type: bug
ordinal: 18000
workflow_history:
  - at: '2026-12-26T11:27:55Z'
    status: To Do
  - at: '2026-12-26T13:12:48Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
初始默认服务和新增服务各自带有一个空白模型。另行添加真实模型并保存后，Agent 菜单会把空白项列为可选的“未命名模型”。在设置中删除服务或模型后直接返回，界面无提醒便丢弃修改。Windows Electron 已复现两种路径，点击“保存配置”后重启则能保留删除结果。与 TASK-15 的通用设置保护相衔接，本任务单独验收服务和模型的生命周期。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 初次使用、添加服务或载入已有空白配置时，未填写模型标识的占位项不出现在 Agent 模型菜单，也不会成为发送目标。没有可用模型时仍可进入设置。
- [ ] #2 单服务及多服务下均可配置首个模型，不产生额外可选空项。删除未配置的默认服务或多余空模型后，已完成的选择和其他服务的配置、密钥保持不变。
- [ ] #3 删除操作清楚区分已生效与待保存。离开设置或切换页面时不会静默丢弃修改，允许取消或明确放弃。已确认保存的删除在重开设置及重启后仍生效。
- [ ] #4 用隔离 Electron 配置复验已有空白数据、单服务、多服务、删除当前选中项、取消和保存后重启。确认可用模型仍能选择，失效选项不再残留。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
使用独立工作树和 fix/task-18-agent-models 分支，从 origin/main 83587ad 复现。限定 Agent 设置与模型选择，通用设置改造留在 TASK-15。
<!-- SECTION:NOTES:END -->
