---
id: TASK-20
title: 更新前端重构后的 Groma 架构图与关键调用流程
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T15:36:52Z'
updated_date: '2026-12-27T00:21:57Z'
field_updated_at:
  content: '2026-12-27T00:21:57.690Z'
  status: '2026-12-27T00:21:57.689Z'
labels: []
dependencies: []
references:
  - app/src/main/project-service.ts
  - open-paper
  - import-arxiv
  - parse-pdf
  - correct-paper
  - translate-paper
  - ask-agent
documentation:
  - doc-15
  - doc-13
decisions:
  - decision-10
type: docs
ordinal: 5000
workflow_history:
  - at: '2026-12-26T15:36:52Z'
    status: In Progress
  - at: '2026-12-27T00:21:57Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
首次扫描早于前端重构，自动识别的命令和组件无法说明真实运行边界。读者需要从架构图找到功能入口并沿实际调用回到代码。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 按当前主干重新扫描，架构图标明主要模块职责、运行边界与源码入口。
- [x] #2 关键用户操作可以沿有方向的调用流程查到实现，区分现有行为与规格目标。
- [x] #3 复扫核对人工说明和关系，检查链接、查阅入口及限制。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
对照 53a6503 重扫并检查文件归属。按现有进程和职责整理结构，核实导入、阅读、翻译、对话的调用后录入流程，更新查阅说明。复扫、检查链接和流程，验收后归档。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
业务主干 53a6503，架构资料独立提交 [269be9f](https://github.com/attackingjensen/paper-30min/commit/269be9f5e6a9290a481db93de7e2c38aba7a8c81)。用户确认在刷新扫描的同时人工整理职责和流程。通过 Groma CLI 归并同一职责的源码，区分窗口、主进程、工程进程和独立运行的开发工具。既有 143 个源码和脚本路径全部保留，新增 17 个。共享契约统一登记在窗口下，多个进程使用。

在主工作树执行 groma scanner check 和 groma scan。用 groma view --plain、groma view app/src/main/translation/run.ts --plain 和 groma view app/src/main/agent-service.ts --plain 核对入口。逐条执行 groma view <流程 ID> --plain 核对六条流程的全部步骤。通过 groma web --no-scan 在浏览器核对读者、外部服务和流程列表，打开翻译流程并选中停止命令。连续两次 groma scan 均未新建组件，90 份 Markdown 逐份比对内容不变。检查 472 处本地链接均可解析，160 个已登记文件均存在且各有唯一组件归属。git diff --cached --check 通过。

扫描器未分配 app/src/main/preload.cts 和 app/src/renderer/global.d.ts 的归属，图中用 desktop-bridge 表示，经源码核对。动态 JavaScript 调用和部分 React 回调不能自动推断。groma lint --max-count 200 返回 1，列出 35 组疑似重复逻辑，未报告失效文件关系。本次只整理资料，未改业务代码、未运行产品全量回归。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Groma 已按重构后的客户端更新。可从读者操作查看打开工程、arXiv 导入、PDF 解析、原文修正、翻译和 Agent 对话，再按组件定位源码。复扫和链接核对通过。扫描边界与预加载接口的人工标注见 Groma 查阅说明。
<!-- SECTION:FINAL_SUMMARY:END -->
