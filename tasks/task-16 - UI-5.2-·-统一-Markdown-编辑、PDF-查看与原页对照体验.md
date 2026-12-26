---
id: TASK-16
title: UI 5.2 · 统一 Markdown 编辑、PDF 查看与原页对照体验
status: In Progress
assignee: []
created_date: '2026-12-26T09:12:37Z'
updated_date: '2026-12-26T13:45:44Z'
field_updated_at:
  status: '2026-12-26T13:45:44.214Z'
  content: '2026-12-26T13:45:44.214Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/MarkdownDocument.tsx
  - app/src/renderer/PdfReader.tsx
documentation:
  - doc-14
  - doc-2
  - doc-8
  - doc-9
  - doc-11
  - doc-13
priority: medium
type: enhancement
ordinal: 16000
workflow_history:
  - at: '2026-12-26T09:12:39Z'
    status: To Do
  - at: '2026-12-26T13:45:44Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让读者在笔记与原页间切换时保持编辑和阅读现场。覆盖应用自有工具栏、内容容器及异常提示，保留第三方编辑器与查看器必需样式。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Markdown 阅读、编辑和分栏视图使用统一 Tailwind 控件。切换页签保留草稿，外部修改、保存失败及关闭未保存内容时可核对或继续编辑。
- [ ] #2 PDF 加载、翻页、缩放、旋转、原页定位和返回入口清晰可用，无法打开或定位时说明原因并保留可用的阅读现场。
- [ ] #3 在 Electron 检查图文、公式、长笔记与多页 PDF。窄窗与调整面板后工具仍可达，编辑器快捷键、滚动、阅读位置与焦点恢复正常。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
基于 TASK-15 验收提交。分开改 Markdown、PDF 查看和正文定位；主工作树统一接入页签，来源使用已保存快照和真实页码，恢复阅读、窄窗与错误行为用 Electron 验收。"2026-12-26T13:45:39.297Z	15	区分重试和原任务恢复	受理结果不明时须避免重复收费。重开测试改用新窗口定位按钮	evidence/15-recovery-before.log, evidence/15-confirm.log, evidence/15-fast.log	受控服务复测通过
<!-- SECTION:PLAN:END -->
