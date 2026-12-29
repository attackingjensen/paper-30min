---
id: TASK-30
title: B7 · 默认保留未发布的修正与冲突草稿，重开时核对版本
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T04:22:42Z'
updated_date: '2026-12-29T17:43:41Z'
field_updated_at:
  status: '2026-12-29T17:35:11.929Z'
  assignee: '2026-12-29T17:35:11.929Z'
  content: '2026-12-29T17:43:41.425Z'
labels: []
milestone: m-2
dependencies:
  - TASK-29
references:
  - app/src/renderer/reader/correction-draft.ts
  - app/src/renderer/reader/ConflictHost.tsx
  - app/src/renderer/useMarkdownDocuments.ts
  - app/tests/reader-correction-electron.spec.ts
  - app/tests/reader-conflict-electron.spec.ts
documentation:
  - doc-9
  - doc-16
  - doc-2
  - doc-3
  - doc-6
  - doc-13
  - doc-14
decisions:
  - decision-10
type: feature
ordinal: 14000
workflow_history:
  - at: '2026-12-27T04:22:45Z'
    status: To Do
  - at: '2026-12-29T17:35:11Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
目前关闭正文页签时可取消或放弃未发布修正。读者需要暂时离开修正、来源合并或笔记冲突处理，重开后能取回自己的输入。复用 B6 已建立的恢复会话。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 关闭未发布修正或冲突页时默认保留恢复草稿，也可取消关闭或明确放弃该实例的输入。保留不等于发布或覆盖文件，丢弃不误删其他视图、其他恢复会话或仍在使用的共享草稿。
- [ ] #2 重开、搬迁或异常退出后可取回最后完整保存的草稿与冲突选择。复核正文版本、来源候选与文件基线。基线变化先展示草稿和差异，不能自动套用旧选择、覆盖磁盘或发布。
- [ ] #3 保存失败或恢复数据损坏时明确提示，上一份完整记录仍可使用，提供复制或导出可取回内容的途径。不得因恢复失败清空输入。
- [ ] #4 在 Windows Electron 复验默认保留、取消和明确丢弃，覆盖原文修正、来源冲突及 Markdown 外改冲突。对照保存中断、外部版本推进和恢复失败前后的输入、磁盘与当前正文。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 B6 会话中独立保存草稿索引与实际载荷，完整核对后再换恢复指针。按视图保留原文修正和来源冲突，Markdown 同文件共享。关闭默认保留，并提供取消、明确放弃和失败时复制。重启或搬迁时复核基线，旧选择不得自动套用。用中断、损坏、外部版本前进和 Windows Electron 关闭、重开验证三类输入与磁盘的一致性。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
B6 已合，按恢复会话实现独立输入、逐实例关闭和恢复。来源冲突不再随每次选择改写共享候选，发布前用本视图完整选择复算；arXiv、PDF 重解析、合并和冲突候选定向 73/73。工作区存储契约初验 24/24，继续桌面和故障复验。
<!-- SECTION:NOTES:END -->
