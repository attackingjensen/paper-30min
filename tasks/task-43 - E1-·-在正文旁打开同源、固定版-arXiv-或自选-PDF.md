---
id: TASK-43
title: E1 · 在正文旁打开同源、固定版 arXiv 或自选 PDF
status: Done
assignee:
  - '@steven123397'
created_date: '2027-01-01T13:32:48Z'
updated_date: '2027-01-01T15:05:46Z'
field_updated_at:
  status: '2027-01-01T15:05:46.351Z'
  assignee: '2027-01-01T13:43:28.428Z'
  content: '2027-01-01T15:05:46.351Z'
labels: []
milestone: m-5
dependencies: []
references:
  - app/src/main/arxiv/transport.ts
  - app/src/main/pdf/snapshot.ts
  - app/src/renderer/PdfReader.tsx
  - app/tests/workspace-electron.spec.ts
documentation:
  - doc-4
  - doc-5
  - doc-6
  - doc-9
  - doc-11
decisions:
  - decision-1
  - decision-6
  - decision-10
type: feature
ordinal: 27000
workflow_history:
  - at: '2027-01-01T13:32:50Z'
    status: To Do
  - at: '2027-01-01T13:43:28Z'
    from: To Do
    status: In Progress
  - at: '2027-01-01T14:29:16Z'
    checked: {ac: [1, 2, 3, 4]}
  - at: '2027-01-01T15:05:46Z'
    from: In Progress
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-16、24、26 已支持同源页级定位、侧开与独立视图。读者还需要为缺少原件的工程选择对照副本，并始终知道正在看哪份 PDF。仅用于对照，沿用现有工作区和原件校验。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 优先复用经校验的来源 PDF。arXiv 正文只在读者主动对照时才获取同一论文的固定版本 PDF，拒绝混版。已保存且验证通过的副本可离线复用。
- [x] #2 可明确指定本地 PDF，持续显示自选身份与当前配对对象。支持选择或复用目标窗格，保留发起视图的语言、选区和阅读位置，不影响其他副本。
- [x] #3 下载取消、原件缺失或被替换、损坏、超过 100 MiB 或 1000 页时明确提示，原正文可读。对照不触发上传、重解析、来源替换或核验，解析上传仍遵守 B7。
- [x] #4 用格式 2 工程核对同源、纯 HTML、自选与离线重开在 Windows Electron 的表现。记录受控下载版本与次数、原件完整性、正文版本和零上传证据。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR https://github.com/attackingjensen/paper-30min/pull/244，20608bbf62。Windows npm run build 通过。test:fast 相关 188 项通过，test:electron 的 pdf-reference、pdf-mapping、workspace、desktop-pdf、reader-source 共 31 项通过。格式、lint、类型感知 lint、knip、架构、凭据及 floor-guard 通过。未跑全量回归、真实云服务或安装包。 格式 2 的五份 pdf-reference.json 已核对，来源逐文件摘要和正文版本均不变，上传、解析任务、核验记录均为零。纯 HTML 版本 6401a9b5-bf24-4c00-ba56-40b8f1747139 仅 GET /pdf/2401.01234v2 一次，离线重开没有新增请求。同源和自选零请求。取消、跨版本重定向、声明超限各一次请求，未访问 v3。覆盖缺失、替换、损坏、100 MiB、1000/1001 页、50 MiB 上传限制、选区锚点与译文副本恢复。

PR #244 已以合并提交 f3f8c5f8716a4c655e84180361283eb98256e9d8 进入 main。8babd25 的 CI 10 项通过，Windows 分片 5/8 重跑 43 项通过。隔离复验主干及分支双栏翻页通过，分支 10 项对照和定位场景通过。隔离环境 GPU 子进程启动受限，仅复验进程使用 ELECTRON_DISABLE_SANDBOX=1。
<!-- SECTION:NOTES:END -->
