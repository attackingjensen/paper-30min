---
id: TASK-6
title: UI 1 · 确认工作台与 Agent 的高保真设计和交互规范
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T06:58:17Z'
updated_date: '2026-12-26T07:02:11Z'
field_updated_at:
  status: '2026-12-26T07:02:11.607Z'
  assignee: '2026-12-26T07:02:11.607Z'
  content: '2026-12-26T07:02:11.607Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/App.tsx
documentation:
  - doc-14
  - doc-10
  - doc-6
priority: high
type: task
ordinal: 6000
workflow_history:
  - at: '2026-12-26T06:58:18Z'
    status: To Do
  - at: '2026-12-26T07:02:11Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
D 原型方向已认可，具体布局仍待打磨。用户反馈疑似多个 PDF 纵向堆叠、轻量选项频繁居中弹窗。以真实客户端为准，保留蓝靛色三栏结构。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 在常用和窄窗口展示工作台、阅读与 Agent 的真实内容和关键状态，核实 PDF 重复展示反馈，明确页签切换和当前文档的展示规则。
- [ ] #2 模型、思考等级与会话选择就近弹出，明确越界、键盘、焦点恢复和危险操作确认规则。选区提问、附件、生成、停止与草稿恢复符合现行业务语义。
- [ ] #3 核对 TASK-2 的阅读工具栏和修正页往返，给出其他页面可复用的排版、颜色、间距、圆角及动效规范。经用户确认后同步 doc-14，保留无障碍要求，只交付亮色。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
对照实际工作台、Agent 和 TASK-2，隔离制作 D2，在常用和窄窗口操作验证，用户确认后再更新 doc-14。
<!-- SECTION:PLAN:END -->
