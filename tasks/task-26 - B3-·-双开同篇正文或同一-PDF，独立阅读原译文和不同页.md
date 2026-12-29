---
id: TASK-26
title: B3 · 双开同篇正文或同一 PDF，独立阅读原译文和不同页
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T04:21:46Z'
updated_date: '2026-12-29T02:14:05Z'
field_updated_at:
  status: '2026-12-27T08:29:02.712Z'
  assignee: '2026-12-27T08:29:02.712Z'
  content: '2026-12-29T02:14:05.635Z'
labels: []
milestone: m-2
dependencies:
  - TASK-24
references:
  - app/src/renderer/App.tsx
  - app/src/renderer/PdfReader.tsx
  - app/src/renderer/reader/ResultMarks.tsx
  - app/src/main/results/queries.ts
  - app/tests/desktop-pdf-electron.spec.ts
  - app/tests/reader-results-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/233
documentation:
  - doc-9
  - doc-6
  - doc-7
  - doc-8
  - doc-11
  - doc-13
decisions:
  - decision-10
type: feature
ordinal: 10000
workflow_history:
  - at: '2026-12-27T04:21:49Z'
    status: To Do
  - at: '2026-12-27T08:29:02Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有正文按工程保存位置，PDF 按文件保存位置。成果扫描会取消同工程上一次查询，批注和成果高亮也使用窗口共享的名称。双开后需保证每侧阅读和定位独立。PDF 与正文自动同步留给阶段 E。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 明确选择在新视图中打开才在对侧创建并聚焦独立副本。原视图位置不变，普通打开仍按当前栏和最近使用顺序复用。
- [ ] #2 同篇正文可分别显示原文和译文或不同段落。选区、提问、脚注、批注和成果定位只作用于目标视图。任一侧刷新或关闭不清除另一侧标记或取消其有效查询，同版本同语言不重复启动翻译。
- [ ] #3 同一 PDF 的页码、缩放、旋转和滚动各自独立。快速切换页签、手动翻页后迟到的位置更新不抢回视口，原始文件不变。
- [ ] #4 在 Windows Electron 用同一格式 2 工程双开正文与双开 PDF，验证两侧同时显示高亮、切换语言、关闭一侧、切到笔记再返回第 2 页，核对实际页码、请求数和位置。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
复用双栏工作区，引入显式新视图动作。按实例隔离正文和 PDF 位置、缩放与标记，避免重复查询和翻译。用同一工程验证同时高亮与双 PDF 返回页码。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
已在 02fdef4 复现并修复同工程两次成果扫描互相取消，6 项非桌面通过。后续按页签身份保存阅读现场，旧文件路径偏好保留兼容。

42827d9 静态、33 非桌面和 16 Windows 桌面通过。双 PDF 各自第 1、2 页，100% 与 150%+90度，纵向 182、横向 45，切换笔记后保留，原件字节一致。双栏同正文滚动 314 和 652，同目标并发仅 1 次启动、2 次正文、1 次元数据。正补验失焦后异步返回的成果定位。

合入已交付的页签移动及会话头 45c3792 后本地提交 ace3302。静态、架构、生产构建、25 项相关非桌面及 16 项 Windows Electron 通过，包含同工程双开原译文和原始 PDF、选区提问及脚注、快速切换、双开共用翻译请求。交独立验收。

Ready PR #233，头 5cf785a。独立在 ace3302 确认挂起两份成果查询后关闭一栏，不取消另一栏有效响应；迟到的批注不会清除另一侧译文选区，提问保留原文与译文版本。两栏同时切中文 1 次启动，2 正文和 1 元数据。同 PDF 左页 1 110% 正向 y=127，右页 2 175% 转 90° x=63 y=1638，笔记往返与关闭一侧均保持，8424 字节原件完全相同。原窄窗拖动夹具在 3 轮中第 2 轮失败，CSS 缩窗动画中取点相对最终左缘 19.28px，超过 18px 触发区。原坐标回放 2/2 失败，等侧栏实际过渡结束后仍按原 4% 取点，距边 6.5px，滚动 166→0，2/2 通过。最终 420/560 原例各跑两轮共 4/4，焦点、可见性和顺序断言保留。
<!-- SECTION:NOTES:END -->
