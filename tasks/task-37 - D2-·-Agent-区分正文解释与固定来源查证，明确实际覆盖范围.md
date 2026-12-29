---
id: TASK-37
title: D2 · Agent 区分正文解释与固定来源查证，明确实际覆盖范围
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:43Z'
updated_date: '2026-12-29T17:05:57Z'
field_updated_at:
  status: '2026-12-29T16:02:11.064Z'
  assignee: '2026-12-29T16:02:11.064Z'
  content: '2026-12-29T17:05:57.914Z'
labels: []
milestone: m-4
dependencies:
  - TASK-36
references:
  - app/src/main/agent-tools.ts
  - app/src/main/pdf-tools.ts
  - app/src/main/pdf/verification.ts
  - app/tests/pdf-tools.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/237
documentation:
  - doc-3
  - doc-4
  - doc-5
  - doc-10
  - doc-13
  - doc-16
decisions:
  - decision-1
  - decision-10
type: feature
ordinal: 21000
workflow_history:
  - at: '2026-12-27T06:37:47Z'
    status: To Do
  - at: '2026-12-29T16:02:11Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
精确引用、核对数字公式和看图需要能查到锁定来源。已有整页 PDF 工具与部分证据校验，仍要覆盖 HTML、原始资产和任务内的真实读取。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 按需区分已修正正文、固定版本 HTML、原始资产和 PDF。逐字引用或精确查证先读取相应来源。网页搜索、旧消息和本地转录不能替代来源。
- [ ] #2 读取结果可核对工程、来源快照、正文版本、会话、任务、读取方式和实际范围。失败、停止或没有实际读取不得生成可用证据。
- [ ] #3 文字证据不能证明视觉内容。无视觉、缺原件、部分读取或来源已变时明确列出已查与未查，不声称一致，不自动下载、上传或重解析。
- [ ] #4 受控 Windows Electron 核对固定 HTML、图片、公式和扫描页，验证工具卡呈现真实输入、结果和限制，普通讨论不额外查证。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
按任务记录固定来源实际读取范围和限制，区分正文讨论、原始 HTML、资产、PDF 与视觉证据。通过受控模型、Windows 桌面工具卡、落盘及取消失败用例验证，后续授权登记沿用本轮证据。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
已对接固定来源的 HTML、原始资产、PDF 阅读与本轮证据，3 项 Windows 实机专项通过，含跟进消息、正文推进和停止。正在收紧同字节不同 PDF 快照的身份校验，复跑 C3 与 D1 兼容。

PR #237 头 e654d2e0b58d。来源读取及工具卡最初 758 项非桌面通过；25 项受控 Agent 桌面首次 23/25，2 项启动时异常与新增 3 项最终单跑全过。复现原始 HTML 含“任务已停止”会误报中止，改为结构化执行结果，保留 Pi 命令中止末行。最新主干重建后 PDF 契约 43 项、Windows 来源与中止回归 8 项通过；质量、架构、类型感知及依赖门通过。独立验证和 CI 进行中。

PR #237 远端第 1 次 Windows 验收有 7 个 PDF 导入用例等待界面超时。检查实际失败现场，6 项未离开工程创建处理，1 项导入未完成。本机相同提交和原断言逐个执行 7/7 通过，远端仅重跑失败任务。
<!-- SECTION:NOTES:END -->
