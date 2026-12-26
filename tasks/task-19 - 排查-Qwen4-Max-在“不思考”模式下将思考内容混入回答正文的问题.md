---
id: TASK-19
title: 排查 Qwen4 Max 在“不思考”模式下将思考内容混入回答正文的问题
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-26T11:33:37Z'
updated_date: '2026-12-26T13:31:06Z'
field_updated_at:
  status: '2026-12-26T13:25:43.955Z'
  assignee: '2026-12-26T13:25:43.955Z'
  content: '2026-12-26T13:31:06.912Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/main/agent-service.ts
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/AgentSettingsForm.tsx
  - app/tests/desktop-agent-model-electron.spec.ts
documentation:
  - doc-10
  - doc-13
  - doc-18
  - https://help.aliyun.com/zh/model-studio/deep-thinking/
decisions:
  - decision-10
priority: high
type: bug
ordinal: 19000
workflow_history:
  - at: '2026-12-26T11:33:38Z'
    status: To Do
  - at: '2026-12-26T13:25:43Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
用户反馈在百炼 Qwen4 Max 选择“不思考”后，模型的英文思考内容和中文最终回答连续显示在正文中，无法折叠。Windows 客户端已观察到同一会话的另一轮有独立思考块，异常轮没有，且两部分直接相连。查看时当前设置已为 medium，不能据此推断异常轮实际请求。官方文档列出混合思考模式。尚未确认问题发生在请求配置、服务返回、协议解析、会话保存还是界面展示。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 对照“不思考”和开启思考两种请求，核对实际协议、模型标识、该轮生效的参数和响应字段边界。给出可复现条件及首个异常环节，无法复现时明确已有证据和缺口。
- [ ] #2 覆盖独立思考字段、仅正文、两者混入同一字段及正常中英文混排。明确哪些情况可可靠区分，避免按语言或关键词猜测并误删正文。
- [ ] #3 在 Electron 核对流式输出、回复完成和会话重开三种状态下思考块及正文的表现，记录修复建议与回归判据。用脱敏样例，不记录密钥、真实会话或原始思考文本。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
用受控兼容服务核对每轮请求及独立字段、纯正文、同字段拼接和正常混排。实跑 Electron 流式、完成、重开，按首个异常点决定修复范围，提交独立 PR。现有长期授权仅涵盖 qwen3.8-flash，未涵盖 qwen4-max。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
用户本次明确授权使用已有百炼加密配置对 qwen4-max 进行少量可能计费的思考开关对照。仅合成输入，关闭 trace 和调试日志，记录脱敏参数与字段，不保留原文。此授权不扩展本机长期范围。

复现结果（主干 4f5404f）。按本次授权用隔离 Electron 加载本机加密配置，Pi 1.1.0 streamSimple + 合成短题直连百炼兼容 /chat/completions，stream=true，模型请求与响应均为 qwen4-max。新会话 off（enable_thinking=false，省略 reasoning_effort）、medium（true，medium）、携带上轮独立 reasoning_content 的 off（false，省略）均 HTTP 200、stop。三次 content 都精确命中指定答案，只有 medium 返回非空 reasoning_content，Pi 两类块逐字段一致。未记录原文或凭据，未调用真实工程或工具。没有复现同模型异常，原反馈的异常轮请求、上游字段和是否换过模型仍未知。另在 Windows Electron 用受控服务回显上一轮 assistant.content，跨模型从带独立思考的模型切至 qwen4-max off 后，本应只有合成正文，实际前缀多出合成思考标记。首个异常在 Pi transformMessages 将跨模型旧 thinking 转为 text，Chat Completions 再无分隔拼入请求历史。回显仅证明可触发路径，无法反推原反馈因果。
<!-- SECTION:NOTES:END -->
