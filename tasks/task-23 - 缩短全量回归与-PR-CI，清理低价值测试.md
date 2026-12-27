---
id: TASK-23
title: 缩短全量回归与 PR CI，清理低价值测试
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T02:38:39Z'
updated_date: '2026-12-27T06:27:40Z'
field_updated_at:
  status: '2026-12-27T06:22:26.895Z'
  content: '2026-12-27T06:27:40.775Z'
labels: []
dependencies: []
references:
  - app/tests
  - .github/workflows/ci.yml
  - https://github.com/attackingjensen/paper-30min/pull/223
documentation:
  - doc-17
modified_files:
  - CONSTRAINTS.md
  - app/README.md
  - app/playwright.electron.config.ts
  - app/src/main/pdf/verification.ts
  - app/tests/agent-files.spec.ts
  - app/tests/arxiv-convert.spec.ts
  - app/tests/arxiv-import-electron.spec.ts
  - app/tests/arxiv-pdf-fallback-electron.spec.ts
  - app/tests/arxiv-transport.spec.ts
  - app/tests/desktop-agent-model-electron.spec.ts
  - app/tests/desktop-agent-runtime-electron.spec.ts
  - app/tests/desktop-pdf-electron.spec.ts
  - app/tests/desktop.spec.ts
  - app/tests/document-core.spec.ts
  - app/tests/document-correction.spec.ts
  - app/tests/document-merge-edge.spec.ts
  - app/tests/document-merge-publish.spec.ts
  - app/tests/document-merge-structure.spec.ts
  - app/tests/document-merge.spec.ts
  - app/tests/floor-guard.spec.ts
  - app/tests/managed-rename.spec.ts
  - app/tests/pdf-import-electron.spec.ts
  - app/tests/pdf-page-crop.spec.ts
  - app/tests/pdf-reparse.spec.ts
  - app/tests/pdf-snapshot-convert.spec.ts
  - app/tests/pdf-snapshot-parse.spec.ts
  - app/tests/pdf-snapshot.spec.ts
  - app/tests/pdf-tools.spec.ts
  - app/tests/pdf-verification.spec.ts
  - app/tests/project-changes.spec.ts
  - app/tests/project-core-electron.spec.ts
  - app/tests/project-core.spec.ts
  - app/tests/project-session.spec.ts
  - app/tests/reader-conflict-electron.spec.ts
  - app/tests/reader-correction-electron.spec.ts
  - app/tests/reader-electron.spec.ts
  - app/tests/reader-position-electron.spec.ts
  - app/tests/reader-position.spec.ts
  - app/tests/reader-selection-electron.spec.ts
  - app/tests/revision-publication.spec.ts
  - app/tests/translation-boundary.spec.ts
  - app/tests/translation-electron.spec.ts
  - app/tests/translation-meta.spec.ts
  - app/tests/translation-run.spec.ts
  - app/tests/translation-store.spec.ts
  - app/tests/translation-view.spec.ts
  - app/tests/web-tools.spec.ts
  - app/scripts/prepare-electron.mjs
ordinal: 7000
workflow_history:
  - at: '2026-12-27T02:38:39Z'
    status: In Progress
  - at: '2026-12-27T05:45:17Z'
    checked: {ac: [1, 3]}
  - at: '2026-12-27T06:22:26Z'
    from: In Progress
    status: Done
    checked: {ac: [2]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
后续开发需要可信、快速的反馈，保住已捕获实际错误的场景。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 审计近30天 PR 与本地 Agent 失败，标记优质测试并分类清理
- [x] #2 PR 给出同口径前后实测、CI 耗时、成本及限制
- [x] #3 按用户最新要求用九轮完整回归建立基线，识别偶发失败
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
按最终约定在同一基准运行九轮 npm test。核对历史失败后分片审查、登记退役范围并验证。PR 列出同机对比和实际 CI，用例或进程失败单列。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-27 02:38 至 12-27 02:38 UTC，47 个真实 PR 共 79 次运行、89 次尝试、178 个任务。52 次首轮通过中位 651 秒，最慢任务均为 Windows，Electron 步骤中位 576 秒。9 个提交同 SHA 重跑恢复（10 次失败），另有 4 次取消前已有失败门禁。已逐条核对 22 个失败任务。omp 5 个主会话及 16 个相关记录有窗内事件，配合 22 个验证目录及 Codex 补证。12 个分片完成 936 个 Playwright 和 4 个 Node 用例初审，逐条复核中。

用户确认第九轮结束即收口；CI 如未下降仅报告，另案处理。保留 53a6503 原始工作树完成全套，#221/#222 在采样期间进入主干。

53a6503 同机 npm test 九轮秒数为 1179.0、1089.3、1504.4、约 1120.7、1220.8、1058.8、1062.2、1014.4、1013.9。成功 7/9，中位 1062.2 秒。第 3 轮 PDF 导入等待确认时关闭工程及阅读核验损坏两例首窗关闭。第 4 轮译文缓存损坏重建、arXiv 最近工程登记失败两例工作进程退出 3221226505，非桌面失败后另跑全桌面，该轮墙钟合计含补跑。各例其余 8 轮通过，进程故障未证实为断言问题。默认每轮 936 项，3 项 W2 跳过。

审计按 2026-12-27 02:38 UTC 冻结。79 次 PR 运行中 10 取消。22 个失败 job 含 10 次同 SHA 失败后通过、4 次安全门禁、2 次格式、1 次约束登记、3 次测试预期或同步修正、1 次 PDF 时序疑似、1 次混合失败。51209104675 的 arXiv PDF 回退在最近工程偏好异常时无法进入工作台，85603dc 修复。omp 记录结合 R6 证明同尺寸原页替换漏报和锚点偏移 66px，ba37de2 修复。在途切换首次红灯由夹具误挡元数据造成，排除。仅检查留存资料，未将无日志视作通过。

回归保护以 @good 标记 25 项，包含 3 项意外回归与 22 项明确缺陷复现及既有审计。12 个分片覆盖 936 项及 4 个 Node 自测。默认套件 833 Keep、72 Trim、6 Delete，合并减少 10 项，R0 对照保留。逐例判定见本机 lean-regression/summary/disposition.tsv，证据见 good.tsv、ci-failures.tsv、before.tsv。提交 8142bf8，PR #223。

清理后 5 轮含构建秒数 523.38、518.92、513.54、约 587.96、549.83。成功轮 3/5，中位 518.92 秒；全样本中位 523.38 秒。前三轮热安装，第四轮提前导入，第五轮 95e0a9c 改为仅桌面 globalSetup。非交替样本。每轮 920 项、3 个 W2 跳过。第 4 轮翻译停止测试和第 5 轮 Responses/Anthropic、工程接管两例均报工作进程退出 3221226505。根因未明，未加重试。前后 7 个故障用例与 25 项 @good 在最终版另行实跑 32/32 通过，不能据此认定稳定性提升。

PR #223 运行 52064428647 因两个 worker 同时下载 Electron 后启动失败。f309973 先行加载后 52065514766 成功 491 秒，但 Linux 静态检查也下载；95e0a9c 改为仅桌面准备。最终 52066626990 通过，2026-12-27 06:05:58 至 06:12:41 UTC 用时 403 秒。窗口内首次成功 PR 52 次中位 651 秒（442–840 秒），Windows Electron 步骤 576→337 秒，两个任务合计 835.5→480 秒。CI 是不同主机的观测，不能外推稳定提速。Linux 716 通过，Windows 专项 9 通过、桌面 210 通过 3 跳过，含 #221/#222。类型、架构、lint、knip、依赖、凭据、floor-guard 和格式通过。本地 CRLF 检出需对 LF 暂存内容复核，CI 全仓格式通过。

2026-12-27 06:27:05 UTC 经用户授权 squash 合入 main，PR #223，6609e99。独立复核 ship223 为 PASS+NOTES，原版和 95e0a9c 的 web-tools 各 3/3 通过，25 项 @good 清单正确。超时通过受控信号触发，未等待实际 25 秒。已核对 GitHub MERGED、主干提交和 validation merged 登记。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #223 已合入 main（6609e99）。默认套件按基准由 936 项精简为 920 项，25 项 @good，合并前最新 CI 403 秒通过。部分本机进程异常未定位。验证产物已登记合并，尚未发布。
<!-- SECTION:FINAL_SUMMARY:END -->
