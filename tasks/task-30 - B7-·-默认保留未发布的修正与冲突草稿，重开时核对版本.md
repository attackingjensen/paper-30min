---
id: TASK-30
title: B7 · 默认保留未发布的修正与冲突草稿，重开时核对版本
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T04:22:42Z'
updated_date: '2027-01-01T04:17:49Z'
field_updated_at:
  status: '2027-01-01T04:02:49.334Z'
  assignee: '2026-12-29T17:35:11.929Z'
  content: '2027-01-01T04:17:49.647Z'
labels: []
milestone: m-2
dependencies:
  - TASK-29
references:
  - app/src/renderer/reader/correction-draft.ts
  - app/src/renderer/reader/ConflictHost.tsx
  - app/src/renderer/useMarkdownDocuments.ts
  - app/tests/reader-correction-electron.spec.ts
  - app/tests/reader-conflict-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/240
documentation:
  - doc-9
  - doc-16
  - doc-2
  - doc-3
  - doc-6
  - doc-13
  - doc-14
decisions:
  - decision-10
modified_files:
  - app/src/main/arxiv/update.ts
  - app/src/main/document/merge.ts
  - app/src/main/main.ts
  - app/src/main/parsing/pdf-import.ts
  - app/src/main/preload.cts
  - app/src/main/project-service.ts
  - app/src/main/raster-image.ts
  - app/src/main/workspace-drafts.ts
  - app/src/main/workspace-store.ts
  - app/src/main/workspace-validation.ts
  - app/src/renderer/App.tsx
  - app/src/renderer/DraftDialogs.tsx
  - app/src/renderer/MarkdownDocument.tsx
  - app/src/renderer/WorkspaceRecoveryDialog.tsx
  - app/src/renderer/reader/ConflictHost.tsx
  - app/src/renderer/reader/CorrectionHost.tsx
  - app/src/renderer/reader/CorrectionStructure.tsx
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/reader/correction-draft.ts
  - app/src/renderer/reader/source-draft.ts
  - app/src/renderer/useMarkdownDocuments.ts
  - app/src/renderer/workspace-drafts.ts
  - app/src/renderer/workspace-session.ts
  - app/src/shared/contracts.ts
  - app/src/shared/document/merge.ts
  - app/src/shared/raster-image.ts
  - app/src/shared/workspace.ts
  - app/tests/arxiv-update.spec.ts
  - app/tests/desktop-agent-runtime-electron.spec.ts
  - app/tests/desktop.spec.ts
  - app/tests/document-merge-edge.spec.ts
  - app/tests/pdf-import-electron.spec.ts
  - app/tests/reader-conflict-electron.spec.ts
  - app/tests/reader-correction-electron.spec.ts
  - app/tests/workspace-recovery-electron.spec.ts
  - app/tests/workspace-store.spec.ts
  - app/tests/agent-results-electron.spec.ts
  - app/tests/agent-correction-electron.spec.ts
  - app/src/main/results/queries.ts
  - app/src/renderer/PdfReader.tsx
  - app/src/renderer/reader/ReaderResults.tsx
  - app/tests/markdown-views-electron.spec.ts
  - app/tests/reader-results-electron.spec.ts
  - app/tests/result-cards.spec.ts
type: feature
ordinal: 14000
workflow_history:
  - at: '2026-12-27T04:22:45Z'
    status: To Do
  - at: '2026-12-29T17:35:11Z'
    from: To Do
    status: In Progress
  - at: '2026-12-30T06:36:14Z'
    checked: {ac: [1, 2, 3, 4]}
  - at: '2027-01-01T04:02:49Z'
    from: In Progress
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
目前关闭正文页签时可取消或放弃未发布修正。读者需要暂时离开修正、来源合并或笔记冲突处理，重开后能取回自己的输入。复用 B6 已建立的恢复会话。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 关闭未发布修正或冲突页时默认保留恢复草稿，也可取消关闭或明确放弃该实例的输入。保留不等于发布或覆盖文件，丢弃不误删其他视图、其他恢复会话或仍在使用的共享草稿。
- [x] #2 重开、搬迁或异常退出后可取回最后完整保存的草稿与冲突选择。复核正文版本、来源候选与文件基线。基线变化先展示草稿和差异，不能自动套用旧选择、覆盖磁盘或发布。
- [x] #3 保存失败或恢复数据损坏时明确提示，上一份完整记录仍可使用，提供复制或导出可取回内容的途径。不得因恢复失败清空输入。
- [x] #4 在 Windows Electron 复验默认保留、取消和明确丢弃，覆盖原文修正、来源冲突及 Markdown 外改冲突。对照保存中断、外部版本推进和恢复失败前后的输入、磁盘与当前正文。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 B6 会话中独立保存草稿索引与实际载荷，完整核对后再换恢复指针。按视图保留原文修正和来源冲突，Markdown 同文件共享。关闭默认保留，并提供取消、明确放弃和失败时复制。重启或搬迁时复核基线，旧选择不得自动套用。用中断、损坏、外部版本前进和 Windows Electron 关闭、重开验证三类输入与磁盘的一致性。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
B6 已合，按恢复会话实现独立输入、逐实例关闭和恢复。来源冲突不再随每次选择改写共享候选，发布前用本视图完整选择复算；arXiv、PDF 重解析、合并和冲突候选定向 73/73。工作区存储契约初验 24/24，继续桌面和故障复验。

按用户要求在 TASK-38 完成时暂停。TASK-30 保留 In Progress，29 个文件只做了本地 WIP 2acda97f7edf（树 af81fab4，基于 38ef50a），工作树 D:/codex_project/p30-b7，分支 feat/task-30-draft-recovery，未推送、未建 PR。用户希望本任务单独 PR，可在完成后推送，CI 留后看，不合并。TASK-39/40 不启动。
本次构建、快速检查、架构、类型感知 lint、依赖审计、暂存区敏感信息检查通过。运行中工作区竞争保存并重开的场景连续 2 轮通过，非桌面定向 110/110。94 个 Windows Electron 用例 91 过、2 个真实模型场景跳过、1 失败。测试日志、失败上下文与 trace 留在该树 tmp/validation/b7/evidence/paused-2acda97-*，阶段决策在 tmp/validation/v2-final/decisions.tsv。
接续先复现 tests/desktop.spec.ts:71。当前格式 2 的默认保留关闭会让旧的“窗口关闭保护保留草稿”断言在 Electron 上下文销毁后失败。保留旧工程的取消与明确放弃保护，验证格式 2 只读文件在关闭、重开后保留输入且不改原文。审查未通过，待处理来源冲突的保留关闭和返回阅读需等持久化成功，显式 flush 在内容不变时仍应复核外部指针和损坏，保留失败后恢复 Markdown 自动保存，原图删除时让用户可取回换图草稿。复核完整选择的函数命名和重复注释、保存一直失败时的退出与重试。同步主干后需重新做本地验证与独立验收，暂不勾选 AC。

按用户要求恢复 TASK-30，单独提 PR，暂不合并，不涉及 TASK-39、40。原 WIP 接到 main 5a2f133，range-diff 无变化。窗口旧测试在 580eb1b 实测上下文已关闭，拆开旧格式取消或放弃、新格式保留并重开，两场景均通过且原笔记文件不变。取消新建后自动保存中断、保存一直失败无法离开、输入未变时漏检外部指针三个场景原版本 3 败，修复后 Windows 生产 Electron 连续两轮 6/6。竞争分支上代丢失已复现，保留本分支上代后 37 项存储及会话测试通过。来源关闭、换图取回、单份草稿索引损坏处理继续做整合复验。

整合回归 96 项非桌面与 20 项 Windows 生产 Electron 通过。补测恢复指针无法写入时明确放弃仍关闭并清空当前输入，原版失败；改为排除要放弃的实例写入并复核成功后再移除。桌面关闭与重开定向 10/10，含来源返回阅读、双视图丢弃、Markdown 外改和失败重试；存储、arXiv 与 PDF 64/64，含索引损坏时只允许复制摘要一致的载荷。独立审查发现删除段落会使父级冲突消失，按未选择清单校验导致重开误拒绝。新增用例先失败再修复，重开与发布共用完整选择重算和校验，合并边界 6/6。正在整体验证，不涉及其他任务。

独立评审继续发现单份索引损坏后连续保存会丢失原载荷的复制入口。回归先失败，保留并重核可信布局后存储/会话 39/39，另一次独立复核通过。分步提交 a5402f2、ad9fa9b、1701f39、e130963，前三个独立目录类型检查和定向 39、39、11 项分别通过，整合非桌面 801/801。桌面全量发现退出时旧工程与会话脱节、异常退出及后台重开时测试未处理保存失败选择，改为配对工程与会话，并在对应测试明确校验提示及退出。另一目录复验 Agent 逐项授权后重开、工程进程退出及 Markdown 移动 @good 连续 3 轮 9/9，PDF 旧会话退出 2/2 无新增上传。另有三项系统剪贴板断言读取为空，系统接口 OpenClipboard 两次返回拒绝访问 5，不改权限或断言，待 Windows CI 复核。

最终提交 8932bc9b，另一个干净目录独立构建通过。Windows 生产 Electron 定向 25/25（无跳过），存储与合并边界 37/37。另实跑共享 Markdown 双视图，四处检查均通过：两栏输入与冲突同步，关闭其中一栏后另栏和再开视图均保有最新内容，最后一栏取消与默认保留后退出重开可对照最新外改，明确放弃后再启动无残留。外改文件与工程清单按字节核对一致。三类草稿的四项验收已通过。使用受控服务，复制入口与可复制内容已核对，独立脚本未写入系统剪贴板。任务分支已推送，按要求独立开 PR 暂不合并。

独立 PR #240 已提交 https://github.com/attackingjensen/paper-30min/pull/240 ，目标 main，5 个提交，未开启自动合并。Ubuntu CI 已通过。另用隔离的生产 Electron 在一份草稿载荷损坏的场景下点击复制按钮，模拟系统拒绝后可完整选中多行文本，再模拟成功核对实际传给剪贴板接口的字串，含中文、空行和特殊字符。原文件、工程清单、完整与损坏载荷、当前指针均不变，选择完整上代并正常退出。验证不写用户剪贴板。四个临时开发和验收工作树已收回。

PR #240 的 8932bc9b 已通过 GitHub Electron CI（https://github.com/attackingjensen/paper-30min/actions/runs/52696194398）。Ubuntu 质量检查与 801/801 非桌面通过。Windows 平台专项 9/9，Electron 305 通过，3 个真实模型用例按配置跳过。首次 Windows 旧引用定位用例同时匹配文件打开失败和回链读取失败两条提示，304 通过、1 失败、3 跳过。该断言及两处提示主干均已有，本机两轮通过，原提交重跑一次通过，未改动此测试。最终本机 check:full 非桌面 801 通过，桌面 302 通过、3 跳过、3 项剪贴板断言读空（OpenClipboard 错误 5），该 3 项在远端两轮均通过。未启用真实模型或外部处理服务。已执行 finish 并核对两个目录均无到期验证产物。无未解评审线程。按用户要求暂不合并，保留 In Progress 等待合入，未发布。

用户已授权解决 #240 冲突并在验收、独立验证及 CI 全部通过后自动合入，合入后清理，暂不发布版本。沿用 feat/task-30-draft-recovery 和 #240，将包含 TASK-39、40 的 main 2241218 合入 8932bc9。补验手工和 Agent 换图、保留关闭后 Agent 写入保护、关窗持久化、损坏恢复和外改基线。

在用户授权合并后将 main 2241218 合入原分支，b3b8fc6 同时保留工程图与本地换图预览、关窗保存和 Agent 写入保护。新加 Windows Electron 交叉用例先复现重启后正文漏掉已关闭笔记的草稿引用，e54c68d 修复首次扫描后通过。已核对恢复输入、磁盘外改原文、成果卡及授权写入仍被拒绝。下一步按同一提交做独立复验、全量与 CI。

最终候选 3d23d49 已推送原 PR #240，GitHub 确认 base 为 2241218 且无冲突。手工修正发布后原本立即读取 DOM，首轮 9/10 的现场显示正在读取正文。改为核对新版本和已就绪的目标句，保留全部断言，双进程重复 5/5，图片候选、手工修正、来源冲突及 Agent 写入等交叉用例复跑 10/10。格式、凭据、工程边界及类型感知检查通过。完整验收跟踪 https://github.com/attackingjensen/paper-30min/actions/runs/53076769625 。

独立验证 b7_sync_verifier 已对 3d23d491780fa4ec8ff924c2ead20202e9fe3c64 给出 PASS+NOTES，4/4 验收通过。与 2241218 的真实 Electron 对照复核了两视图输入与版本推进、关闭笔记后审批 save_result、手工替换图与 Agent 候选并存。原图、候选、手工图分别为 31、53、79px。专项首轮 24/25，其中 1 项在故障注入前重命名目录出现 EPERM，最终提交串行复验 6/6 覆盖该例和 5 项修正选区。Ubuntu 与本机非桌面各 807/807 通过。未启用真实模型。

3d23d49 本地完整回归共 807 项非桌面通过，桌面 330 通过、3 项 W2 跳过、1 项旧引用同时匹配打开失败与后台扫描提示。远端 Windows 首轮 330/1/3，Agent 等待审批前受控请求失败，本机同一例共 4 次通过，原提交远端重跑该项也通过。第二轮 Windows 329/2/3，定位到 Markdown 文件放回后后台读盘和点击重试竞争，以及 PDF 翻页中移动窗格时自动缩放采用了中途坐标。调整读取时机验证自动和手动请求，保留所有断言。150ms 滚动延迟对照在修复前连续 3 次退回第一页，改为缩放前完成目标页后连续 4 次停在第二页。后台成果扫描与旧引用操作分别给出刷新或重新定位提示，新增旧版本扫描断言。未放宽质量门槛。

PR #240 已于 2027-01-01 04:01 UTC 合入 main，提交 969431a3f5f78f59cbebaaf188ad7bf16da2e256。合入前确认 main 为 2241218，PR 头为 5082d9f，无冲突、未解决评审和待完成检查。主干文件树与最终验收提交一致（de2f185）。最终增量独立复验 PASS+NOTES，6 项契约、16 项桌面专项通过。对照前版复核 160ms 和 220ms 延迟下跨栏翻页保持第二页，以及自动刷新中的 Markdown 手动重试、原件与换行。此前隔离复验的故障准备临时占用已复测通过。Windows 本机 npm run check:full 通过 807 项非桌面、331 项 Electron，失败和不稳定项均为 0，3 项真实模型按默认配置跳过。依赖审计无高危和严重问题，4 项低或中等风险。

https://github.com/attackingjensen/paper-30min/actions/runs/53082214180 最终通过。Ubuntu 质量检查和 807 项测试通过，Windows 平台 9 项、桌面 331 项通过，3 项真实模型按配置跳过。首轮 Windows 329 项桌面通过，原生对话排队和改名后光标 2 项失败。原提交下两项本机单进程各 3 次、双进程各 6 次通过，保留断言与失败追踪，单独重跑 Windows 作业一次通过。未发起真实模型请求或版本发布。

合并后在 main 969431a 的独立工作树重新构建，工作区与竞争恢复、草稿、成果及 Agent 修正契约 55/55，Windows Electron 集成 48/48，无重试、失败或跳过。覆盖 B7 全部场景、TASK-39/40 的修正候选与成果写入、跨栏翻页、手动重试、旧引用和两项此前 Windows 上的波动。主干 CI https://github.com/attackingjensen/paper-30min/actions/runs/53085728292 首轮通过，Ubuntu 质量检查和 807 项非桌面测试通过，Windows 平台专项 9 项和桌面 331 项通过，3 项真实模型测试按默认配置跳过。

已复核 TASK-24 至 TASK-41 共 18 张任务均为 Done，71/71 项验收，TASK-30 记录的 44 个文件与合入差异一致。已完成 b7、b7-verify 和 v2-final 的验证清理，b7、v2-final 登记 #240 合并时间，保留有效证据和决策记录。移除两棵工作树及其依赖、构建与测试副本，回收 3 个到期证据目录的 261 个文件，清理预览无到期项。未发布版本。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
原文修正、来源冲突和 Markdown 外改冲突在关闭时默认保留，也可取消或明确放弃。重开、搬迁或中断后先核对版本，旧选择不会自动发布或覆盖外改。写入失败可重试，损坏时保留可取回的内容。关掉笔记再重启后，成果卡仍识别未保存输入，Agent 不能覆盖草稿。四项独立验收通过，PR #240 已合入 main（969431a），未发布版本。
<!-- SECTION:FINAL_SUMMARY:END -->
