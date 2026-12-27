---
id: TASK-24
title: B1 · 并排打开不同文档并独立切换两栏页签
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T04:21:11Z'
updated_date: '2026-12-27T08:28:13Z'
field_updated_at:
  status: '2026-12-27T08:28:13.119Z'
  assignee: '2026-12-27T06:49:59.583Z'
  content: '2026-12-27T08:28:13.119Z'
labels: []
milestone: m-2
dependencies: []
references:
  - app/src/renderer/App.tsx
  - app/src/renderer/DocumentTabs.tsx
  - app/src/renderer/usePanelLayout.ts
  - app/tests/desktop.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/227
documentation:
  - doc-9
  - doc-6
  - doc-13
  - doc-14
decisions:
  - decision-10
modified_files:
  - app/src/renderer/App.tsx
  - app/src/renderer/DocumentPane.tsx
  - app/src/renderer/DocumentTabs.tsx
  - app/src/renderer/PdfReader.tsx
  - app/src/renderer/markdown.css
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/style.css
  - app/src/renderer/useMarkdownDocuments.ts
  - app/src/renderer/workspace.ts
  - app/tests/desktop.spec.ts
  - app/tests/pdf-import-electron.spec.ts
  - app/tests/workspace-electron.spec.ts
  - app/tests/workspace.spec.ts
type: feature
ordinal: 8000
workflow_history:
  - at: '2026-12-27T04:21:12Z'
    status: To Do
  - at: '2026-12-27T06:49:59Z'
    from: To Do
    status: In Progress
  - at: '2026-12-27T08:28:13Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有工作台一次只显示一个中栏文档。读者需要在论文旁查看笔记、精解或 PDF，保留两边各自的阅读位置和右侧 Agent 输入。沿用现有单栏体验，本项覆盖不同文档的打开与聚焦。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 正文、PDF、笔记或精解可任选不同页面左右并排，最多两个正文窗格。每栏独立管理页签、活动页和焦点，只展示自己的活动文档。分隔条可调宽，窗口变窄再拉宽仍保留两栏。
- [x] #2 普通打开优先复用当前栏已有视图，其次激活最近使用的实例，否则在当前栏打开。侧边打开以发起栏的另一侧为目标，按需分栏，优先复用已有页面，不擅自移动或复制。失败保留原布局和输入。
- [x] #3 切栏和切页不重置另一侧的阅读位置或输入，选区操作只作用于活动视图。右侧 Agent 的会话、附件、未发消息和进行中的回复不受影响。
- [x] #4 在 Windows Electron 用格式 2 工程实测单栏到双栏、左向与右向侧开、重复打开、打开失败、键盘焦点及窄窗，记录可见结果。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 feat/task-24-panes 分支建立按视图区分的双栏状态。先验证普通打开与侧开规则，再用格式 2 工程核对左右切换、失败、焦点、窄窗和 Agent 连续性。保留原有单栏存储兼容，完整现场恢复由 TASK-29 交付。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
独立验证 1d4f8c2 基准与 03c4faa 对照。工作区 2 个单测、6 个 Windows Electron 场景通过。左右侧开与重复打开不复制，正文和笔记位置分别保留 420、340，560 和 1440 像素均可操作。跨栏流式回复实收 1 次请求，附件与未发消息保留。旧 pdf-import-electron:533 基准通过，但新版连续两次在“定位原页”时留在正文。定位到同栏菜单归焦误取消待开 PDF，a37b77c 修正后原路径连续 4 次通过，加 9 项桌面与静态门禁、构建、2 项单测通过。早前中文参考 PDF 曾在首窗退出，重新在新 head 单 worker 通过。待新 head 独立验收与 CI。

PR #227 的 a37b77c 曾在 Windows CI 失败两项。原页定位独立复测 4/4 通过，但读取新文档期间仍可对旧笔记改名，desktop:2250 本机 5 次均误改旧文档。b8b14d7 仅暂停目标栏文件操作，并明确核对初始路径为 text/paper.pdf。pdf-import:638 先前仅等 unknown，提交中重开也会映射成该值，改为等待缺少任务号的具体诊断，仍检查 POST=1 和恢复。两例各 5/5，另 7 桌面通过。独立重构建、2 项单元、9 项桌面与 560/1440 截图通过。

b8b14d7 已由 PR #227 合入 main 1466463。由 #228 主干与此提交组成的待合树 9970b67 与最终主干字节相同，静态、构建、21 非桌面、12 桌面全过。CI 首次复测 220 通过、1 失败、3 个既有 W2 跳过。原 Pi 运行时用例以进程号检查命令结束后的子进程退出，该项本机原断言另连续 3/3 通过，未观察到残留。未更改进程工具或检查；同一提交重跑 Windows CI 成功，Ubuntu 成功，无阻塞意见。仅用受控服务，历史进程号故障原因未证实。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
工作区支持左右侧开、不同文档各自切页、活动栏焦点隔离和调宽。加载失败保留原布局、阅读位置和 Agent 输入；切文件期间阻止误改旧文件。
<!-- SECTION:FINAL_SUMMARY:END -->
