---
id: TASK-22
title: A2 · 从任一引用精确往返原文或译文并说明失效原因
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T02:21:57Z'
updated_date: '2026-12-27T04:17:39Z'
field_updated_at:
  status: '2026-12-27T03:54:22.733Z'
  assignee: '2026-12-27T03:32:34.686Z'
  content: '2026-12-27T04:17:39.863Z'
labels: []
milestone: m-1
dependencies: []
references:
  - app/src/main/results/queries.ts
  - app/src/main/results/cards.ts
  - app/src/renderer/reader/ReaderResults.tsx
  - app/src/renderer/MarkdownDocument.tsx
  - app/tests/reader-electron.spec.ts
documentation:
  - doc-3
  - doc-6
  - doc-7
  - doc-8
decisions:
  - decision-10
type: enhancement
ordinal: 6000
workflow_history:
  - at: '2026-12-27T02:21:59Z'
    status: To Do
  - at: '2026-12-27T03:32:34Z'
    from: To Do
    status: In Progress
  - at: '2026-12-27T03:54:22Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-4 盘点确认 reader-electron 已覆盖长文原文引用和打开第二处链接。当前范围跳转只取首句，实际查询未传入退役记录。读者需要知道具体引用的是哪一段、还有哪些成果指向这里，以及原文或翻译变化后为何无法再定位。复用既有链接和批注，在单窗格即可验收。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 原文和译文的跨句、跨段与句内引用均可从指定 Markdown 链接回到对应语言和范围。仅在原视图标精确范围，另一语言按原句提示，相交标记可查看全部关联成果。
- [x] #2 能从卡片打开同文件中的指定一次引用，包括行内与引用式链接。内容变动先复核该次位置，无法确认时明确提示，不跳到相似文字或相邻位置。
- [x] #3 仅移动且证据吻合时仍可定位。错误论文、无效链接、原文修改、目标删除和译文变化给出对应原因，保留可复核的摘录。单个失效项不影响其他有效引用。
- [x] #4 在同一格式 2 工程用 Windows Electron 串联批注创建与编辑、重复和相交引用、原译文往返及修订后诊断，保留宽窄窗证据。删除原生批注不删除笔记成果。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先核对格式 2、稳定锚点和 Markdown 位置证据。独立工作树实现精确范围、指定链接复核与失效诊断。再用同一工程跑 Windows Electron 宽窄窗往返，复核差异后提交一个 PR。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
从 origin/main 53a6503 新建 feat/task-22-citation-navigation。Windows Electron 在原版同一工程中创建、编辑、删除批注和打开引用式第二处成功，返回后未标出跨段三个实际片段。新用例将这组操作与原译文切换、相交标记和修订诊断串联。

PR https://github.com/attackingjensen/paper-30min/pull/222 基于 53a6503，head 3c4e489。已按正文语言标出精确范围，另一语言按句提示。原生批注和笔记成果仍各自存储。临时跳转独立于阅读进度。没有更改工程格式、链接协议、依赖和翻译调度。

Windows Electron 验收
- 同一格式 2 工程先创建、编辑、删除原生批注，确认笔记字节未变。打开引用式第二处并回到跨段三处片段，点相交位置可查句内、整句及跨段成果。笔记已打开时在开头插入同目标链接，原卡片仍定位原先那次行内引用。
- 点击译文链接定位中文三处片段。切回原文提示对应整句，点击局部卡仅标该词。重译选中部分后显示译文变化和原摘录，修订删除末段后四个受影响链接单列删除诊断，局部引用仍有效。
- 重新生成证据可在 app 执行 npm run build 后执行 npx playwright test tests/reader-results-electron.spec.ts。宽窗 1800×900、窄窗 680×850 及修订后的截图保存在 tmp/validation/task-22/evidence 的 wide.png、narrow.png、diagnostics.png。使用本地受控译文，不调用真实服务。
- 非桌面真实工程查询覆盖多次修订、仅移动、移除后续句段、原文改动、错论文、坏链接及重译未改选区。Markdown 复核检查引用定义、重排、同偏移替换、重复段歧义、扫描和预览不一致。文件变更后，原段落和链接证据须唯一吻合，改写或有歧义时提示，不搜索相似文案。

验证与限制
- npm run test:fast 全部 728 项通过。npm run test:electron -- -g "reader-(selection-|position-|results-)?electron\.spec|Markdown|工程通知只重读变化的笔记|project-changes 笔记" 37 项通过。避免与并行验证竞争桌面，未在本地运行全套 Electron，交由 PR CI。
- build、check:fast、check:architecture、check:lint:type-aware、check:dependencies、git diff --check 通过。npm audit 低或中等级 5 项，高危或严重 0 项。Windows 默认检出 CRLF 时 format:check 报换行差异，git -c core.autocrlf=false checkout-index 导出的 LF 内容分批 oxfmt --check 全部 274 个文件通过，含本次 18 个文件。
- git merge-tree --write-tree 对 TASK-21 提交 6625fff 和本次提交无文本冲突。未合并或发布。

2026-12-27 04:17 UTC 已按用户要求合并 PR #222。GitHub 回读 MERGED，main 提交 b1388379893bf145294a200a30bbdbead206a7fa。PR head 3c4e489 的 Linux、Windows Electron CI 均通过，评审无未解决线程。独立 Windows Electron 对照 PASS。相同用例在旧版 53a6503 打开第二处后缺失预期三处高亮，新版通过。旧版安装依赖时遇到 ENOTEMPTY，使用锁文件相同的隔离依赖副本重新构建成功。另以已包含 #221 的 main 6801bd5 和 PR head 合成候选，生产构建和冲突草稿、相交成果两项桌面用例通过。实际合入文件树 90b82ef 与实测候选完全一致。未发布。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #222 完成指定 Markdown 引用与原译文选区的双向定位。重叠成果可查，无法确认位置时说明原因并保留摘录。Windows 宽窄窗同工程验收通过。

已合并至 main，提交 b138837。
<!-- SECTION:FINAL_SUMMARY:END -->
