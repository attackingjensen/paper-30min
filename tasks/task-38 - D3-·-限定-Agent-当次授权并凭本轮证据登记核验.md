---
id: TASK-38
title: D3 · 限定 Agent 当次授权并凭本轮证据登记核验
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:49Z'
updated_date: '2026-12-29T18:26:27Z'
field_updated_at:
  status: '2026-12-29T18:26:27.228Z'
  assignee: '2026-12-29T17:13:27.279Z'
  content: '2026-12-29T18:26:27.228Z'
labels: []
milestone: m-4
dependencies:
  - TASK-37
  - TASK-33
references:
  - app/src/main/pdf/verification.ts
  - app/src/main/agent-service.ts
  - app/src/main/agent-tools.ts
  - app/tests/pdf-verification.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/239
documentation:
  - doc-5
  - doc-10
  - doc-13
  - doc-16
decisions:
  - decision-1
  - decision-6
  - decision-10
modified_files:
  - app/src/main/agent-turn.ts
  - app/src/main/agent-service.ts
  - app/src/main/chat-materials.ts
  - app/src/main/web-tools.ts
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/agent.css
  - app/src/shared/contracts.ts
  - app/tests/agent-actions-electron.spec.ts
  - app/tests/agent-document-electron.spec.ts
  - app/tests/agent-fixture.ts
  - app/tests/web-tools.spec.ts
  - app/tests/desktop.spec.ts
  - app/src/main/agent-tools.ts
  - app/src/main/agent-shell.ts
  - app/src/main/agent-verification.ts
  - app/src/main/pdf/verification.ts
  - app/src/main/project-service.ts
  - app/src/main/source-task.ts
  - app/tests/agent-files.spec.ts
  - app/tests/desktop-agent-runtime-electron.spec.ts
  - app/tests/pdf-verification.spec.ts
  - app/src/main/worker.ts
  - app/tests/project-session.spec.ts
type: feature
ordinal: 22000
workflow_history:
  - at: '2026-12-27T06:37:51Z'
    status: To Do
  - at: '2026-12-29T17:13:27Z'
    from: To Do
    status: In Progress
  - at: '2026-12-29T18:26:27Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
工具能读到材料不等于获得写入权。读者应能区分讨论、查证与正式登记，核验结果沿用读者能够复查的版本及来源范围。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 授权仅限用户明确要求的本轮对象、操作与范围。扩大到其他文件、全篇或外部动作需相应授权。网页、模型输出、历史或分支不授予权限，停止或拒绝后不继续写入。
- [x] #2 核验须同时满足授权与本轮真实证据。拒绝错工程、错来源或版本、跨会话或任务、证据重放、越界或读取方式不足。部分证据不得登记超出覆盖范围的结论。
- [x] #3 通过 C3 的核验展示复查实际操作者与覆盖范围。普通讨论不写入。下载、解析和翻译沿用专门界面确认，不因 Agent 工具或脚本请求绕过。
- [x] #4 受控模型和 Windows Electron 验证同一会话的解释、拒绝、授权、有效登记、重放与重开，核对实际磁盘、工具结果及请求次数。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
按实际执行的当前用户消息绑定会话、工程、所选正文和一次有效的操作请求，读者核对后才执行。停止或拒绝撤销未执行请求，不重问模型。先核验所选原文的页级对应与本轮实际 PDF 视觉证据，再走 C3 写入与展示。普通文件、外部网络及 Shell 权限分别处理，下载、云解析和翻译保留专用确认。用受控 Electron 服务核对同会话授权、拒绝、重放、分支、停止、磁盘与调用次数及重开。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
同一会话、同条多项操作和重开待审批三类复验。原构建并列写入丢后项确认、旧请求被接受；修复后逐项批准第一项，拒绝第二项后磁盘仅第一项且只发生最初一次模型请求，重开旧请求被拒。55 项非桌面及 27 项隐藏 Electron 通过。560×500 长预览会挤掉停止按钮，分离预览滚动区域后同例通过。继续复核已批准动作在工程关闭时的终止和脚本实际读取字节。未使用真实服务。

PR #239（751bf106，基于 #238）已完成独立主干对照。普通讨论下基准被模型直接写两文件，此版先逐项确认，拒绝零落盘且仅1次模型请求。获批后工程关闭会停止仍在运行的动作，立即重开等旧动作结束；两种关闭场景两轮4/4。脚本执行按首次批准输入哈希复核，普通文本新建输出不超过2 MiB。最终快速、架构、类型感知 lint、依赖、生产构建和本地 81 非桌面、29 Agent 桌面、5 工作区桌面全过。限制为 Windows x64 可信本地计算，未提供文件系统沙箱；内联命令/参数受系统长度上限，原页证据逐份消费后若侧车提交中断需重新读取。等待双平台 CI。

PR #239 首次 Windows CI（52579875554）283 项 Electron 通过，3 项授权目标断言把短路径 RUNNER~1 与实际的完整工程目录作字符串比较而失败。以同一 TEMP 的大小写别名复现后，3d5000f 仅修正测试的预期路径与目标字段精确比较。受控 Windows Electron 三例两轮 6/6，独立静态审查通过。原提交与复验提交除 tests 的 git patch-id 均为 1eda4043，198 个生产构建文件路径及哈希全部相同，清单聚合 SHA-256 为 148AA0968B1BA7C87B1A543FCD98324BA4F3F997B141A7466B7B2A3B505DE815。全套快速检查、架构、类型感知 lint、构建及依赖审计通过。受控独立验证临时工程的阅读位置 key 触发扫描告警，按验证生命周期清理后再次完整扫描通过，未添加豁免。等待新 HEAD 的独立桌面复验与双平台 CI。

PR #239 head 3d5000fc4e13，Windows 和 Ubuntu 远端 Electron CI 均通过，0 未解评审线程，合入 main 为 5a2f133e3b26，已核对父提交与预期合并树。独立验收 verify_d3 + verify_d3_path PASS。真实生产版对照 38ef50a 普通讨论模型擅自发双写，基准未确认即落盘两个文件，提交版明确拒绝后零文件且只发生一次模型请求。随后逐项批准、停止第二项、重放新旧 ID、工程重开，核对文件和请求数。PowerShell 实际计算为 32，外部下载请求被拒。提交版 2 项 PDF 工具桌面验证通过，包含操作者、页码、选区偏移、旧证据、分支和正文推进。 最新 3d5000f 仅涉及测试，独立核实业务 patch-id 不变，别名 TEMP/TMP 下新版 Windows 受控生产 Electron 9/9，无跳过或重试，未遗留子进程。 本地受控服务验证通过 81 项非桌面与 34 项 Electron，未访问真实模型或外部解析。可信 Windows PowerShell 并非系统沙箱。登记中途失败时已消耗的证据需要重新读取。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Agent 的文件、PowerShell、联网与核验动作逐项展示，读者的确认只对当次目标生效。拒绝、停止或离开工程会中止后续操作。核验只接受本轮实际读到的原文范围和 PDF 证据，读者可在详情复查操作者、版本及页码。
<!-- SECTION:FINAL_SUMMARY:END -->
