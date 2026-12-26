---
id: TASK-19
title: 排查 Qwen4 Max 在“不思考”模式下将思考内容混入回答正文的问题
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T11:33:37Z'
updated_date: '2026-12-26T14:01:40Z'
field_updated_at:
  status: '2026-12-26T13:37:59.194Z'
  assignee: '2026-12-26T13:25:43.955Z'
  content: '2026-12-26T14:01:40.722Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/main/agent-service.ts
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/AgentSettingsForm.tsx
  - app/tests/desktop-agent-model-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/218
  - app/tests/desktop.spec.ts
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
  - at: '2026-12-26T13:37:59Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
用户反馈在百炼 Qwen4 Max 选择“不思考”后，模型的英文思考内容和中文最终回答连续显示在正文中，无法折叠。Windows 客户端已观察到同一会话的另一轮有独立思考块，异常轮没有，且两部分直接相连。查看时当前设置已为 medium，不能据此推断异常轮实际请求。官方文档列出混合思考模式。尚未确认问题发生在请求配置、服务返回、协议解析、会话保存还是界面展示。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 对照“不思考”和开启思考两种请求，核对实际协议、模型标识、该轮生效的参数和响应字段边界。给出可复现条件及首个异常环节，无法复现时明确已有证据和缺口。
- [x] #2 覆盖独立思考字段、仅正文、两者混入同一字段及正常中英文混排。明确哪些情况可可靠区分，避免按语言或关键词猜测并误删正文。
- [x] #3 在 Electron 核对流式输出、回复完成和会话重开三种状态下思考块及正文的表现，记录修复建议与回归判据。用脱敏样例，不记录密钥、真实会话或原始思考文本。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
用受控兼容服务核对每轮请求及独立字段、纯正文、同字段拼接和正常混排。实跑 Electron 流式、完成、重开，按首个异常点决定修复范围，提交独立 PR。现有长期授权仅涵盖 qwen3.8-flash，未涵盖 qwen4-max。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
用户本次明确授权使用已有百炼加密配置对 qwen4-max 进行少量可能计费的思考开关对照。仅合成输入，关闭 trace 和调试日志，记录脱敏参数与字段，不保留原文。此授权不扩展本机长期范围。

复现结果（主干 4f5404f）。按本次授权用隔离 Electron 加载本机加密配置，Pi 1.1.0 streamSimple + 合成短题直连百炼兼容 /chat/completions，stream=true，模型请求与响应均为 qwen4-max。新会话 off（enable_thinking=false，省略 reasoning_effort）、medium（true，medium）、携带上轮独立 reasoning_content 的 off（false，省略）均 HTTP 200、stop。三次 content 都精确命中指定答案，只有 medium 返回非空 reasoning_content，Pi 两类块逐字段一致。未记录原文或凭据，未调用真实工程或工具。没有复现同模型异常，原反馈的异常轮请求、上游字段和是否换过模型仍未知。另在 Windows Electron 用受控服务回显上一轮 assistant.content，跨模型从带独立思考的模型切至 qwen4-max off 后，本应只有合成正文，实际前缀多出合成思考标记。首个异常在 Pi transformMessages 将跨模型旧 thinking 转为 text，Chat Completions 再无分隔拼入请求历史。回显仅证明可触发路径，无法反推原反馈因果。

Windows Electron 实测。app/ 下 npm run build 后运行 npx playwright test tests/desktop.spec.ts -g 百炼 --trace off。用受控代理核对 /compatible-mode/v1/chat/completions，每轮均匹配预期模型、enable_thinking 和 reasoning_effort。测试提交 87b8996 在原构建报错：旧模型思考。旧模型正文。修复 046f6e0 后只收到旧模型正文。两项通过。受控回显也先失败再通过。对比 qwen3.8-max high → qwen4-max off → medium → off → off。流式停帧、完成、重启 Electron 重开工程均可展开和收起独立思考，纯正文没有思考卡，同字段紧邻拼接和正常中英混排完整保留。跨模型请求不再将旧思考当作正文，同模型仍按 reasoning_content 独立回传，重开没有额外模型请求。只按协议字段区分。同字段无法可靠还原边界，禁止按词或语言删除内容。若原场景再次出现，应在用户授权下核对当轮模型、协议、开关、是否切换模型和各字段有无，避免保存正文或思考原文。

另运行 npx playwright test tests/desktop-agent-model-electron.spec.ts tests/desktop-agent-runtime-electron.spec.ts tests/agent-shutdown.spec.ts tests/chat-updates.spec.ts tests/agent-files.spec.ts --trace off，19 项通过。npm run check:fast、check:architecture、check:lint:type-aware、check:dependencies、变更文件 oxfmt 和 git diff --check 通过。临时加密配置的 Electron Local State 曾触发扫描，已执行 npm run validation -- finish task-19 并复扫通过，未提交配置。审计 5 项低中危，高于 M4 基线 1 项，零高危和严重项，本次未改依赖。未本地运行全部回归。PR #218 已正式创建，CI 已触发，未合并。

用户补充原场景很可能为沿用 qwen3.8-flash 的旧会话切换到 Qwen4 Max，与已复现的跨模型请求路径吻合，仍无当轮响应可证实模型是否复述。PR #218 同步 main 2fe8fa8，合并提交 ede2006 解决 desktop.spec.ts 唯一冲突。沿用 withDashScope，在保存设置后创建工程，保留主干 #217 新增测试。Windows app/ 下 npm run build、npm run check:fast、改动文件格式与 git diff --check 通过。npx playwright test tests/desktop.spec.ts -g "百炼|Agent 模型菜单|Agent 模型删除|Exa 密钥设置|模型设置在服务" --trace off 六项通过。GitHub 已确认 MERGEABLE，CI 重新启动，未合入 main。

PR #218 已于 2026-12-26 14:01 UTC 合入 main，合并提交 aa4349e。最后提交 ede2006 的 Electron CI 在 Ubuntu 和 Windows 均通过（https://github.com/attackingjensen/paper-30min/actions/runs/51956785576），没有未解决的评审线程。已核对合并提交与 PR 的文件内容一致，执行 npm run validation -- merged task-19 218 完成合并登记。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
修复了跨模型续聊时，旧思考被 Pi 转成历史正文再发送的问题。仅过滤发给其他模型的独立思考块，保留本地历史、正文、工具和同模型字段。百炼同模型开关对照未复现原反馈，现有证据不足以认定当时的原因。
<!-- SECTION:FINAL_SUMMARY:END -->
