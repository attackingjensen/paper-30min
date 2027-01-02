---
id: TASK-56
title: R1b-01 · 零阻力打开本地 PDF 原件并按需生成结构化全文
status: To Do
assignee: []
created_date: '2027-01-02T05:57:23Z'
updated_date: '2027-01-02T06:46:53Z'
field_updated_at:
  content: '2027-01-02T06:46:53.068Z'
labels: []
milestone: m-12
dependencies:
  - TASK-52
references:
  - app/src/renderer/reader/FullReader.tsx
  - app/src/main/parsing/pdf-import.ts
documentation:
  - doc-15
  - doc-31
  - doc-32
  - doc-33
  - doc-18
decisions:
  - decision-1
  - decision-2
  - decision-5
  - decision-11
  - decision-6
type: feature
ordinal: 33000
workflow_history:
  - at: '2027-01-02T05:57:25Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
只想看原件时无需解析，也不应先被弹窗催促上传。用户选取或拖入 PDF 后立即阅读原件，按需确认云端解析后取得可读正文，失败时仍能看原件并避免重复计费。不阻塞 R2 arXiv 翻译。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 选取或拖入真实 PDF 按文件名自动建目录并立即阅读原件，取消或未授权不上传；明确服务及费用后才解析，成功进入统一阅读器，无逐页审阅。
- [ ] #2 中断后先查已受理的远端任务，可复用已付费结果离线重转，不因重开重复提交。
- [ ] #3 确定性转换失败不会永久停在转换中，允许重试转换或放弃，保留原件、已有结果和用户资料。
- [ ] #4 区分真实服务、受控服务及离线验证，依 doc-18 记录实际覆盖与限制。
<!-- AC:END -->
