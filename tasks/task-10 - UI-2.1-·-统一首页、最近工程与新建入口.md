---
id: TASK-10
title: UI 2.1 · 统一首页、最近工程与新建入口
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T09:12:10Z'
updated_date: '2026-12-26T15:33:19Z'
field_updated_at:
  status: '2026-12-26T09:32:20.940Z'
  assignee: '2026-12-26T09:16:34.156Z'
  content: '2026-12-26T15:33:19.282Z'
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
  - at: '2026-12-26T09:32:20Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让首次使用和回到现有工程的读者都能快速开始阅读。覆盖首页到进入工作台，导入后的处理与恢复由 UI 5.1 承接。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 首页空状态与最近工程列表中的打开文件夹、从 PDF 或 arXiv 新建等入口清晰可达，长名称与路径不遮挡操作。
- [x] #2 创建时可检查来源、名称和位置。重名、不可写或最近工程失效时能看懂原因并重新选择，不覆盖已有目录。
- [x] #3 首页与创建表单使用统一 Tailwind 控件。在 Electron 验证新建、取消、重开和窄窗键盘操作，取消后焦点回到入口。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
保留现有创建流程与工程归属。复用 Tailwind 控件整理首页和两种创建表单，移除替代的首页样式。在 Electron 检查窄窗键盘、取消还焦、重名及无法访问时的恢复、新建与重开。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
独立工作树 cdcae20。复现创建错误只在遮罩后显示，改为表单内报告。生产构建、类型感知 lint、Knip 和 Electron 专项 11 项通过。两种入口共用位置和路径预览，窄窗已核对长名称、同名、重新选择及取消还焦。待主分支工作树集成复验。

整合至 PR #212 的 9f4052c，复核图标和窄窗样式。Windows 在 app/ 执行 playwright test -g "UI 首页|UI 创建工程弹窗|arxiv-import renderer|从真实创建入口|默认位置与单次位置|最近工程登记失败时保留|选择取消、复制源消失" 11/11。集成生产构建及 8 项 Electron 联测通过，含 390px 视口、键盘取消还焦、失效最近工程重选、同名不覆盖、默认位置失效、复制与重开。原生选择器和网络用受控替身，无付费上传。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
首页和最近工程使用统一控件。PDF 与 arXiv 共用位置、默认目录与路径预览。重名时保留输入，能修改位置重试。整合验证通过，PR #212 已合入 main（0aab557）。
<!-- SECTION:FINAL_SUMMARY:END -->
