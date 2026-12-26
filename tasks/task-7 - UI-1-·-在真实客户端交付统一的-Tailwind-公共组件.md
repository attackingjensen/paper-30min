---
id: TASK-7
title: UI 1 · 在真实客户端交付统一的 Tailwind 公共组件
status: To Do
assignee: []
created_date: '2026-12-26T06:58:34Z'
labels: []
milestone: m-0
dependencies:
  - TASK-5
  - TASK-6
references:
  - app/src/renderer/ui/Button.tsx
  - app/src/renderer/ui/tokens.css
documentation:
  - doc-14
  - doc-17
decisions:
  - decision-10
priority: high
type: enhancement
ordinal: 7000
workflow_history:
  - at: '2026-12-26T06:58:36Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
统一公共控件，让各页面复用同一套设计标准。全量迁移是里程碑完成条件，公共组件交付时同步清理对应旧规则。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 生产构建本地加载 Tailwind 样式。颜色、字号、间距、圆角、焦点与动效共用一套设计变量，预留主题能力，亮色显示符合已确认的 doc-14。
- [ ] #2 真实业务界面使用统一按钮、字段、选择、弹窗与反馈组件，清退已替换的旧规则，不保留双轨公共组件。
- [ ] #3 在 Electron 验证键盘选择、焦点恢复、遮罩保护、窄窗口、减少动效及正文排版无意外变化，记录性能对照、证据和限制。
<!-- AC:END -->
