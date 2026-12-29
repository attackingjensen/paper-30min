---
id: TASK-25
title: B2 · 用拖动和键盘整理页签、跨栏移动与分栏
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T04:21:41Z'
updated_date: '2026-12-29T15:40:24Z'
field_updated_at:
  status: '2026-12-29T01:19:50.700Z'
  assignee: '2026-12-27T08:28:50.983Z'
  content: '2026-12-29T15:40:24.927Z'
labels: []
milestone: m-2
dependencies:
  - TASK-24
references:
  - app/src/renderer/DocumentTabs.tsx
  - app/src/renderer/App.tsx
  - app/tests/desktop.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/231
documentation:
  - doc-9
  - doc-14
  - doc-13
decisions:
  - decision-10
modified_files:
  - app/src/renderer/App.tsx
  - app/src/renderer/DocumentPane.tsx
  - app/src/renderer/DocumentTabs.tsx
  - app/src/renderer/reader/CorrectionPage.tsx
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/style.css
  - app/src/renderer/useTabDrag.tsx
  - app/src/renderer/workspace.ts
  - app/tests/workspace-electron.spec.ts
  - app/tests/workspace.spec.ts
type: feature
ordinal: 9000
workflow_history:
  - at: '2026-12-27T04:21:45Z'
    status: To Do
  - at: '2026-12-27T08:28:50Z'
    from: To Do
    status: In Progress
  - at: '2026-12-29T01:19:50Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
读者需要整理已打开的文档，移动时继续使用原来的页签和阅读现场。现有页签已有键盘选择与关闭，需补齐重排、移动及分栏。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 拖回本栏页签条只改变顺序，拖到对侧移动整个页签。单栏时只有明确的左右分栏区域才创建另一栏。取消拖动或落在无效区域不改变布局。
- [x] #2 使用菜单或键盘也能重排、跨栏移动及向左右分栏。完成后焦点可见，原页签的输入、阅读位置与文档身份不丢失，不产生多余副本。
- [x] #3 移动或关闭最后一页后收起空栏，全部关闭显示空工作区。取消关闭保留页签与输入，关闭后台页不抢走活动栏焦点。
- [x] #4 在 Windows Electron 用实际拖动和键盘分别验证重排、跨栏、取消、空栏收尾和窄窗操作，记录移动前后页签数量、焦点、位置和草稿。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以页签实例为移动单位，统一键盘、菜单、指针拖放的重排和分栏规则，保留输入与阅读位置。Windows 隐藏窗口验证真实拖动与取消、空栏收尾、焦点和窄窗。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
单 worker 隐藏 Electron 已验证实际拖动、取消、左右分栏、跨栏、窄窗、阅读位置及修正和冲突输入保留。复现后台还原修正页抢焦点，针对主动进入与被动恢复区分处理。

复现修正草稿随页签恢复时段落抢焦点。改为读者明确进入修正页才请求焦点，拖动槽卸载取消帧并恢复滚动，4 项 Windows 桌面回归通过。420px 下拖动时关闭来源窗格的场景原实现也通过，作为回归保护。与 #230 合流 e505689 保留选中目标和焦点意图，静态、构建与 4 项工作区契约通过。

独立反例在单栏剩余页签时复现拖动 Delete 遮罩滞留。ef9e44f 按原实例是否仍在该栏撤销预览、动画并恢复滚动。正式 Windows 隐藏窗口工作区 12/12，另两条独立反例 2/2。最终独立复验 7 项桌面、两条反例均通过。背景失效落点不影响 Agent 草稿，再拖仍可分栏。PR #231 等待双平台 CI。

最终 ef9e44f。实测 3 个页签 2+1 → 1+2 → 3，未增加副本。Markdown 滚动 340px、原文 420px、PDF 第 2 页和冲突、修正草稿保持。420px、560px、1440px 窗口涵盖边缘滚动、菜单、键盘和无效落点。独立 7+2 Windows 桌面，主控工作区 4 非桌面+12 桌面、原失败独立脚本 2/2。两平台 CI 52087342977 Ubuntu 732，Windows 9+234 通过，原 W2 环境跳过 3 项。与会话、PDF 更新阶段组合非桌面 734 通过。

最终集成 015035c。隔离工作树全新 npm ci，npm run check:full 通过。非桌面 757/757，Windows Electron 双进程 268 通过、3 项 W2 真实模型环境跳过、0 失败，报告未发现不稳定用例。主线 CI 52552208981 首轮 Ubuntu、Windows 均通过。合并树 293 个文件格式通过，凭据检查通过。依赖审计 572 项，无高危或严重项，2 个低危与 2 个中危涉及的包版本与本批改动前相同。菜单、键盘与跨栏拖动均包含在最终回归。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
拖动、菜单和键盘都能调整顺序、分栏与跨栏移动。操作保留实例和草稿，关闭或取消不抢焦点，来源页签或窗格消失时立即撤销拖动。PR #231 合入 17cb8e7。
<!-- SECTION:FINAL_SUMMARY:END -->
