---
id: TASK-17
title: UI 6 · 完成全量 Tailwind 迁移与跨页面验收
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T09:12:42Z'
updated_date: '2026-12-26T14:54:10Z'
field_updated_at:
  status: '2026-12-26T14:43:27.202Z'
  assignee: '2026-12-26T14:43:27.202Z'
  content: '2026-12-26T14:54:10.378Z'
labels: []
milestone: m-0
dependencies:
  - TASK-2
  - TASK-10
  - TASK-12
  - TASK-13
  - TASK-14
  - TASK-15
  - TASK-16
references:
  - app/src/renderer/main.tsx
  - app/src/renderer/ui/tokens.css
  - app/src/renderer/style.css
documentation:
  - doc-14
  - doc-9
  - doc-13
  - doc-17
priority: high
type: task
ordinal: 17000
workflow_history:
  - at: '2026-12-26T09:12:46Z'
    status: To Do
  - at: '2026-12-26T14:43:27Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
按里程碑完成标准核对整个客户端，发现并清除各页面迁移后遗留的旧规则与交互差异。以 TASK-5 的覆盖清单和 TASK-7 的实测记录为参照。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 逐页核对全部自有界面已采用统一 Tailwind 体系，移除被替代的旧样式和重复组件。逐项说明保留的设计变量、第三方样式与特殊规则的用途和边界。
- [ ] #2 在真实 Electron 对照 doc-14 检查主要流程、长文本、禁用与选中态、键盘焦点、弹层、窄窗和减少动效，确认阅读位置、编辑草稿与 Agent 会话不丢失。
- [ ] #3 按 doc-17 核对生产构建的普通和长文性能，记录基线、波动和异常复测结论。汇总回归结果、视觉证据与未验范围，列明仍阻碍合入的问题。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 前置核对 TASK-5、7 和现行样式入口，在 f14fa11 生产构建按 doc-17 校准自然波动。2. 隔离工作树并行核查工作台及公共控件、阅读与冲突处理、Agent 与设置，清除旧规则，保留特殊样式边界。3. 共享控件、界面状态与验证输出集中集成，审计与性能采样分开。4. 分区复核改动，再以跨页 Electron 回归、窄窗与键盘实测、生产性能对照和 CI 验收，按项记录证据与限制。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
对照 TASK-5 覆盖表与 TASK-7 校准记录，以 PR #219 合并后的 f14fa11 为改动前样本。当前脚本比 2e94c95 新增翻译通知数和查询数，已在原生产构建固定 1440×960、缩放 1、受控服务下运行 calibrate:runtime，普通与长文各 10 次通过，校准数据存 ui-tailwind-17/evidence/before。390×740、保留左栏的笔记列表实测长文件名引起内容区额外横向滚动 607px，改动后同输入为 0，既有页签条独立滚动。基线与新图见 evidence/old、new 的 notes-mobile.png。
<!-- SECTION:NOTES:END -->
