---
id: TASK-10
title: UI 2.1 · 统一首页、最近工程与新建入口
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T09:12:10Z'
updated_date: '2026-12-26T09:27:40Z'
field_updated_at:
  status: '2026-12-26T09:16:34.156Z'
  assignee: '2026-12-26T09:16:34.156Z'
  content: '2026-12-26T09:27:40.477Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/App.tsx
  - app/src/renderer/ArxivProjectDialog.tsx
documentation:
  - doc-14
  - doc-2
  - doc-4
  - doc-5
  - doc-12
modified_files:
  - app/src/renderer/App.tsx
  - app/src/renderer/ArxivProjectDialog.tsx
  - app/src/renderer/ProjectLocation.tsx
  - app/src/renderer/home.css
  - app/src/renderer/style.css
  - app/tests/desktop.spec.ts
priority: high
type: enhancement
ordinal: 10000
workflow_history:
  - at: '2026-12-26T09:12:11Z'
    status: To Do
  - at: '2026-12-26T09:16:34Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让首次使用和回到现有工程的读者都能快速开始阅读。覆盖首页到进入工作台，导入后的处理与恢复由 UI 5.1 承接。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 首页空状态与最近工程列表中的打开文件夹、从 PDF 或 arXiv 新建等入口清晰可达，长名称与路径不遮挡操作。
- [ ] #2 创建时可检查来源、名称和位置。重名、不可写或最近工程失效时能看懂原因并重新选择，不覆盖已有目录。
- [ ] #3 首页与创建表单使用统一 Tailwind 控件。在 Electron 验证新建、取消、重开和窄窗键盘操作，取消后焦点回到入口。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
保留现有创建流程与工程归属。复用 Tailwind 控件整理首页和两种创建表单，移除替代的首页样式。在 Electron 检查窄窗键盘、取消还焦、重名及无法访问时的恢复、新建与重开。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
独立工作树 cdcae20。复现创建错误只在遮罩后显示，改为表单内报告。生产构建、类型感知 lint、Knip 和 Electron 专项 11 项通过。两种入口共用位置和路径预览，窄窗已核对长名称、同名、重新选择及取消还焦。待主分支工作树集成复验。
<!-- SECTION:NOTES:END -->
