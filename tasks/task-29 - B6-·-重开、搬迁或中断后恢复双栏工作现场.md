---
id: TASK-29
title: B6 · 重开、搬迁或中断后恢复双栏工作现场
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T04:22:19Z'
updated_date: '2026-12-29T17:35:00Z'
field_updated_at:
  status: '2026-12-29T17:35:00.621Z'
  assignee: '2026-12-29T16:01:57.855Z'
  content: '2026-12-29T17:35:00.621Z'
labels: []
milestone: m-2
dependencies:
  - TASK-24
references:
  - app/src/main/project-service.ts
  - app/src/shared/contracts.ts
  - app/src/renderer/App.tsx
  - app/tests/project-core-writer.spec.ts
  - app/tests/project-core-recovery.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/238
documentation:
  - doc-9
  - doc-16
  - doc-2
  - doc-13
  - doc-6
decisions:
  - decision-10
modified_files:
  - app/src/main/project-service.ts
  - app/src/main/reading-state.ts
  - app/src/main/workspace-store.ts
  - app/src/main/workspace-validation.ts
  - app/src/shared/contracts.ts
  - app/src/shared/workspace.ts
  - app/src/renderer/App.tsx
  - app/src/renderer/MarkdownDocument.tsx
  - app/src/renderer/useMarkdownDocuments.ts
  - app/src/renderer/workspace.ts
  - app/src/renderer/WorkspaceRecoveryDialog.tsx
  - app/src/renderer/workspace-session.ts
  - app/tests/workspace-store.spec.ts
  - app/tests/workspace-recovery-electron.spec.ts
  - app/tests/fixtures/workspace-competition.mjs
  - app/tests/workspace-competition.spec.ts
  - app/tests/markdown-views-electron.spec.ts
  - app/tests/reader-results-electron.spec.ts
type: feature
ordinal: 13000
workflow_history:
  - at: '2026-12-27T04:22:21Z'
    status: To Do
  - at: '2026-12-29T16:01:57Z'
    from: To Do
    status: In Progress
  - at: '2026-12-29T17:35:00Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有阅读位置文件保存一组页签和活动页，重开还会过滤缺失路径。读者需要恢复最后完整的双栏现场，并能识别损坏或竞争版本。恢复工作区不得改变已发布的论文版本。未发布输入的保留与重开由 B7 验收。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 正常重开和整体搬迁后，按相对路径恢复两栏顺序、比例、页签顺序、各栏活动页、焦点与各视图已保存的状态。既有格式 2 的单栏阅读位置仍可接续，空工作区和缺失文件得到明确处理。
- [x] #2 按 doc-16 保留独立的工作区恢复会话，只有完整保存后才切换恢复指针。保存失败或异常退出仍可恢复上次完整记录，部分损坏列出诊断，不静默换成其他布局或改写正文版本。
- [x] #3 不同实例存在竞争时保留各自可用记录，由读者选择，不能突破工程单写入者约束。切换工程或搬迁后不发生跨工程覆盖，本机偏好不写入工程。
- [x] #4 在 Windows Electron 验证单栏接续、双栏重开和搬迁。以受控中断、损坏和多进程竞争核对恢复前后实际记录、选择结果和正文版本。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
为格式 2 工程建立独立恢复会话，完整写入布局与各视图位置后切换恢复指针。兼容旧阅读记录。实测双栏重开、搬迁、损坏诊断、中断及竞争选择，保持正文版本不变。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
B6 已接入 Windows 客户端与恢复选择，对单栏兼容采用已提交记录向旧位置文件的单向投影。存储 17/17、实际独立子进程 3/3 通过，含占用拒写、正常释放与强制终止接管、双版本选择、搬迁及已发布文档/清单逐字节复核。客户端重启和故障专项验证中。

PR #238 头 42633b51dc91。B5 上重建后 68 项非桌面、17 项 Windows Electron 通过；此前专测 35/36 后确认旧测试只预期单条缺失提示，双栏恢复后现分别核对两侧，再合栏执行原断言，单独复跑通过。读者选择后同步旧文件且新开始不读失效旧投影。选择冲突、故障重试、重启搬迁及原文件字节已核对。CI 与独立验收进行中。

PR #238 初版 Windows CI 复现后台刷新与成果定位交叠，提示无法确认当前内容。本机原例 10 次中 2 次复现，新增受控首读延迟＋焦点刷新也先失败。改为跟随最后一次读取并核对正文、译文及文件版本，原例、延迟和反向移动各重复四次共 12 次通过，存储与进程竞争 21/21。追加复查批量漏收时的译文定位，重新执行最终回归、独立验证与 CI。

PR #238 head 0ef04d8a57eb，Windows 和 Ubuntu 远端 Electron CI 均通过，0 未解评审线程，合入 main 为 38ef50a8404a，已核对父提交与预期合并树。独立验收 verify_b6 / verify_b6_follow / verify_b6_sync PASS。已有双栏操作基准 3/3、提交版 3/3，提交版恢复 5/5、存储和真实进程竞争 21/21。独立正文+PDF搬迁重启对照，基准丢失一栏，提交版恢复 55% 比例、右侧焦点、滚动 420、PDF 第 2 页/缩放/旋转；清单和已发布正文逐字节相同。 最新小提交 a6a729c 另做独立对照，延迟读取期间外部新增段落、最后核对时重复写回同一字节，旧版均无法聚焦首次，新版定位正确。 最新独立实测共 10 个场景，含删除、移动及真实移走译文索引并漏收通知，均拒绝失效引用。 同步主干后独立复测 d483158 共通 8/8，0ef04d8 桌面 15/15、存储与竞争 21/21，前后 B6 补丁 ID 一致。 初版 Windows 问题已补覆盖。a6a729c 本机成果、共享编辑与工作区隐藏 Electron 18/18，存储与竞争 21/21，原断言保留。与最新主干的合流树 64af1945 快速、架构、构建、非桌面 780/780、桌面 13/13 通过，并已同步到原 PR。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按已确认的完整记录恢复双栏、各自焦点、页签、位置与模式，搬迁后仍可接续。恢复损坏或竞争时展示诊断并由读者选择。后台刷新与成果定位交叠时复核最新文件和译文。
<!-- SECTION:FINAL_SUMMARY:END -->
