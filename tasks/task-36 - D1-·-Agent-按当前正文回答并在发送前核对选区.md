---
id: TASK-36
title: D1 · Agent 按当前正文回答并在发送前核对选区
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:40Z'
updated_date: '2026-12-27T06:56:39Z'
field_updated_at:
  status: '2026-12-27T06:50:03.984Z'
  assignee: '2026-12-27T06:50:03.984Z'
  content: '2026-12-27T06:56:39.328Z'
labels: []
milestone: m-4
dependencies: []
references:
  - app/src/main/agent-service.ts
  - app/src/main/chat-materials.ts
  - app/src/renderer/session-drafts.ts
  - app/tests/desktop-agent-model-electron.spec.ts
documentation:
  - doc-3
  - doc-6
  - doc-7
  - doc-10
  - doc-13
decisions:
  - decision-1
  - decision-2
  - decision-10
type: feature
ordinal: 20000
workflow_history:
  - at: '2026-12-27T06:37:41Z'
    status: To Do
  - at: '2026-12-27T06:50:03Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
读者选区提问目前以文本追加，Agent 的提示仍指向旧转录路径。需要在格式 2 工程中按当前正文阅读，保留选区来自哪一版的事实。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 普通讨论只提供当前页面和必要结构线索，按需读取当前版本的章节、句子、公式、表格和图注，标明降级内容。无需旧转录稿或完整 PDF，不自动附全文、写文件或登记核验。
- [ ] #2 选区含原句、所属单元、章节和必要邻文，译文另附译文摘录与对应原文。可预览、移除或补充，切页不替换，明确发送前不请求模型。
- [ ] #3 发送或补充消息前核对工程、正文与译文版本及摘录，变化时保留输入并提示重取。历史与分支保留当时版本和摘录，不把本地修正冒充来源。
- [ ] #4 用受控模型在 Windows Electron 核对纯 HTML 和 PDF 工程的实际请求、原译文切换、正文更新、会话重开及无模型时的历史访问。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 feat/task-36-context 分支将活动文档和选区版本随会话输入提交，主进程校验后按需读取正文。用受控模型核对实际请求、拒发、历史和分支。与 TASK-24 的交接点限于活动页和提问动作。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
原版 6609e99 的 npm audit 返回 5 项低中危、0 项高危及严重。Pi 固定 semver 7.8.5 使 M4 超出历史基线 1 项，单独核验仅对齐到项目已有的 7.8.6 的影响。
<!-- SECTION:NOTES:END -->
