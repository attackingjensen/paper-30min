---
id: TASK-23
title: 缩短全量回归与 PR CI，清理低价值测试
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T02:38:39Z'
updated_date: '2026-12-27T05:45:17Z'
field_updated_at:
  content: '2026-12-27T05:45:17.069Z'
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
ordinal: 7000
workflow_history:
  - at: '2026-12-27T02:38:39Z'
    status: In Progress
  - at: '2026-12-27T05:45:17Z'
    checked: {ac: [1, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
后续开发需要可信、快速的反馈，保住已捕获实际错误的场景。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 审计近30天 PR 与本地 Agent 失败，标记优质测试并分类清理
- [ ] #2 PR 给出同口径前后实测、CI 耗时、成本及限制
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
<!-- SECTION:NOTES:END -->
