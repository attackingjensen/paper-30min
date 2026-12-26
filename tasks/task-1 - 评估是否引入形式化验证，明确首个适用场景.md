---
id: TASK-1
title: 评估是否引入形式化验证，明确首个适用场景
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T06:12:51Z'
updated_date: '2026-12-26T15:28:33Z'
field_updated_at:
  status: '2026-12-26T15:28:33.783Z'
  assignee: '2026-12-26T15:22:37.906Z'
  content: '2026-12-26T15:28:33.783Z'
labels: []
dependencies: []
references:
  - CONSTRAINTS.md
documentation:
  - doc-13
decisions:
  - decision-10
priority: medium
type: spike
ordinal: 1000
workflow_history:
  - at: '2026-12-26T06:12:52Z'
    status: To Do
  - at: '2026-12-26T15:22:37Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T15:28:33Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
原 Beads paper-30min-d5a 约定在本轮文档治理时评估。重构后翻译与会话可以并发，停止其中一项不得误停另一项。以此或其他具体的并发、恢复规则为例，判断形式化验证能补足什么，以及是否值得长期维护。引入技能或修改工程约束需要另行确认。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 选定一条具体规则，标明对应规格或决策，说明现有测试已覆盖和遗漏的行为。
- [x] #2 说明可以建模的状态、无法覆盖的实际行为及持续维护成本，和补充常规测试的方案比较。
- [x] #3 记录用户确认的结论。若引入，列出试点、验证方式和记录位置。若暂缓，说明再次评估的条件。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
核对 doc-13、decision-10 和重构后的停止路径，复跑受控并发用例。比较有限状态检查与常规回归的增量收益，待用户确认后记录结论。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### 规则与实现

在 53a6503 上核对 doc-13「发起和停止操作」「接续阅读和对话」、decision-10、doc-7 和 doc-10。同一工程内停止会话 A，不能停掉会话 B 或翻译。停止翻译也不能中断两条回复。停止完成后目标不再发新请求，已收到的回复片段和合规在途译文可保留。退出应用时的统一停止另算。

app/src/main/agent-service.ts 按工程和会话 ID 停止。收到发送命令时记下序号，准备完只对照该会话最后一次停止的序号。app/src/main/core-commands.ts 的 coreTranslationStop 经 translation/run.ts 调用 task-registry.ts 的 stopProject，按工程和语言选翻译任务。操作 ID 用于跟踪任务状态。

### 现有覆盖

Windows、Node 24、受控本机服务。在 app/ 执行 npm run build 成功，再执行下列命令。19 项通过，无跳过或失败。

```powershell
npx playwright test translation-electron.spec.ts desktop-agent-runtime-electron.spec.ts task-registry.spec.ts agent-shutdown.spec.ts translation-run.spec.ts translation-session.spec.ts -g 'R7 并发停止|R3 任务停止|按操作身份停止|Pi 并发会话|任务登记拒绝|停止只影响|确认期间取消|准备期间切回|准备中停止|用户在提交时停止|显式停止取消|Pi 回首页'
```

translation-electron.spec.ts:2111 的 R7 分别点击停止回复、停止翻译，检查另一项完成、模型请求和重开结果。R3 覆盖翻译准备期和运行期。另有跨工程隔离、提交时停止、迟到响应和排队输入用例。

### 现有测试缺口与临时验证

以下四个场景只做了临时验证，建议在原套件中补上。

- 复用 R7 的 controlledServer，暂停摘要翻译，通过 Electron 会话接口向同工程 A、B 发送消息，等两边都收到首段。分别通过会话接口停 A、停 B 或点停止翻译，再放行服务。停 A 或 B 时目标保留首段并标为已停止，另一条回复完整，正文翻译就绪。停翻译时没有发正文请求，两条回复都完整。
- 复用 agent-shutdown.spec.ts 的本机服务，同工程两次发送都等待读取设置，停 A 再放行。A 的发送被拒，B 收到回复，服务只收到一次请求。

### 形式化验证的收益和成本

一次性小模型枚举同工程会话 A、B 和翻译 T 的可达状态。各启动至多一次，全程最多一次定向停止。记录空闲、准备、运行、完成、取消及接收与停止序号。检查停止不改变其他任务的状态，准备结束时只有被停止的会话应被拦下。

限定范围内按会话判断未见违规。故意改成共用停止判断后，模型找到反例。A 和 B 都在准备，停 A，B 准备结束时也被拒。上面的服务实验重放了相同顺序，当前实现通过。故意改成停整个工程或忽略准备期停止，模型也能指出误停或继续发送的顺序。反例来自改错的模型。

模型能检查手写用例没选到的事件顺序。长期使用需同步任务身份、队列、重试、关闭和恢复规则，限制组合规模，并把反例重放到客户端。模型本身不能验证界面选中谁、进程消息是否送达、网络是否中断、服务商计费或磁盘恢复。现有测试能检查实际客户端和本机请求，但只覆盖选定的顺序。当前两条停止路径分开，复用现有受控服务就能覆盖发现的缺口。

本次只做评估。未运行全量回归或真实付费服务。已执行 npm run validation -- finish task-1-stop-isolation，未新增长期测试、技能、依赖或质量门槛。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
用户确认先用现有测试办法，暂缓引入形式化验证。优先补同工程两个会话与翻译分别停止、两个会话都在准备时单独停止的常规回归。若翻译和会话改用共同的停止机制，或补测后仍反复发生误停、停止后又发请求，再以同工程定向停止为首个试点重新评估。
<!-- SECTION:FINAL_SUMMARY:END -->
