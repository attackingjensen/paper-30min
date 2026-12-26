---
id: TASK-14
title: UI 4 · 改善正文排版、阅读导航、翻译与选区交互
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T09:12:28Z'
updated_date: '2026-12-26T13:25:34Z'
field_updated_at:
  status: '2026-12-26T12:34:35.306Z'
  assignee: '2026-12-26T12:01:33.940Z'
  content: '2026-12-26T13:25:34.140Z'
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
  - at: '2026-12-26T12:01:33Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T12:17:01Z'
    checked: {ac: [1, 2, 3]}
  - at: '2026-12-26T12:34:35Z'
    from: In Progress
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让读者在长文、译文和批注之间往返时保留阅读上下文。独立原文修正及阅读工具栏精简沿用 TASK-2，覆盖两者的交接。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 正文、目录、进度及来源提示使用统一 Tailwind 视觉规范。正文维持 15px、1.75 倍行高和约 860px 最大宽度，宽表与公式局部滚动。
- [x] #2 目录跳转、切换语言、翻译等待与失败恢复、切页及重开后，当前位置和进度可辨，阅读锚点按规格恢复。
- [x] #3 在 Electron 用长文验证跨段选区、批注、成果回链及向 Agent 提问。选区工具不越界，传递上下文时不重复添加、不自动发送。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 feat/reader-14-2 先完成 TASK-14。核对阅读位置与选区归属，按 doc-14 迁移阅读界面，实跑长文、翻译、选区与回链。验证后再衔接 TASK-2。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线 8da96ba。Windows Electron 的 reader-electron、reader-position-electron 与 reader-selection-electron 共 24 项通过。另以 complexFiles(80) 定位第 40 段，段中切设置返回时偏移反向，跨段点批注后表单在屏外。现有 scanResultCards 尚未接入正文。按原有锚点恢复，缓存语言只读，正文与 Markdown 回链均核对原摘录。

feat/reader-14-2 已完成阅读改动。Windows 真实 Electron：样式、选区、来源 21 项通过。集成后长文复制、批注、成果双向回链、窄窗、提问只追加一次、目录跳转、语言恢复和失败重试均通过。初测渐进翻译提示收起后文末二次滚动，修复后 reader-position-electron 与 translation-electron 的段中切语言、语言切换渐进阅读各连过两轮。使用本机受控翻译服务。后续与 TASK-2 同 PR 回归。

PR #216 补验。Windows CI 51948371730 目录跳转超时，原用例本机重复 5 次中失败 1 次。对照记录显示 Esc 早于弹层打开，焦点检查提前成立，第二次点击反而关闭目录。沿用原分支补充菜单显示、关闭断言。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已交付 https://github.com/attackingjensen/paper-30min/pull/216 ，feat/reader-14-2 → main，aa8cd45。目录、进度、来源、控件与正文排版统一。段中切语言、栏宽动画、重开按可见正文恢复，只读译文缓存。选区可写批注、一次追加给 Agent、复制链接及与笔记双向跳转。Windows 生产构建后 npm run test:electron -- reader- translation-electron 共 78 项通过，含宽表与公式、长文跨段和双向定位、停止后重开、窄窗选区和失败重试。早期窄窗过渡及启动失败均已复验通过。npm run test:fast 719 项通过。仅用隔离工程和受控服务，未验付费模型、安装包；完整 CI https://github.com/attackingjensen/paper-30min/actions/runs/51948371730 进行中。未合并、未发布。

PR #216 后续修复 072dfe0。原 CI 51948371730 的目录测试在菜单展开前按 Esc，造成第二次点击关闭菜单。仅补菜单可见及隐藏断言，保留原有焦点、跳转与进度检查和超时。本机 npm run test:electron -- reader-position-electron -g 目录跳转聚焦 --repeat-each=15 --trace=on 连续 15 次通过，阅读位置套件 8 项通过，check:fast 和文件格式检查通过。https://github.com/attackingjensen/paper-30min/actions/runs/51951431884 两项均通过。Windows 第 156 项目录用例通过，桌面回归 202 通过、3 环境跳过、0 失败。未合并。

PR #216 于 2026-12-26 合入 main，提交 4f5404f。与 #215 有三个共改文件，无冲突。独立 Windows Electron 对照验证通过（8da96ba 9 项、072dfe0 13 项）。基于最新主干 83587ad 试合并后，生产构建、17 项翻译和工程变更契约、6 项阅读与翻译 Electron 回归通过。已核对远端合并提交文件树与试合并结果一致，已登记 merged，未发布。
<!-- SECTION:FINAL_SUMMARY:END -->
