---
id: TASK-11
title: UI 2.2 · 统一三栏工作台、侧栏导航与面板布局
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T09:12:13Z'
updated_date: '2026-12-26T15:33:21Z'
field_updated_at:
  status: '2026-12-26T09:31:37.813Z'
  assignee: '2026-12-26T09:16:37.842Z'
  content: '2026-12-26T15:33:21.201Z'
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
modified_files:
  - app/src/renderer/App.tsx
  - app/src/renderer/style.css
  - app/src/renderer/usePanelLayout.ts
  - app/tests/desktop.spec.ts
priority: high
type: enhancement
ordinal: 11000
workflow_history:
  - at: '2026-12-26T09:12:14Z'
    status: To Do
  - at: '2026-12-26T09:16:37Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T09:31:37Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让正文和 Agent 在调整窗口、拖拽及收放侧栏时保持清晰的边界与独立的阅读空间。以已确认的 D2 布局为准。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 左栏导航和顶部页签位于浅灰背景。阅读区与 Agent 各为四角 10px、边框 1px 的白色卡片，上下对齐、间距 8px，右侧及底部露出背景。
- [x] #2 导航、文件树和面板使用统一 Tailwind 样式。拖拽即时响应，两栏独立滚动，收起 Agent 后正文占满空间，恢复时保留阅读位置及会话。
- [x] #3 在 Electron 验证常规与窄窗下的导航、拖拽、键盘和减少动效。面板内容不遮圆角，主要操作可达，整页无横向溢出。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
沿用现有左右开关、尺寸偏好和独立会话。将工作台外框、侧栏与文件树迁到 Tailwind，按 D2 落实双白卡及窄窗可达性。在 Electron 检查拖拽、键盘、独立滚动、还原和减少动效。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR #212 · 082c598。Windows 生产构建、变更文件格式和 lint 通过。在 app/ 运行 playwright test -g "UI 面板|工作台真实文件树|侧栏拖拽|UI 工作台|UI reduced-motion"，两轮各 5/5。1440 和 1000 核对上下对齐、右下留白、10px 白卡、1px 边框、8px 间距。拖拽中即时响应、重启保留宽度。键盘开合并检查两栏独立滚动、草稿和位置。原生窗口验证到 560，390 用 Electron 视口模拟。

集成验证时类型感知 lint 报告两个面板方法解构不安全，4ed8546 改为独立回调。最终 check:fast、架构、类型感知 lint 和生产构建通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
工作台、导航及文件树迁到 Tailwind，双卡片独立滚动。窄窗按需覆盖 Agent，极窄时首屏收起两栏。专项验证通过，PR #212 已合入 main（0aab557）。
<!-- SECTION:FINAL_SUMMARY:END -->
