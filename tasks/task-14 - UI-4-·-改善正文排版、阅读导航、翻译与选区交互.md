---
id: TASK-14
title: UI 4 · 改善正文排版、阅读导航、翻译与选区交互
status: To Do
assignee: []
created_date: '2026-12-26T09:12:28Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/reader/TranslationControls.tsx
  - app/src/renderer/reader/SourcePanel.tsx
documentation:
  - doc-14
  - doc-3
  - doc-6
  - doc-7
  - doc-8
  - doc-9
priority: medium
type: enhancement
ordinal: 14000
workflow_history:
  - at: '2026-12-26T09:12:30Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让读者在长文、译文和批注之间往返时保留阅读上下文。独立原文修正及阅读工具栏精简沿用 TASK-2，覆盖两者的交接。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 正文、目录、进度及来源提示使用统一 Tailwind 视觉规范。正文维持 15px、1.75 倍行高和约 860px 最大宽度，宽表与公式局部滚动。
- [ ] #2 目录跳转、切换语言、翻译等待与失败恢复、切页及重开后，当前位置和进度可辨，阅读锚点按规格恢复。
- [ ] #3 在 Electron 用长文验证跨段选区、批注、成果回链及向 Agent 提问。选区工具不越界，传递上下文时不重复添加、不自动发送。
<!-- AC:END -->
