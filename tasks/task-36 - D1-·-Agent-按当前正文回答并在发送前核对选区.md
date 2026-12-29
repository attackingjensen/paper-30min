---
id: TASK-36
title: D1 · Agent 按当前正文回答并在发送前核对选区
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:40Z'
updated_date: '2026-12-29T15:40:34Z'
field_updated_at:
  status: '2026-12-29T01:49:26.546Z'
  assignee: '2026-12-27T06:50:03.984Z'
  content: '2026-12-29T15:40:34.442Z'
labels: []
milestone: m-4
dependencies: []
references:
  - app/src/main/agent-service.ts
  - app/src/main/chat-materials.ts
  - app/src/renderer/session-drafts.ts
  - app/tests/desktop-agent-model-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/224
  - https://github.com/attackingjensen/paper-30min/pull/229
documentation:
  - doc-3
  - doc-6
  - doc-7
  - doc-10
  - doc-13
decisions:
  - decision-1
  - decision-2
  - decision-10
modified_files:
  - app/package.json
  - app/package-lock.json
  - app/src/main/agent-service.ts
  - app/src/main/agent-tools.ts
  - app/src/main/annotations/commands.ts
  - app/src/main/chat-materials.ts
  - app/src/main/document-tool.ts
  - app/src/main/pdf-tools.ts
  - app/src/renderer/AgentMessage.tsx
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/AgentReferences.tsx
  - app/src/renderer/App.tsx
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/session-drafts.ts
  - app/src/shared/chat-input.ts
  - app/src/shared/chat-selection.ts
  - app/src/shared/contracts.ts
  - app/src/shared/document-text.ts
  - app/src/shared/document/tree.ts
  - app/src/shared/reader/selection.ts
  - app/tests/agent-document-electron.spec.ts
  - app/tests/session-drafts.spec.ts
type: feature
ordinal: 20000
workflow_history:
  - at: '2026-12-27T06:37:41Z'
    status: To Do
  - at: '2026-12-27T06:50:03Z'
    from: To Do
    status: In Progress
  - at: '2026-12-29T01:49:26Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
读者选区提问目前以文本追加，Agent 的提示仍指向旧转录路径。需要在格式 2 工程中按当前正文阅读，保留选区来自哪一版的事实。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 普通讨论只提供当前页面和必要结构线索，按需读取当前版本的章节、句子、公式、表格和图注，标明降级内容。无需旧转录稿或完整 PDF，不自动附全文、写文件或登记核验。
- [x] #2 选区含原句、所属单元、章节和必要邻文，译文另附译文摘录与对应原文。可预览、移除或补充，切页不替换，明确发送前不请求模型。
- [x] #3 发送或补充消息前核对工程、正文与译文版本及摘录，变化时保留输入并提示重取。历史与分支保留当时版本和摘录，不把本地修正冒充来源。
- [x] #4 用受控模型在 Windows Electron 核对纯 HTML 和 PDF 工程的实际请求、原译文切换、正文更新、会话重开及无模型时的历史访问。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在 feat/task-36-context 分支将活动文档和选区版本随会话输入提交，主进程校验后按需读取正文。用受控模型核对实际请求、拒发、历史和分支。与 TASK-24 的交接点限于活动页和提问动作。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
原版 6609e99 的 npm audit 返回 5 项低中危、0 项高危及严重。Pi 固定 semver 7.8.5 使 M4 超出历史基线 1 项，单独核验仅对齐到项目已有的 7.8.6 的影响。

PR #224（5b1a729）仅覆盖 Pi 的 semver。独立工作树重新 npm ci，Pi、Electron 下载器及 dependency-cruiser 都解析 7.8.6。npm audit 从 569 包中 5 项低中危回到 568 包中 4 项，均无高危和严重项。SDK 未升级。正文工具与选区在 feat/task-36-context 另行验证。

前置 PR #224 在独立的全新安装中通过 10/10 Windows Pi、停止、切换和历史回归。提交版静态门禁、构建、716 项非桌面和 210 项桌面通过，3 项沿用规定的 W2 环境跳过。CI 两平台均通过（actions/runs/52073007541）。main 确认合入 a9b5863，未发布版本。TASK-36 主体仍在验证。

D1 接入已发布当前正文和选区。初版 7 个受控模型新场景、37 条快速契约通过。重启运行时两项旧用例在高并发环境失败，独立串行重验中。独立核对 73ea088 发现多根章节在三方合并后按对象顺序排列，可能与正文不一致。已将阅读块首次出现的章节顺序与正文校验统一，并在受控 HTML 工程中刻意反转存储顺序。

第一轮独立受控验证捕获存储属性顺序影响目录。改为与正文校验共用阅读顺序，增加反转根章节对象与真实工具响应断言。45 非桌面和 34 Windows 桌面（含 TASK-41 并发停止四例）通过，继续验证双栏切换后发送保留的选区和活动页签。

独立复验 3284d08 发现中译文选区横跨独立公式时仅附原文。4e37f94 已将降级整块中的原句、译句及版本一起核对，重译后拒发且保留输入。16 非桌面、16 Windows Electron 通过。独立工作树原复现同脚本再次执行，实际模型请求和预览均含两侧译文。待最终独立复验和 CI。

PR #229 4e37f94 复核章节顺序及跨公式译文选区，新增 Windows 重译后拒发旧摘录并保留输入。独立 17 非桌面、9 Windows 桌面和旧失败脚本通过，与 #230 组合静态、构建、53 非桌面及 12 桌面通过。首次 CI 52084208254 Ubuntu 通过，Windows 旧会话选择等待超时、R7 历史用户文字多出阅读上下文。暂停合并，排查跨会话持久化与模型输入边界。

CI #229 大小写路径别名在本地复现写锁占用，改用规范 root，关窗前核对 Pi 回复实际落盘。R7 原断言未改，58ea318 分离显示文本与模型上下文，Windows 三项各连续通过 3 次、相关 19 桌面和 8 非桌面，另独立 10 桌面与 7 非桌面通过。完整合法 JSON 示例在无上下文时仍可能被误分类，已实测先红。正给自动附加部分记录独立来源标志。

独立复核 1e79c15，#229 已 squash 为 45c3792，合并树与验收树一致。Windows Electron 受控模型 17/17，另跑 2 项工程路径别名与流式回复落盘反例均通过。HTML 与 PDF 讨论只携带当前版本、页面和至多 8 项章节提示，按需 read_document 分页读取（每次至多 12000 字符）、公式、表图与降级，只有显式附加 PDF 的该条消息读取附件。不自动传全文、写文件或登记来源。原文、译文和跨公式选区均在发送时核对工程、版本、摘录，切页、重译、停止时排队补充、会话重开、无模型历史和分支都已核对。用户手写完整/残缺 JSON 可原样重开，自动附加部分只凭会话元数据区分。独立静态、生产构建、架构 199 模块通过。123 项非桌面首轮 122 通过，agent-shutdown 启动 0ms 异常退出 0xc0000409，隔离连续 3 次通过。CI 52424263729 Ubuntu 732，Windows 9 加桌面 243 通过，沿用已有 3 项跳过。只使用受控服务，不含后续来源固定和授权写入。

最终集成 015035c。隔离工作树全新 npm ci，npm run check:full 通过。非桌面 757/757，Windows Electron 双进程 268 通过、3 项 W2 真实模型环境跳过、0 失败，报告未发现不稳定用例。主线 CI 52552208981 首轮 Ubuntu、Windows 均通过。合并树 293 个文件格式通过，凭据检查通过。依赖审计 572 项，无高危或严重项，2 个低危与 2 个中危涉及的包版本与本批改动前相同。正文与原译文选区通过受控模型核对，未使用真实模型。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
普通会话仅携带当前版本、页面和必要结构，可按需读取原文。原译文选区可预览、移除和补充，发送前复核；历史和分支保留当时摘录，用户手写内容原样显示。已合并 #229。
<!-- SECTION:FINAL_SUMMARY:END -->
