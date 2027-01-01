---
id: TASK-43
title: E1 · 在正文旁打开同源、固定版 arXiv 或自选 PDF
status: In Progress
assignee:
  - '@steven123397'
created_date: '2027-01-01T13:32:48Z'
updated_date: '2027-01-01T13:43:28Z'
field_updated_at:
  status: '2027-01-01T13:43:28.428Z'
  assignee: '2027-01-01T13:43:28.428Z'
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
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-16、24、26 已支持同源页级定位、侧开与独立视图。读者还需要为缺少原件的工程选择对照副本，并始终知道正在看哪份 PDF。仅用于对照，沿用现有工作区和原件校验。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 优先复用经校验的来源 PDF。arXiv 正文只在读者主动对照时才获取同一论文的固定版本 PDF，拒绝混版。已保存且验证通过的副本可离线复用。
- [ ] #2 可明确指定本地 PDF，持续显示自选身份与当前配对对象。支持选择或复用目标窗格，保留发起视图的语言、选区和阅读位置，不影响其他副本。
- [ ] #3 下载取消、原件缺失或被替换、损坏、超过 100 MiB 或 1000 页时明确提示，原正文可读。对照不触发上传、重解析、来源替换或核验，解析上传仍遵守 B7。
- [ ] #4 用格式 2 工程核对同源、纯 HTML、自选与离线重开在 Windows Electron 的表现。记录受控下载版本与次数、原件完整性、正文版本和零上传证据。
<!-- AC:END -->
