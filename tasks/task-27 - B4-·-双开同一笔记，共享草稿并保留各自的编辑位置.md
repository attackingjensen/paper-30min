---
id: TASK-27
title: B4 · 双开同一笔记，共享草稿并保留各自的编辑位置
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T04:21:51Z'
updated_date: '2026-12-29T15:40:28Z'
field_updated_at:
  status: '2026-12-29T14:26:54.102Z'
  assignee: '2026-12-27T09:02:44.061Z'
  content: '2026-12-29T15:40:28.774Z'
labels: []
milestone: m-2
dependencies:
  - TASK-24
references:
  - app/src/renderer/useMarkdownDocuments.ts
  - app/src/renderer/MarkdownDocument.tsx
  - app/src/renderer/App.tsx
  - app/tests/desktop.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/235
documentation:
  - doc-9
  - doc-2
  - doc-8
  - doc-13
  - doc-14
decisions:
  - decision-10
modified_files:
  - app/src/renderer/App.tsx
  - app/src/renderer/MarkdownDocument.tsx
  - app/src/renderer/markdown.css
  - app/src/renderer/useMarkdownDocuments.ts
  - app/tests/desktop.spec.ts
  - app/tests/markdown-views-electron.spec.ts
type: feature
ordinal: 11000
workflow_history:
  - at: '2026-12-27T04:21:53Z'
    status: To Do
  - at: '2026-12-27T09:02:44Z'
    from: To Do
    status: In Progress
  - at: '2026-12-29T14:26:54Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有 Markdown 草稿按文件共享，编辑视图按页签保存。读者需要让同一篇笔记在一侧编辑、另一侧阅读，避免同时输入、外部修改或关闭一侧时误丢内容。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 明确新开视图后，两栏显示同一份最新笔记和冲突状态。两边的光标、选区、阅读或编辑模式和滚动位置独立，输入法组合期间另一侧更新不打断输入。
- [x] #2 外部变化与本地编辑冲突时保留双方。保存、继续编辑或丢弃的结果在两侧一致，不发生重复覆盖。关闭一个副本不丢弃仍在使用的草稿，关闭最后一个视图时保护未保存内容。
- [x] #3 改名、移动后所有相关页签跟随新路径。文件缺失仍保留页签、路径和草稿，提供放回后重试、另开或关闭的选择。同名文件跨工程隔离。
- [x] #4 在 Windows Electron 核对双开笔记、组合输入、保存中切栏、外部冲突、移走再放回和关闭副本，记录两栏状态、实际落盘内容及未能实测的输入法范围。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以工程与文件路径共享唯一笔记草稿，以视图标识分别保存编辑状态。优先纳入 B3 的共用开视图接口，独立验证输入法组合、冲突、改名与关闭副本，记录实际磁盘内容和未覆盖的输入法。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
完成两栏共享草稿与独立视图实现。首轮 6 项 Windows 专项和 26 项非桌面通过，Chromium CDP 模拟 IME，未覆盖系统原生候选窗。旧开发基线 30 项扩展回归中窄窗拖动和 PDF 返页偶发失败，最新阅读树已复测通过。评审指出另一侧撤销可能改变组合期间的混合换行，继续复现和补验。

相同工程 A\r\nB\nC 左侧删除末段前 LF，另一侧拼音组合期间左侧撤销，原版本落盘把该 LF 改成了 CRLF。70f2013 按共享草稿原始换行合入，实测磁盘为 A\r\nB\nC拼，组合输入两场景三轮全过。独立复核 16 项受控 Windows 桌面、30 项非桌面通过，含后台副本保留选区、独立撤销、组合期间切后台与关闭来源副本，以及改名、移走恢复和两侧处理外部冲突。仅模拟 Chromium 组合，不代表所有 Windows 原生输入法。

在 c3a7b95 合流后的首次 22 非桌面通过，19 Windows 中 18 通过，原有保存中切换笔记用例定位到 2203 而非 1000。真实 CodeMirror 延迟键入测量回放发现切换前已由 1000 回到 2203，快照与恢复都是 2203；同帧先设置 1000 并切走对照 3/3 均恢复 1000。确认 AxyB 呈现并在浏览器渲染帧模拟手动滚动后，旧断言和实际落盘复验均通过，继续独立核对。

Ready PR #235，83f2ce4（c3a7b95 之上）。最终测试在确认 AxyB 后的浏览器渲染帧设置滚动位置，确认 1000 后切换与往返设置仍为 1000，改名后实际落盘 AxyzwB。对照旧夹具先红，最终版重复 3/3，性能采样模式 1/1，7 项双开专项加 3 项独立场景均过。类型、lint、floor、Git 字节格式与独立增量审查通过。

PR #235 在 83f2ce4 的 Windows CI 52433986400 出现移走文件后末视图关闭未请求确认，Ubuntu 通过。独立合流回归原本通过。按焦点切换与关闭另一副本同一事件重放，发现旧视图列表在关闭期间把已删除的副本重新登记，使最后一次关闭误判仍有其他副本。保留最后视图保护并回归。

d9ad4cb 的旧页签同步在工作区提交关闭前跳过已接受关闭的视图，视图从页签列表消失后释放标记。按 CI 原鼠标点击路径单独复试 4 次均保留最后一栏的继续编辑、明确放弃和磁盘内容检查。强化回归在同一浏览器任务激活和关闭后台副本，旧版漏掉确认，修后通过。Windows 单进程桌面 19 项、非桌面 22 项、类型、架构、lint、凭据与格式通过。

PR #235（d9ad4cb）通过最终增量独立审查与 Electron CI 52539079634 的 Ubuntu、Windows 检查，已合入 main 76aaa3f。Windows 专项 9、桌面 260 通过，仅 W2 既有 3 项环境跳过。独立验收在两分支合流树 5892971 通过 33 项非桌面与 45 次 Windows Electron 执行，含四个关键场景各两轮。合流版全跑 @good，24 非桌面、32 Windows 通过，另测 10 个窗口宽度均无锚点偏移。两栏改名后磁盘保留 AxyzwB，组合输入与另一侧撤销后混合换行精确保留为 A\r\nB\nC拼。移走文件后继续编辑可见原文xyz，放弃不改磁盘原文xy。分别复验后台选区、独立撤销、外部冲突、保存中换栏和同名文件跨工程隔离。Windows 用 Chromium CDP 模拟组合输入，未覆盖原生输入法候选窗。

最终集成 015035c。隔离工作树全新 npm ci，npm run check:full 通过。非桌面 757/757，Windows Electron 双进程 268 通过、3 项 W2 真实模型环境跳过、0 失败，报告未发现不稳定用例。主线 CI 52552208981 首轮 Ubuntu、Windows 均通过。合并树 293 个文件格式通过，凭据检查通过。依赖审计 572 项，无高危或严重项，2 个低危与 2 个中危涉及的包版本与本批改动前相同。最终回归覆盖共享草稿、重复打开、放回重试和末视图保护。输入法为 Chromium CDP 模拟，未覆盖原生候选窗。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
同一笔记可双开，草稿、保存和冲突状态共享，光标、选区、滚动和阅读或编辑模式分别保留。改名移动同步两栏，文件缺失可保留草稿重试或另开。修复组合输入与另一栏撤销时换行变化、快速关闭副本后跳过最后视图未保存确认。
<!-- SECTION:FINAL_SUMMARY:END -->
