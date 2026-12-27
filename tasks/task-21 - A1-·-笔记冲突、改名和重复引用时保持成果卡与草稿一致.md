---
id: TASK-21
title: A1 · 笔记冲突、改名和重复引用时保持成果卡与草稿一致
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T02:21:53Z'
updated_date: '2026-12-27T04:04:41Z'
field_updated_at:
  status: '2026-12-27T03:47:42.683Z'
  assignee: '2026-12-27T03:33:44.599Z'
  content: '2026-12-27T04:04:41.676Z'
labels: []
milestone: m-1
dependencies: []
references:
  - app/src/renderer/useMarkdownDocuments.ts
  - app/src/main/results/scan.ts
  - app/src/renderer/reader/ReaderResults.tsx
  - app/tests/reader-electron.spec.ts
documentation:
  - doc-2
  - doc-6
  - doc-8
  - doc-13
decisions:
  - decision-10
type: enhancement
ordinal: 5000
workflow_history:
  - at: '2026-12-27T02:21:55Z'
    status: To Do
  - at: '2026-12-27T03:31:45Z'
    from: To Do
    status: In Progress
  - at: '2026-12-27T03:47:42Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-4 盘点发现 #216 已能合并重复链接和打开指定引用，#219 已保护笔记草稿。仍需保证读者编辑笔记、遇到外部修改或整理文件后，返回正文看到的成果与有效草稿或磁盘版本一致。沿用现有单栏和扫描能力，已满足的行为只补验收证据。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 普通路径的未保存草稿优先于磁盘，外部修改冲突保留双方且只展示草稿一组卡。保存后使用新基线，丢弃后回到磁盘内容，旧扫描迟到不回滚。
- [x] #2 同文件、同规范锚点和语言视图合成一卡，保留每次位置与次数。不同范围、视图或文件不混合。首个有效引用决定摘录，删去最后一个有效引用后撤卡并保留无效项诊断。
- [x] #3 改名或移动后卡片和打开的文档跟随新路径，复制后各自独立。临时成果不入卡，正式保存到普通目录才出现。编辑或删除笔记链接不改动原生批注。
- [x] #4 在同一格式 2 工程以 Windows Electron 验证编辑、冲突、保存或丢弃、文件变动后返回正文，并用受控时序核对迟到结果。记录实际卡片、草稿和磁盘差异及限制。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
前置：独立工作树核对 doc-2/6/8/13 与 decision-10，先用 Windows Electron 复现。独立工作：对照扫描契约，同时做同工程桌面验收。共享状态：分支、测试配置和产物均隔离。最小拆分：同一笔记的冲突、丢弃、移动串行验证，单独控制旧扫描返回顺序。复验后提交一个 PR。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
从 origin/main 53a6503 建独立分支 fix/task-21-result-cards。Windows Electron 格式 2 工程复现：notes/result.md 的初始笔记草稿和磁盘外部版本同时在冲突对照中可见，回正文只有一张草稿卡。正文激活时关闭后台笔记并确认丢弃，仍显示初始笔记草稿，未恢复外部版本。旧扫描延迟返回时也复现。原因是原位删除后传入阅读器的 Map 身份不变，未重新扫描。现有 result-cards、result-scan、markdown-results 三组契约通过，复用分组与位置逻辑。

PR https://github.com/attackingjensen/paper-30min/pull/221，回归提交 535791a，修复 6625fff。useMarkdownDocuments 随文档更新生成未保存的路径和文本快照，丢弃最后一份草稿时同步刷新。正文不重新挂载，继续使用已有迟到响应保护。未改 IPC、扫描预算、磁盘写入、批注与格式。

Windows Electron 同一格式 2 工程实测
- 冲突对照保留初始笔记草稿和外部版本，正文只一张草稿卡。截住已完成的 coreResultCards 草稿回复，保持正文激活，关闭后台 result.md 并确认丢弃。新查询返回外部版本，释放旧回复并等待 IPC 往返和两帧后仍是外部版本，磁盘也为外部版本。
- 在外部版本上连续两次保存并读盘核对。经界面将 notes/result.md 移至 notes/archive/moved.md，原标签随之改名，继续保存写入新路径，旧文件不存在。复制到 notes/copy.md 后两张卡，改副本不改原件。tmp/candidate.md 不出现，移入 notes 后三张卡。清除 moved.md 最后一个有效引用后只剩副本和候选两张卡，仍列出 moved.md 的无效版本诊断，原生批注完整查询结果和哈希不变。
- result-cards.spec.ts 验证同文件同锚点两次引用合为一卡，保留第 5 行第 7 列及第 7 行第 9 列，以首个有效段落 First proof. 为摘录。不同文件独立。相同译文范围两次计入同一卡，另一范围及原文分开，缺失译文索引单列诊断。

复验与限制
- app 下 npm run build 后执行 npx playwright test tests/reader-electron.spec.ts -g 在正文丢弃 --repeat-each 3。原版失败，期望外部版本 出处，实得草稿笔记 出处。修复后连续三次通过，另有 5 项 Markdown 和工程通知专项通过。受控延迟与整理长流程只作本次专项验收，未增加常驻长测试。文件移动经工程内改名或移动命令验证，未推断外部任意重命名的文件身份。
- npm run test:fast 全部 721 项通过。check:fast、check:architecture、check:lint:type-aware、check:dependencies、构建、改动文件格式和 git diff --check 通过。依赖审计有 5 项低或中等级，零高危或严重，本次未改依赖。为避开并行桌面测试的系统剪贴板操作，本地只跑相关 Windows 专项。创建 PR 时 Linux 与 Windows CI 均在运行，未合并或发布。

2026-12-27 合入完成。PR #221 的 6625fff 通过 Electron CI 的 Ubuntu 和 Windows 两项检查，无待解决评审线程。独立 Windows Electron 对照验收 PASS，53a6503 丢弃后仍显示草稿笔记，6625fff 恢复为外部版本单卡，磁盘文件保持不变。已通过 gh 确认 #221 于 04:04:12 UTC 合入 main，压缩提交 6801bd5 与验收版本文件树一致。已执行 validation finish 和 merged，未发布。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #221 修复正文关闭后台冲突笔记后残留的草稿卡。同一工程的冲突、保存、丢弃、迟到扫描、移动、复制和临时成果均已通过 Windows Electron 专项验收。
<!-- SECTION:FINAL_SUMMARY:END -->
