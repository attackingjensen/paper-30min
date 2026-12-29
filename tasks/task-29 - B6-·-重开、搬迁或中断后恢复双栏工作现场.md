---
id: TASK-29
title: B6 · 重开、搬迁或中断后恢复双栏工作现场
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T04:22:19Z'
updated_date: '2026-12-29T17:05:53Z'
field_updated_at:
  status: '2026-12-29T16:01:57.854Z'
  assignee: '2026-12-29T16:01:57.855Z'
  content: '2026-12-29T17:05:53.493Z'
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
type: feature
ordinal: 13000
workflow_history:
  - at: '2026-12-27T04:22:21Z'
    status: To Do
  - at: '2026-12-29T16:01:57Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有阅读位置文件保存一组页签和活动页，重开还会过滤缺失路径。读者需要恢复最后完整的双栏现场，并能识别损坏或竞争版本。恢复工作区不得改变已发布的论文版本。未发布输入的保留与重开由 B7 验收。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 正常重开和整体搬迁后，按相对路径恢复两栏顺序、比例、页签顺序、各栏活动页、焦点与各视图已保存的状态。既有格式 2 的单栏阅读位置仍可接续，空工作区和缺失文件得到明确处理。
- [ ] #2 按 doc-16 保留独立的工作区恢复会话，只有完整保存后才切换恢复指针。保存失败或异常退出仍可恢复上次完整记录，部分损坏列出诊断，不静默换成其他布局或改写正文版本。
- [ ] #3 不同实例存在竞争时保留各自可用记录，由读者选择，不能突破工程单写入者约束。切换工程或搬迁后不发生跨工程覆盖，本机偏好不写入工程。
- [ ] #4 在 Windows Electron 验证单栏接续、双栏重开和搬迁。以受控中断、损坏和多进程竞争核对恢复前后实际记录、选择结果和正文版本。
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
<!-- SECTION:NOTES:END -->
