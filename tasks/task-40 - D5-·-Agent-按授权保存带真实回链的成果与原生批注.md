---
id: TASK-40
title: D5 · Agent 按授权保存带真实回链的成果与原生批注
status: To Do
assignee: []
created_date: '2026-12-27T06:37:58Z'
labels: []
milestone: m-4
dependencies:
  - TASK-38
references:
  - app/src/main/agent-tools.ts
  - app/src/main/annotations/commands.ts
  - app/src/main/results/queries.ts
  - app/tests/reader-results-electron.spec.ts
documentation:
  - doc-2
  - doc-8
  - doc-10
  - doc-13
decisions:
  - decision-1
  - decision-10
type: feature
ordinal: 24000
workflow_history:
  - at: '2026-12-27T06:38:01Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
读者希望将明确选中的讨论保存为笔记、精解、记忆卡片或批注。沿用 TASK-21、22 已交付的回链及批注校验，避免生成失真的引用。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 仅按当次明确要求写入指定普通路径或授权范围内的批注。Markdown 引用能回到实际原译文范围，临时成果未正式保存不入卡，批注与笔记可独立删除。
- [ ] #2 已有文件先读后改，保护外部改动和未保存草稿。正文、选区或文件基线过期时保留双方并说明原因，不覆盖受管数据。
- [ ] #3 读者能从工具卡核对实际路径、修改与失败，普通讨论、拒绝、停止和无权分支不新增写入或收费请求。
- [ ] #4 受控 Windows Electron 核对新建、更新、冲突、重开及成果双向跳转，比较工具报告、文件和批注记录。
<!-- AC:END -->
