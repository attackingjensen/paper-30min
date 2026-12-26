---
id: TASK-13
title: UI 3 · 完善 Agent 会话、输入与流式回复体验
status: In Progress
assignee:
  - codex
created_date: '2026-12-26T09:12:22Z'
updated_date: '2026-12-26T10:47:15Z'
field_updated_at:
  status: '2026-12-26T10:41:27.163Z'
  assignee: '2026-12-26T10:43:47.498Z'
  content: '2026-12-26T10:47:15.975Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/AgentMessage.tsx
  - app/src/renderer/session-drafts.ts
documentation:
  - doc-14
  - doc-10
  - doc-8
  - doc-13
  - doc-18
priority: high
type: enhancement
ordinal: 13000
workflow_history:
  - at: '2026-12-26T09:12:23Z'
    status: To Do
  - at: '2026-12-26T10:41:27Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让读者在查阅论文时能持续讨论、核对上下文并控制运行中的回复。复用 UI 1 已交付的选择菜单，统一整个 Agent 面板。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 会话列表、空状态、14px 消息和输入区采用统一 Tailwind 样式。切换会话、收放面板、往返设置后，草稿与附件仍归属正确的工程和会话。
- [ ] #2 选区提问、@ 引用与附件多选可预览、移除且不自动发送。附件、模型和思考等级菜单对齐，保留模型搜索、服务名、键盘导航与还焦。
- [ ] #3 流式回答、工具调用、来源和失败状态清晰可辨。阅读历史时不被强制拉到底部，补充与停止可用，停止后保留已收到的内容并清除未执行队列。
- [ ] #4 在 Electron 验证窄窗、长对话、未配置模型、Enter 发送、Ctrl+Enter 换行和停止恢复。受保护的写入仍需按原有权限规则确认。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
核对规格和会话状态归属，在本目录独立分支迁移 Agent 面板。实跑 Electron 回归并保存窄窗、回复、菜单预览，单独提交 PR 供审阅。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
从本目录 main 0aab557 建 feat/task-13-agent。Windows Electron 基线复现两项问题：@ 无匹配时按 Enter 仍进入发送；停止后未执行的补充被作为用户消息写入，下轮请求仍带上原文。沿用工程内 SessionDrafts、UI 1 菜单与原生 select，改用 Pi 本地自定义记录保存新取消的补充，原历史不重写。仅用受控服务。
<!-- SECTION:NOTES:END -->
