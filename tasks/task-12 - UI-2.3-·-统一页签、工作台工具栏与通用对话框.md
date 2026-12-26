---
id: TASK-12
title: UI 2.3 · 统一页签、工作台工具栏与通用对话框
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T09:12:16Z'
updated_date: '2026-12-26T15:33:23Z'
field_updated_at:
  status: '2026-12-26T09:44:22.707Z'
  assignee: '2026-12-26T09:31:42.339Z'
  content: '2026-12-26T15:33:23.164Z'
labels: []
milestone: m-0
dependencies:
  - TASK-11
references:
  - app/src/renderer/App.tsx
  - app/src/renderer/ui/Dialog.tsx
documentation:
  - doc-14
  - doc-2
  - doc-9
  - doc-13
modified_files:
  - app/src/renderer/App.tsx
  - app/src/renderer/ArxivProjectDialog.tsx
  - app/src/renderer/DocumentTabs.tsx
  - app/src/renderer/style.css
  - app/src/renderer/ui/Dialog.tsx
  - app/src/renderer/ui/primitives.css
  - app/tests/desktop.spec.ts
  - app/tests/project-core-electron.spec.ts
priority: high
type: enhancement
ordinal: 12000
workflow_history:
  - at: '2026-12-26T09:12:20Z'
    status: To Do
  - at: '2026-12-26T09:31:42Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T09:44:22Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在 UI 2.2 的面板边界内统一文档切换与文件操作，避免切页后内容叠放和浮层遮挡。阅读专属工具栏由 TASK-2 负责。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 每个窗格只展示当前页签的内容。连续切换和关闭 PDF、笔记与正文时无重复叠放，页签选中态、焦点及关闭位置可辨，Agent 会话和附件不变。
- [x] #2 工作台工具栏、更多菜单和通用文件弹窗复用 Tailwind 公共组件。菜单贴近触发点且不越界，长标题和多页签时仍能切换和关闭。
- [x] #3 在 Electron 验证键盘导航、Esc 还焦、文件改名移动和未保存确认。误点遮罩不丢输入、不提交，取消后可继续编辑。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
保留单活动文档和独立 Agent，修复多页签切换和缩窄时活动项移出视口。统一键盘切换与关闭焦点、工作台工具栏、贴近按钮的更多菜单和文件弹窗反馈。用生产 Electron 验证多文档交替、草稿与附件、改名移动、Esc 及误点遮罩。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR #212 · c7db2b6。基线复测正文没有重复叠放，但第 9 个页签超出视口且方向键不切换。当前使用 DocumentTabs 与 Base UI Menu，保留原有活动文档和独立会话。Windows 生产构建、变更文件格式、check:fast、架构及类型感知 lint 均通过。在 app/ 运行 playwright test -g "UI 页签|普通文件与工程论文|UI 未保存 Markdown|UI Field|UI 首页|工作台真实文件树|UI reduced-motion|UI 工作台选中态|UI 创建工程弹窗|Markdown 保存中切换"，11/11。验证键盘关闭、菜单 Esc、重名及移动、遮罩保护和未保存确认。另在 1440/1000/560/390 视口连续切换 10 个页签中的正文、PDF 和 Markdown 并关闭，始终单文档，Agent 草稿与附件不变。390×640 重名后标题、错误与按钮均可见。390 为视口模拟。

全量 Electron 发现双实例用例仍按 note 查找工程占用错误。快照确认弹窗内为 alert。将定位限定在新建笔记弹窗内的 alert，并新增可见断言，保留原占用文字、输入、磁盘及重试检查。

UI 2 最终联验覆盖 TASK-10、11、12。Windows 本机 npm run test:fast 716 项通过。首轮 Electron 195 通过、3 项 W2 跳过、1 条旧定位失败。696613a 更新定位后与页签用例联测 2/2，使用 --last-failed 复跑 1/1。最新 CI https://github.com/attackingjensen/paper-30min/actions/runs/51930444502 两平台通过，Windows Electron 全量 196 通过、3 项 W2 跳过、0 失败。check:fast、架构、类型感知 lint 以及 11 个改动文件格式通过。依赖审计 5 个既有低中危、0 高危或严重项。未做付费服务与安装包验收。PR #212 保持开放。

用户确认后，2026-12-26 PR #212 已压缩合入 main，提交 0aab557。合并前独立复验在两个隔离工作树完成生产构建，主干 19a9d12 工作台用例 1/1，PR 696613a 工作台、页签、面板和窄窗首页 4/4。合并后回读 GitHub 确认 MERGED，主干与验收版本的产品代码和测试一致。已登记验证产物合并时间，未发布。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
活动页签随切换及缩窗保持可见，可从所有页签菜单选取或用键盘切换、关闭。文件操作菜单贴近按钮，冲突时保留输入，关闭弹窗后恢复焦点。生产构建、Electron 专项与跨文档走查通过。PR #212 已合入 main（0aab557）。阅读专属工具栏由 TASK-2 随 PR #216 交付。
<!-- SECTION:FINAL_SUMMARY:END -->
