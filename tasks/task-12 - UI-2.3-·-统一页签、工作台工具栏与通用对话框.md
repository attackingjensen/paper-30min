---
id: TASK-12
title: UI 2.3 · 统一页签、工作台工具栏与通用对话框
status: To Do
assignee: []
created_date: '2026-12-26T09:12:16Z'
labels: []
milestone: m-0
dependencies:
  - TASK-11
references:
  - app/src/renderer/App.tsx
  - app/src/renderer/ui/Dialog.tsx
documentation:
  - doc-14
  - doc-2
  - doc-9
  - doc-13
priority: high
type: enhancement
ordinal: 12000
workflow_history:
  - at: '2026-12-26T09:12:20Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在 UI 2.2 的面板边界内统一文档切换与文件操作，避免切页后内容叠放和浮层遮挡。阅读专属工具栏由 TASK-2 负责。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 每个窗格只展示当前页签的内容。连续切换和关闭 PDF、笔记与正文时无重复叠放，页签选中态、焦点及关闭位置可辨，Agent 会话和附件不变。
- [ ] #2 工作台工具栏、更多菜单和通用文件弹窗复用 Tailwind 公共组件。菜单贴近触发点且不越界，长标题和多页签时仍能切换和关闭。
- [ ] #3 在 Electron 验证键盘导航、Esc 还焦、文件改名移动和未保存确认。误点遮罩不丢输入、不提交，取消后可继续编辑。
<!-- AC:END -->
