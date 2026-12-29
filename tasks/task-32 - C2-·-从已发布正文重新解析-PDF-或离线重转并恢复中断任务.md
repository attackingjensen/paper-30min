---
id: TASK-32
title: C2 · 从已发布正文重新解析 PDF 或离线重转并恢复中断任务
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:22Z'
updated_date: '2026-12-29T15:40:30Z'
field_updated_at:
  status: '2026-12-29T02:21:04.979Z'
  assignee: '2026-12-27T08:13:51.455Z'
  content: '2026-12-29T15:40:30.639Z'
labels: []
milestone: m-3
dependencies: []
references:
  - app/src/renderer/PdfTaskStatus.tsx
  - app/src/main/parsing/pdf-import.ts
  - app/tests/pdf-import-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/232
documentation:
  - doc-3
  - doc-5
  - doc-6
  - doc-13
decisions:
  - decision-6
  - decision-10
modified_files:
  - app/src/main/core-commands.ts
  - app/src/main/document/candidate-store.ts
  - app/src/main/parsing/parse-convert.ts
  - app/src/main/parsing/pdf-import.ts
  - app/src/renderer/PdfTaskStatus.tsx
  - app/src/renderer/reader/ArxivUpdates.tsx
  - app/src/renderer/reader/ConflictHost.tsx
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/reader/PdfUpdates.tsx
  - app/src/renderer/reader/reader.css
  - app/src/shared/contracts.ts
  - app/tests/desktop.spec.ts
  - app/tests/pdf-core-commands.spec.ts
  - app/tests/pdf-import-electron.spec.ts
  - app/tests/pdf-reparse.spec.ts
  - app/tests/reader-actions.ts
  - app/tests/task-registry.spec.ts
type: feature
ordinal: 16000
workflow_history:
  - at: '2026-12-27T06:37:22Z'
    status: To Do
  - at: '2026-12-27T08:13:51Z'
    from: To Do
    status: In Progress
  - at: '2026-12-29T02:21:04Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
首次导入和恢复已交付。读者需要在保留当前正文的前提下，对同一原件重新解析或复用已下载资料生成候选。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 从已有 PDF 来源明确区分离线重转与重新上传。前者不联网，后者逐次展示文件、服务、模型、费用风险并要求确认，拒绝时零上传。
- [x] #2 提交结果不明时重开也不自动补交。可核对或关联任务号，按原服务和原件继续查询。停止等待、超时及恢复均说明远端受理状态。
- [x] #3 候选保留原件与手工修正，冲突可逐项解决，用户确认且基线仍有效才发布。拒绝、失败和重开不破坏上次可读版本。
- [x] #4 Windows Electron 使用受控解析服务，从界面核对请求次数、任务号、离线候选、冲突处理、发布与中断恢复。真实服务验收归 F3。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在读者正文菜单区分复用已下载结果、逐次确认重新上传和恢复原任务。复用已有任务号与发布候选，受控 Windows 服务实际核对零请求、拒绝、冲突、并发基线变化和重开。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
解析任务与候选身份、快照、拒绝过期基线等 70 条测试通过。Windows 读者首轮实测拒绝上传、断网重转及冲突重开通过。捕获正文重读会重建对话框、过期候选发布按钮再次可点，已将失败状态与候选一起保留。正在复测重开、关联任务号、停止和本地新修订。

修正预览与发布候选身份后，105 非桌面和 37 桌面通过。复现快照已落盘但任务关联中断、离线候选沿用旧基线。加入按批次摘要只读恢复与候选原子更新后 24 契约、2 桌面恢复通过。重放至 #230 后 6b2a1c5，独立复验中。

原 6b2a1c5 独立 214 非桌面、49 Windows 桌面通过，额外移除 PDF 原件后阅读记录入口消失。27adef6 将历史改为只读，恢复后直接刷新反例仍失败；02563f7 修复后独立 39 契约、7 Windows 和 3 独立场景均通过。再次用同尺寸字节篡改发现刷新仍显示可用，正补双向复查和测试，上传前原有强校验始终有效。

已创建 ready PR #232，5bf4b98。独立验收 8 加 3 项真实 Windows Electron 受控解析服务场景通过，覆盖拒绝零上传、原任务查询、离线重转、断点找回与同尺寸原件替换。CI 及与会话变更的集成回归进行中。

#232 首次 CI Windows 唯一失败为已有窄窗测试，第三次点笔记后仅 0.5ms 即转到 Agent，尚未打开便取消读取。用 750ms 受控慢读复现相同缺失页签。28e26f4 补逐个确认实际激活页签，保留原全部断言。与 D1 的集成树 734 非桌面和 17 桌面通过，合流头 aef9644 独立验证静态、构建、架构、17 个变更文件的真实 Git LF 格式、Windows 15/15 均通过，含 8 读者重解析、3 独立恢复、原 CI 和慢读各 2 遍。Windows CRLF 全树格式检查与 LF 标准不同，按上传字节复核，不重写全树。

aef9644 经独立验收与 CI 52430829299（Ubuntu 734、Windows 9 加桌面 250 通过，W2 既有 3 跳过），在 #233 后 squash 为 c3a7b95。实际合入树与独立验收的 74c7c2e 一致，额外 72 非桌面与 19 Windows 全过。拒绝零新增 POST，未知结果重开不自动补交，人工关联 job-electron-1、停止恢复只查原号，含初次请求从 2 POST / 2 查询 / 1 下载到 2 / 3 / 2。受控超时、缺原件可读、同尺寸替换禁用、快照与任务记录中断后断网找回、确认前基线推进拒绝、缺页保护旧正文、原件字节与修正保留均已验。真实服务归 F3，本轮没有访问。

最终集成 015035c。隔离工作树全新 npm ci，npm run check:full 通过。非桌面 757/757，Windows Electron 双进程 268 通过、3 项 W2 真实模型环境跳过、0 失败，报告未发现不稳定用例。主线 CI 52552208981 首轮 Ubuntu、Windows 均通过。合并树 293 个文件格式通过，凭据检查通过。依赖审计 572 项，无高危或严重项，2 个低危与 2 个中危涉及的包版本与本批改动前相同。离线重转和重新解析使用受控服务验收，未调用真实云解析。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
可从已有 PDF 选择重新上传或离线重转，上传前逐次确认。未知受理状态可关联原任务恢复，重开保留已选冲突，发布前核对基线，失败保留可读版本。已合入 #232。
<!-- SECTION:FINAL_SUMMARY:END -->
