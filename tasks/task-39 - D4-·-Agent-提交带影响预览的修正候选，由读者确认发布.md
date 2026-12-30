---
id: TASK-39
title: D4 · Agent 提交带影响预览的修正候选，由读者确认发布
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:53Z'
updated_date: '2026-12-30T10:04:18Z'
field_updated_at:
  status: '2026-12-30T10:04:18.654Z'
  assignee: '2026-12-30T07:53:46.014Z'
  content: '2026-12-30T10:04:18.654Z'
labels: []
milestone: m-4
dependencies:
  - TASK-38
  - TASK-34
references:
  - app/src/main/document/correction.ts
  - app/src/renderer/reader/CorrectionHost.tsx
  - app/src/main/agent-tools.ts
  - app/tests/reader-correction-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/241
documentation:
  - doc-3
  - doc-6
  - doc-8
  - doc-10
  - doc-13
decisions:
  - decision-10
modified_files:
  - app/src/main/agent-correction.ts
  - app/src/main/agent-service.ts
  - app/src/main/agent-turn.ts
  - app/src/main/chat-materials.ts
  - app/src/main/core-commands.ts
  - app/src/main/correction-candidate.ts
  - app/src/main/correction-evidence.ts
  - app/src/main/correction-record.ts
  - app/src/main/correction-scope.ts
  - app/src/main/document/correction.ts
  - app/src/main/pdf/verification.ts
  - app/src/main/project-core.ts
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/reader/CorrectionCard.tsx
  - app/src/renderer/reader/CorrectionStructure.tsx
  - app/src/renderer/session-drafts.ts
  - app/src/shared/contracts.ts
  - app/src/shared/correction-review.ts
  - app/src/shared/document/tree.ts
  - app/tests/agent-correction-electron.spec.ts
  - app/tests/agent-correction-store.spec.ts
  - app/tests/agent-correction.spec.ts
type: feature
ordinal: 23000
workflow_history:
  - at: '2026-12-27T06:37:56Z'
    status: To Do
  - at: '2026-12-30T07:53:08Z'
    from: To Do
    status: In Progress
  - at: '2026-12-30T10:04:18Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
读者要求纠错后需要先看实际修改及关联影响。复用 C4 和既有正文发布流程，Agent 没有直接发布或覆盖原件的权限。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 有明确授权才形成限定对象的修正候选，绑定所见版本、原内容、修改和必要查证依据。普通讨论、越权和无依据的来源结论不能产生已发布修正。
- [x] #2 读者能在修正流程查看内容、顺序或资产差异与批注、译文、核验影响。逐项解决冲突并明确确认才可发布。
- [x] #3 拒绝、停止、失效基线和发布失败时不改当前正文或来源，保留可复核输入和原因。工具卡区分候选、已发布和失败。
- [x] #4 在 Windows Electron 用受控模型核对文字与结构候选、外部版本推进、拒绝、发布和重开，验证实际版本与关联变化。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以已合入的 TASK-34、38 为基线，复用当轮授权、正文修正预览与读者确认发布。验证文字和结构候选、证据、版本冲突、拒绝、停止、重试、发布关联影响及重开。通过独立验收与完整 CI 后合入本任务 PR。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线 main 5a2f133。Windows 生产 Electron 回归逐项授权、核验、旧讨论会话、成果双向跳转和迟到引用 5/5。独立受控模型对普通讨论强行返回 propose_correction，未改变正文或笔记，但首次回复后模型再次收到请求，实际 2 次、预期 1 次。将本轮意图、受限参数预检、超限与未授权的停止行为纳入回归。

1886cd1、13b5779 已按暂存内容隔离检查。范围与发布回归 29/29，含连续 HTML 范围拼接、错误对象拒绝、换图、影响在确认前变化后重新核对、重复发布保护。初轮生产 Windows Electron 3/3，包括本轮 PDF 实读、拒绝及停止、重开文字候选与结构合并、其他候选随版本推进失效。继续检查独立版本推进和发布失败恢复。

独立复核发现发布时新批注计数、解析 PDF 的父原件和图像页需补验。受控版本目录被占用时，发布失败不改 current，重开后用原候选重新确认成功。非本轮的核验、写文件、编辑、脚本原各续问一次，修复后 4/4 只发起一次请求。870eb71 将已确认影响绑定至发布版本，实测额外批注从 0 到 1 后历史计数仍为 1。生产 Electron 对照 PDF 实际原页恢复图片，移走父级原始 PDF 后旧候选失效，恢复后重新核对可发布。

PR #241，独立验收通过。Windows 生产构建对照基线 5a2f133 与候选 1e77584。独立探针基线 1/1、候选 3/3，普通讨论遭越权工具请求时从两次模型调用降为一次。跨轮 PDF 证据、相同摘录错误位置被拒。占用版本目录导致发布失败后，重开可查看原因和候选，重新逐项确认后发布新版本，批注、核验和译文呈预期状态，PDF 摘要不变。移动段落保留节点与有效关联。npm run test:electron -- agent-correction-electron.spec.ts --workers=1 通过 7/7；npm run test:fast -- agent-correction.spec.ts agent-correction-store.spec.ts --workers=1 通过 5/5。使用本地受控服务和夹具。托管 Windows 已通过。Ubuntu 首次 project-changes.spec.ts:78 通知合并计数异常，同项本机连续复跑 10/10，已原提交重跑失败作业。

#241 以 1e77584 经独立验证通过，GitHub Actions 52714395969 同提交重跑后 Ubuntu 与 Windows 均成功，无未解决评审。回读 MERGED，main 上的 abe9d5e 与受验代码树 9e8809d 相同。本机早期 d2e049a 的 npm run check:full 中非桌面 791/791，Electron 286 通过、3 项真实模型按配置跳过、7 项失败（3 项剪贴板及主机连接中断期间 4 项桌面异常）。最终 1e77584 重新生产构建，按文件和行号串行复跑该 7 项全部通过，含复制回链、核验记录、译文纠正和页签迁移。未调用付费模型，不含发布或安装验收。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已合入 PR #241（abe9d5e）。在原文选区明确要求后，Agent 可提出文字、段落或图像修正。读者核对原文、依据和关联影响后决定发布。过期、拒绝、停止和失败不会改当前正文或来源，候选与处理结果可重开复核。
<!-- SECTION:FINAL_SUMMARY:END -->
