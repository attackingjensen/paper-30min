---
id: TASK-40
title: D5 · Agent 按授权保存带真实回链的成果与原生批注
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:58Z'
updated_date: '2027-01-01T02:11:09Z'
field_updated_at:
  status: '2027-01-01T02:03:50.301Z'
  assignee: '2026-12-30T07:53:33.922Z'
  content: '2027-01-01T02:11:09.570Z'
labels: []
milestone: m-4
dependencies:
  - TASK-38
references:
  - app/src/main/agent-tools.ts
  - app/src/main/annotations/commands.ts
  - app/src/main/results/queries.ts
  - app/tests/reader-results-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/242
documentation:
  - doc-2
  - doc-8
  - doc-10
  - doc-13
decisions:
  - decision-1
  - decision-10
modified_files:
  - app/package-lock.json
  - app/src/main/agent-annotation.ts
  - app/src/main/agent-results.ts
  - app/src/main/agent-service.ts
  - app/src/main/agent-tools.ts
  - app/src/main/agent-turn.ts
  - app/src/main/annotations/commands.ts
  - app/src/main/annotations/store.ts
  - app/src/main/chat-materials.ts
  - app/src/main/preload.cts
  - app/src/main/project-service.ts
  - app/src/main/results/markdown.ts
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/App.tsx
  - app/src/renderer/MarkdownDocument.tsx
  - app/src/renderer/agent.css
  - app/src/renderer/session-drafts.ts
  - app/src/renderer/useMarkdownDocuments.ts
  - app/src/shared/contracts.ts
  - app/src/shared/results.ts
  - app/tests/agent-annotation-electron.spec.ts
  - app/tests/agent-results-electron.spec.ts
  - app/tests/agent-results-fixture.ts
  - app/tests/agent-results-intent.spec.ts
type: feature
ordinal: 24000
workflow_history:
  - at: '2026-12-27T06:38:01Z'
    status: To Do
  - at: '2026-12-30T07:53:33Z'
    from: To Do
    status: In Progress
  - at: '2027-01-01T02:03:50Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
读者希望将明确选中的讨论保存为笔记、精解、记忆卡片或批注。沿用 TASK-21、22 已交付的回链及批注校验，避免生成失真的引用。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 仅按当次明确要求写入指定普通路径或授权范围内的批注。Markdown 引用能回到实际原译文范围，临时成果未正式保存不入卡，批注与笔记可独立删除。
- [x] #2 已有文件先读后改，保护外部改动和未保存草稿。正文、选区或文件基线过期时保留双方并说明原因，不覆盖受管数据。
- [x] #3 读者能从工具卡核对实际路径、修改与失败，普通讨论、拒绝、停止和无权分支不新增写入或收费请求。
- [x] #4 受控 Windows Electron 核对新建、更新、冲突、重开及成果双向跳转，比较工具报告、文件和批注记录。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
使用当轮明确指定的目标，复用正文锚点和原生批注流程。核对文件读取基线、未保存草稿、原译文选区与工具回执。Windows 受控模型验证新建、编辑、保护、双向跳转、重开与删除独立性。独立验收与完整 CI 通过后合入本任务 PR。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线 main 5a2f133。独立 Windows 受控模型在普通选区讨论里擅自返回 save_result 或 create_annotation，两个场景都未改写笔记，但每次额外发起一次模型请求。按当轮明确选择的操作、路径、原译文和文件读取基线逐项校验，覆盖无权时停止续问。

2f3f67e 本轮授权、选区和会话草稿隔离回归 5/5。成果写入初轮生产 Windows Electron 6/6，覆盖多选区原译文重开、双向定位，先读后改、拒绝停止和分支越权，请求次数不增长，保护组合输入草稿与外部变更，并核对精解、记忆、临时路径的实际入卡情况。原生批注与独立验收进行中。

4b9b15c 阶段 Windows Electron 10/10，原生批注和笔记独立、整句重译失效、侧车变更、手工推进正文、干净编辑视图刷新。额外重现目标在确认期间被新建和改名，磁盘保留且重新读取追加正常，越权保存及批注均只有首次请求。独立审查复现越界读取、0 行读取被误算作已读，及失效后残留空目录。修复后 Windows Electron 14/14，继续验证有效基线不会被失败读取覆盖。

TASK-39 合入 abe9d5e 后，TASK-40 重新核对修正、成果、批注和 PDF 核验之间的授权边界。2ca64aa 的 Windows 生产 Electron 专项 23/23，额外受控联动 9/9，最小窗口 560×500 能完成保存确认。修复“拒绝”被误报为“停止”，分支保留历史回执。主机中断时的本机全量测试未完成，旧日志不作为通过依据。审查追加复现 Windows 已有目录和文件大小写不符仍发请求、替换半个 Unicode 代理对仍弹确认；754d5cd 修复后 2/2，确认期间文件仅变更大小写也保留改名后的文件和提案，完整字符可替换。静态、格式、架构、凭据和 17 条快速用例通过。C5 发现原锁内 Agent SDK 间接依赖 ws@8.23.1 的高危项，按公告 GHSA-25qv-j4h4-x525、GHSA-8862-65x6-997w 最小更新到 8.23.4，未改检查规则。

PR #242 指向 main，最终提交 69d1849。在全新安装后，Agent SDK 的两个依赖方共用 ws@8.23.4，npm run check:dependencies 扫描 572 项，0 高危、0 严重，原 4 项低中危未增加。所有 7 条提交通过凭据检查。最终独立对照与本机全量回归、CI 53069738023 已启动。

最终独立验收 PASS，对照主干 abe9d5e 和候选 69d1849。相同场景中越权保存、越权批注及普通讨论合计请求数从 5 降为 3，两侧无越权写入。隔离工作树按新锁全新安装及生产构建，Windows Electron 自建探针 4/4，草稿、重译、正文、批注记录竞争等官方专项 6/6。实测跨不同单元原译文双向定位精确，重开无追加请求，删除笔记和批注互不影响。重复文本替换、误读另一文件、跨轮及分支复用读取均失败且原件不变，同轮重读后追加一条真实链接并保留 CRLF。使用受控 localhost、合成材料，未调用真实模型。证据 ivf40-parent-probe、ivf40-final-probe 与 ivf40-final-electron 已归入 d5。Ubuntu CI 和本机非桌面 793/793 已通过。

最终 69d1849 本机 npm run check:full 退出 0。非桌面 793/793，Windows 生产 Electron 311 通过、3 跳过、0 失败，仅跳过既有 W2 真实模型三项。成果 15、批注 3、修正 7 条桌面用例全部通过。CI 53069738023 首次 Windows 作业在 workspace-electron.spec.ts:425 翻页仍为 1/2，其余 310 项通过，3 项跳过。PDF 翻页逻辑和该用例未改，隔离 QA 上 npm run test:electron -- workspace-electron.spec.ts:425 --workers=1 --repeat-each=5 为 5/5，完整本机套件该用例也通过。已在相同提交重跑原作业。

GitHub Actions 53069738023 的 Windows 重跑通过，Ubuntu 通过，合并前无未解决的评审。回读 PR #242 已合入 main，2241218 与验收提交 69d1849 的完整文件树均为 f0cc547。主干隔离重建通过，npm run test:fast -- --workers=1 agent-results-intent.spec.ts session-drafts.spec.ts markdown-results.spec.ts agent-correction-store.spec.ts agent-correction.spec.ts 共 19/19，npm run test:electron -- --workers=2 agent-results-electron.spec.ts agent-annotation-electron.spec.ts agent-correction-electron.spec.ts workspace-electron.spec.ts:425 共 26/26，含双栏 PDF 翻页。证据 d5/evidence/integrated-main.log。本次未执行真实模型调用、打包、签名、安装或版本发布。

主干最终回归通过。#242 落地后的 main 提交 2241218 在 GitHub Actions 53072931037 首次执行时 Ubuntu 与 Windows 均为 success。#241 落地提交 abe9d5e 的主干检查 52726765873 也均通过。已登记两次合入并按生命周期清理 scratch 和三棵临时工作树，保留验证证据与决策记录。未合并 TASK-30 的 #240，未发布版本。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已合入 PR #242（2241218）。读者可将讨论保存为指定 Markdown 成果，或在单个精确原译文选区创建原生批注。每次改动先核对实际位置和内容，重开后可从成果卡与回链双向定位。保留未保存草稿与外改，拒绝、停止和无权分支不新增写入或模型追问。
<!-- SECTION:FINAL_SUMMARY:END -->
