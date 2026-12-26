---
id: TASK-13
title: UI 3 · 完善 Agent 会话、输入与流式回复体验
status: Done
assignee:
  - codex
created_date: '2026-12-26T09:12:22Z'
updated_date: '2026-12-26T15:33:25Z'
field_updated_at:
  status: '2026-12-26T11:09:04.117Z'
  assignee: '2026-12-26T10:43:47.498Z'
  content: '2026-12-26T15:33:25.000Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/AgentMessage.tsx
  - app/src/renderer/session-drafts.ts
documentation:
  - doc-14
  - doc-10
  - doc-8
  - doc-13
  - doc-18
modified_files:
  - app/src/main/agent-service.ts
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/AgentReferences.tsx
  - app/src/renderer/agent.css
  - app/src/renderer/session-drafts.ts
  - app/src/shared/contracts.ts
  - app/tests/desktop-agent-model-electron.spec.ts
  - app/tests/desktop-agent-runtime-electron.spec.ts
  - app/tests/desktop.spec.ts
  - app/tests/reader-selection-electron.spec.ts
  - app/tests/session-drafts.spec.ts
priority: high
type: enhancement
ordinal: 13000
workflow_history:
  - at: '2026-12-26T09:12:23Z'
    status: To Do
  - at: '2026-12-26T10:41:27Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T11:09:04Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让读者在查阅论文时能持续讨论、核对上下文并控制运行中的回复。复用 UI 1 已交付的选择菜单，统一整个 Agent 面板。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 会话列表、空状态、14px 消息和输入区采用统一 Tailwind 样式。切换会话、收放面板、往返设置后，草稿与附件仍归属正确的工程和会话。
- [x] #2 选区提问、@ 引用与附件多选可预览、移除且不自动发送。附件、模型和思考等级菜单对齐，保留模型搜索、服务名、键盘导航与还焦。
- [x] #3 流式回答、工具调用、来源和失败状态清晰可辨。阅读历史时不被强制拉到底部，补充与停止可用，停止后保留已收到的内容并清除未执行队列。
- [x] #4 在 Electron 验证窄窗、长对话、未配置模型、Enter 发送、Ctrl+Enter 换行和停止恢复。受保护的写入仍需按原有权限规则确认。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
核对规格和会话状态归属，在本目录独立分支迁移 Agent 面板。实跑 Electron 回归并保存窄窗、回复、菜单预览，单独提交 PR 供审阅。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
从本目录 main 0aab557 建 feat/task-13-agent。Windows Electron 基线复现两项问题：@ 无匹配时按 Enter 仍进入发送；停止后未执行的补充被作为用户消息写入，下轮请求仍带上原文。沿用工程内 SessionDrafts、UI 1 菜单与原生 select，改用 Pi 本地自定义记录保存新取消的补充，原历史不重写。仅用受控服务。

独立 PR https://github.com/attackingjensen/paper-30min/pull/214，feat/task-13-agent → main，afc94b0。会话、空状态、14px 消息、输入和工具卡统一用 Tailwind。选区保留可编辑文本，预览和移除按范围处理，改写后转普通文字。文档与 Skill 可预览，PDF 可打开。上翻不强制追随，停止后保留回复片段与标明未执行的本地记录。旧版本已存为普通用户消息的补充不重写。
Windows Node 24。在 app/ 运行 npm run check:fast、check:architecture、check:lint:type-aware、check:dependencies、build 和 test:fast。718 项非桌面测试通过，授权、取消和写入保护回归通过。审计 5 项既有低中危，0 高危或严重项。oxfmt 检查 11 个改动文件通过。本地全仓命令报告 100 个无差异 CRLF 文件，按 Git 暂存内容 LF 检出后检查 258 个文件通过。
Electron 复跑 npx playwright test -c playwright.electron.config.ts -g "UI Agent|多服务模型|Pi 并发会话|Pi 工具真实|Agent 回复排版|模型含凭据的流|read_pdf 经真实|STE-95|Pi 原生对话|UI 页签切换|UI 面板独立滚动|R0 audit 选区提问|选区提问跟随会话|reader 跨句跨单元|reader 默认只读|reader 基线被外部推进|Pi 长任务停止"。修复减少动效和会话标题后 b1239d0 通过 25/26，隐藏标签导致面板收起时正文变窄。afc94b0 修复后在生产渲染构建复跑 -g "UI 面板独立滚动|UI 页签切换|Agent 回复排版|UI Agent|侧栏拖拽跟手"，7/7 通过。另实测 240px 面板、560px 窗口及 Ctrl+Enter、Enter、未配置模型、长对话、队列取消后重开和继续、PDF 来源、受保护修正发布。受控请求逐轮验证取消的补充未进入下一轮历史。截图在本地 task13/evidence。
仅用隔离工程与受控服务，无付费请求，未验安装包。本机只跑相关桌面专项，完整 Electron CI https://github.com/attackingjensen/paper-30min/actions/runs/51938990636 尚在运行。按用户要求保留开放 PR，未合并、未发布。

PR #214 用户验收补充：Agent 消息框点击后有内外两层焦点框。Electron 已复现，输入区外层高亮的同时 textarea 出现 2px 矩形轮廓。本次只修这一点并复验鼠标和键盘焦点。模型设置与思考内容分别另见 TASK-18、TASK-19。

补充修复 81f32b8。先在 b1d79c3 执行 Windows Electron 用例 UI Agent 窄窗键盘选择模型，内层 outline-style 实测 solid，预期 none。修复后鼠标点击、Tab 切换、Shift+Tab 返回、Esc 还焦均符合 doc-14。check:fast、生产构建、变更文件格式和 7 项桌面专项通过。复验命令 npx playwright test -c playwright.electron.config.ts -g "UI Agent|Agent 回复排版|UI 面板独立滚动|UI 页签切换|UI reduced-motion"。

2026-12-26 用户授权后，PR #214 按验证过的提交 81f32b8 压缩合入 main，结果 8da96ba。独立工作树分别构建 0aab557、81f32b8，复现并核实焦点、@ 不误发和停止后重开，判定 PASS+NOTES。草稿 4/4，Electron 专项首轮 22/23，一项因测试进程异常退出未得断言结果，复跑 Pi 并发会话 6/6 通过。https://github.com/attackingjensen/paper-30min/actions/runs/51942131037 两平台 CI 全绿，Windows Electron 全量 198 通过，3 项按 W2 跳过。合入时 GitHub CLI 遇到 EOF，回读 PR 已为 MERGED，已核对主干与验证版本文件树一致，已登记 merged，未发布。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #214 已合入 main（8da96ba）。统一 Agent 输入、会话及回复，修复重复焦点框、@ 无匹配误发、已取消的补充进入下轮请求及收起面板挤压正文。TASK-18 和 TASK-19 分别随 PR #217 和 #218 合入 main。
<!-- SECTION:FINAL_SUMMARY:END -->
