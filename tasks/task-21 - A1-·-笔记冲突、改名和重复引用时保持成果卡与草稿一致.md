---
id: TASK-21
title: A1 · 笔记冲突、改名和重复引用时保持成果卡与草稿一致
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T02:21:53Z'
updated_date: '2026-12-27T03:33:44Z'
field_updated_at:
  status: '2026-12-27T03:31:45.666Z'
  assignee: '2026-12-27T03:33:44.599Z'
  content: '2026-12-27T03:33:44.599Z'
labels: []
milestone: m-1
dependencies: []
references:
  - app/src/renderer/useMarkdownDocuments.ts
  - app/src/main/results/scan.ts
  - app/src/renderer/reader/ReaderResults.tsx
  - app/tests/reader-electron.spec.ts
documentation:
  - doc-2
  - doc-6
  - doc-8
  - doc-13
decisions:
  - decision-10
type: enhancement
ordinal: 5000
workflow_history:
  - at: '2026-12-27T02:21:55Z'
    status: To Do
  - at: '2026-12-27T03:31:45Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-4 盘点发现 #216 已能合并重复链接和打开指定引用，#219 已保护笔记草稿。仍需保证读者编辑笔记、遇到外部修改或整理文件后，返回正文看到的成果与有效草稿或磁盘版本一致。沿用现有单栏和扫描能力，已满足的行为只补验收证据。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 普通路径的未保存草稿优先于磁盘，外部修改冲突保留双方且只展示草稿一组卡。保存后使用新基线，丢弃后回到磁盘内容，旧扫描迟到不回滚。
- [ ] #2 同文件、同规范锚点和语言视图合成一卡，保留每次位置与次数。不同范围、视图或文件不混合。首个有效引用决定摘录，删去最后一个有效引用后撤卡并保留无效项诊断。
- [ ] #3 改名或移动后卡片和打开的文档跟随新路径，复制后各自独立。临时成果不入卡，正式保存到普通目录才出现。编辑或删除笔记链接不改动原生批注。
- [ ] #4 在同一格式 2 工程以 Windows Electron 验证编辑、冲突、保存或丢弃、文件变动后返回正文，并用受控时序核对迟到结果。记录实际卡片、草稿和磁盘差异及限制。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
前置：独立工作树核对 doc-2/6/8/13 与 decision-10，先用 Windows Electron 复现。独立工作：对照扫描契约，同时做同工程桌面验收。共享状态：分支、测试配置和产物均隔离。最小拆分：同一笔记的冲突、丢弃、移动串行验证，单独控制旧扫描返回顺序。复验后提交一个 PR。
<!-- SECTION:PLAN:END -->
