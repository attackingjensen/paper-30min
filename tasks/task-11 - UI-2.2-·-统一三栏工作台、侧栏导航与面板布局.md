---
id: TASK-11
title: UI 2.2 · 统一三栏工作台、侧栏导航与面板布局
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T09:12:13Z'
updated_date: '2026-12-26T09:17:25Z'
field_updated_at:
  status: '2026-12-26T09:16:37.842Z'
  assignee: '2026-12-26T09:16:37.842Z'
  content: '2026-12-26T09:17:25.481Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/App.tsx
  - app/src/renderer/usePanelLayout.ts
documentation:
  - doc-14
  - doc-9
  - doc-13
priority: high
type: enhancement
ordinal: 11000
workflow_history:
  - at: '2026-12-26T09:12:14Z'
    status: To Do
  - at: '2026-12-26T09:16:37Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让正文和 Agent 在调整窗口、拖拽及收放侧栏时保持清晰的边界与独立的阅读空间。以已确认的 D2 布局为准。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 左栏导航和顶部页签位于浅灰背景。阅读区与 Agent 各为四角 10px、边框 1px 的白色卡片，上下对齐、间距 8px，右侧及底部露出背景。
- [ ] #2 导航、文件树和面板使用统一 Tailwind 样式。拖拽即时响应，两栏独立滚动，收起 Agent 后正文占满空间，恢复时保留阅读位置及会话。
- [ ] #3 在 Electron 验证常规与窄窗下的导航、拖拽、键盘和减少动效。面板内容不遮圆角，主要操作可达，整页无横向溢出。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
沿用现有左右开关、尺寸偏好和独立会话。将工作台外框、侧栏与文件树迁到 Tailwind，按 D2 落实双白卡及窄窗可达性。在 Electron 检查拖拽、键盘、独立滚动、还原和减少动效。
<!-- SECTION:PLAN:END -->
