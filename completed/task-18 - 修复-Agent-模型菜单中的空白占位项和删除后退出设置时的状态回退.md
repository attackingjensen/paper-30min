---
id: TASK-18
title: 修复 Agent 模型菜单中的空白占位项和删除后退出设置时的状态回退
status: Done
assignee: []
created_date: '2026-12-26T11:27:54Z'
updated_date: '2026-12-26T13:46:48Z'
field_updated_at:
  status: '2026-12-26T13:30:09.114Z'
  content: '2026-12-26T13:46:48.623Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/AgentSettingsForm.tsx
  - app/src/renderer/AgentPanel.tsx
  - app/src/main/agent-settings.ts
  - app/src/renderer/App.tsx
documentation:
  - doc-10
  - doc-13
  - doc-14
decisions:
  - decision-10
priority: medium
type: bug
ordinal: 18000
workflow_history:
  - at: '2026-12-26T11:27:55Z'
    status: To Do
  - at: '2026-12-26T13:12:48Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T13:30:09Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
初始默认服务和新增服务各自带有一个空白模型。另行添加真实模型并保存后，Agent 菜单会把空白项列为可选的“未命名模型”。在设置中删除服务或模型后直接返回，界面无提醒便丢弃修改。Windows Electron 已复现两种路径，点击“保存配置”后重启则能保留删除结果。与 TASK-15 的通用设置保护相衔接，本任务单独验收服务和模型的生命周期。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 初次使用、添加服务或载入已有空白配置时，未填写模型标识的占位项不出现在 Agent 模型菜单，也不会成为发送目标。没有可用模型时仍可进入设置。
- [x] #2 单服务及多服务下均可配置首个模型，不产生额外可选空项。删除未配置的默认服务或多余空模型后，已完成的选择和其他服务的配置、密钥保持不变。
- [x] #3 删除操作清楚区分已生效与待保存。离开设置或切换页面时不会静默丢弃修改，允许取消或明确放弃。已确认保存的删除在重开设置及重启后仍生效。
- [x] #4 用隔离 Electron 配置复验已有空白数据、单服务、多服务、删除当前选中项、取消和保存后重启。确认可用模型仍能选择，失效选项不再残留。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
在独立工作树从 83587ad 复现。Windows Electron 初始选中 default，菜单多出未命名模型。旧配置只有显示名、ID 全空格也会被选中。另增空行后 beta 变为选择模型。删除后返回直接卸载，未出现放弃并离开。百炼和 Exa 用例改为先填有效模型，保留原断言。回归用例 a16eb9c 先于修复 a2d2057。

最终基于 4f5404f，Windows Node 24。app 下 npm run build、npm run check:fast、npm run check:architecture、npm run check:lint:type-aware、npm run check:dependencies 通过。npm audit 有 5 项低中风险，0 项高危或严重，依赖未改。Windows 自动检出 CRLF 导致工作目录 format:check 报警。按 Git 暂存内容以 LF 导出后，用项目 oxfmt --check 检查 268 个文件通过。

npm run test:fast 通过 721 项。隔离配置和受控服务下，以下 Electron 命令通过 17 项，含首次配置、空格 ID、拒选空行、单服务和多服务、删除非当前服务和当前模型、取消与放弃、重启持久化、其他密钥保留、思考等级、路由及原有提示词保护。
npx playwright test --config=playwright.electron.config.ts -g 'desktop-agent-model-electron|Agent 模型菜单|Agent 模型删除|百炼思考配置|Exa 密钥设置|旧单模型配置|单服务密钥|模型设置在服务|Pi 原生对话|UI 未保存提示词|Responses 与 Anthropic|Agent 回复排版|窗口关闭保护'

仅 Agent 模型页新增保护。编辑后即使手动改回原值仍提示，直到保存或明确放弃。未调用真实付费模型。全量 Electron 交由 CI 运行。已执行 validation finish task-18，PR 尚未合并或发布。

2026-12-26 合并验收。PR #217 的 head a2d2057 通过 Electron CI 的 Windows、Ubuntu 两项检查，运行记录 https://github.com/attackingjensen/paper-30min/actions/runs/51954377151 。独立验证在 Windows 隔离配置上对比 4f5404f 加回归测试与 a2d2057，旧版两项失败，修复版两项通过，另复现旧版删除服务后返回无提示。合并提交 2fe8fa8 的文件树与验收版本完全一致。已登记 validation finish 和 merged，验证资料归档，临时工作树已移除，未发布。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR https://github.com/attackingjensen/paper-30min/pull/217 已合入 main，提交 2fe8fa8。空白行仅供编辑，菜单与发送目标只接受已填写 ID 的模型。保留有效选择，删除后提示待保存，返回或切页时可继续编辑或放弃。
<!-- SECTION:FINAL_SUMMARY:END -->
