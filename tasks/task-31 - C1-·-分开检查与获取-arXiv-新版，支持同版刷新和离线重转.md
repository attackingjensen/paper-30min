---
id: TASK-31
title: C1 · 分开检查与获取 arXiv 新版，支持同版刷新和离线重转
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:18Z'
updated_date: '2026-12-27T08:13:15Z'
field_updated_at:
  status: '2026-12-27T07:27:30.294Z'
  assignee: '2026-12-27T07:27:30.294Z'
  content: '2026-12-27T08:13:15.171Z'
labels: []
milestone: m-3
dependencies: []
references:
  - app/src/main/arxiv/update.ts
  - app/src/renderer/reader/FullReader.tsx
  - app/tests/arxiv-import-electron.spec.ts
  - app/tests/reader-source-electron.spec.ts
documentation:
  - doc-3
  - doc-4
  - doc-6
  - doc-13
decisions:
  - decision-1
  - decision-10
type: feature
ordinal: 15000
workflow_history:
  - at: '2026-12-27T06:37:19Z'
    status: To Do
  - at: '2026-12-27T07:27:30Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
阅读器检查到新版后会直接准备候选。同版重取与离线重转已有命令。读者需要能决定何时联网、选哪份快照，并在接受更新前保留当前正文。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 检查更新只读取同一论文的版本信息，展示固定版本、最新版本或撤稿状态。仅在读者明确获取后下载指定版本，拒绝混版，局部警告不触发收费解析。
- [ ] #2 可分别刷新同版或离线重转已有快照。相同来源按谱系复用，来源变化留独立快照，离线重转零网络请求。
- [ ] #3 候选显示本地修正和来源差异，冲突逐项解决并再次核对基线才可发布。取消、失败或基线变化不覆盖正文，保留可恢复现场。
- [ ] #4 在 Windows Electron 用受控来源核对请求、断网、停止重试与实际版本。复核 TASK-4 中从诊断定位后选区工具条间歇缺失的问题，记录复现条件与限制。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
分开 arXiv 版本检查与显式获取，从阅读器提供固定版本重取和本地快照离线重转。复用现有合并候选和冲突处理，补足校验、取消与恢复，在受控来源核对请求、停重试和 TASK-4 工具条。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
将检查与下载分开，同版刷新复用当前或已保存的候选，离线按论文号列出已校验快照。受控 arXiv 定向首轮 18 项非桌面、9 项 Windows Electron 全过，已核对仅检查 /abs、撤稿、重启重转零请求、同版重复获取、本地变更冲突发布与基线竞争。继续核对混版、断网和 TASK-4 的诊断定位后选区。

请求精确断言发现检查可用性和入库各取一次指定版本元数据。改为复用同一份响应，拒绝混版后固定 v2 重试只读一次 abs 和一次 HTML。离线重转新增任务身份，停止检查贯穿读取、转换和落盘。72 非桌面、10 Windows 桌面通过，断网启动即停后任务状态 cancelled，不留候选，随即重转成功，独立串行 3/3。TASK-4 原路径另重复 8/8，每次诊断定位后文档有焦点，选中 66 字、工具条可见，未复现历史缺失，不推断旧因。
<!-- SECTION:NOTES:END -->
