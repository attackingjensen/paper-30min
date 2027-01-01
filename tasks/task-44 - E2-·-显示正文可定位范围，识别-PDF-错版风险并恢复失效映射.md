---
id: TASK-44
title: E2 · 显示正文可定位范围，识别 PDF 错版风险并恢复失效映射
status: Done
assignee:
  - '@steven123397'
created_date: '2027-01-01T13:32:53Z'
updated_date: '2027-01-01T15:05:50Z'
field_updated_at:
  status: '2027-01-01T15:05:50.120Z'
  assignee: '2027-01-01T13:59:26.224Z'
  content: '2027-01-01T15:05:50.120Z'
labels: []
milestone: m-5
dependencies:
  - TASK-43
references:
  - app/src/main/pdf/page-crop.ts
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/PdfReader.tsx
  - app/tests/pdf-page-crop.spec.ts
documentation:
  - doc-3
  - doc-5
  - doc-11
  - doc-16
decisions:
  - decision-10
type: feature
ordinal: 28000
workflow_history:
  - at: '2027-01-01T13:32:59Z'
    status: To Do
  - at: '2027-01-01T13:59:26Z'
    from: To Do
    status: In Progress
  - at: '2027-01-01T14:29:19Z'
    checked: {ac: [1, 2, 3, 4]}
  - at: '2027-01-01T15:05:50Z'
    from: In Progress
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
已有页码不能说明某段话在页内的准确区域。使用 E1 所选 PDF，让读者分辨可靠区域、仅页级、多个候选和无法定位，避免用相似文字猜测位置。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 依次采用校准可靠的原解析区域、唯一且顺序一致的 PDF 文本区域、可证明的页码。图表、重复段落、缺失文本、旋转和无法校准的区域展示可支持的精度和原因。
- [x] #2 自选副本显示可证实文本区域匹配的正文单元比例。低于 30% 提醒可能错版，再次确认才可跟随，零匹配只允许手动浏览。主来源如实显示覆盖情况但不套用阈值，比例不能当作质量结论。
- [x] #3 正文或原件更新后重验，过期坐标不复用。缓存损坏或保存中断可重建，不妨碍手动阅读。每页最多 5 万词项、全篇 500 万，单份映射缓存不超过 256 MiB。
- [x] #4 用固定样本核对零匹配、低于、等于和高于 30% 的可见差异，验证歧义、仅页级、修订、超限及缓存重建后定位等级与实际证据一致。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR https://github.com/attackingjensen/paper-30min/pull/244，20608bbf62。Windows npm run build 通过。test:fast 相关 188 项通过，test:electron 的 pdf-reference、pdf-mapping、workspace、desktop-pdf、reader-source 共 31 项通过。格式、lint、类型感知 lint、knip、架构、凭据及 floor-guard 通过。未跑全量回归、真实云服务或安装包。 自选 0/10 仅手动、2/10 提醒并须确认且重开重置、3/10 和 4/10 不提示，同源 2/10 不设门槛。Windows 可见窗口核对 20% 提醒及配对。已测校准图表、重复/倒序、旋转、不可校准、页级、修订、替换、缓存损坏/中断/超 256 MiB 重建、单页超 5 万词项及全篇 500 万计数边界。跨页断开的文本不推测区域。跟随许可不等于自动滚动，后者属 TASK-46。

词项预算针对 PDFium 实际提取文本。超宽单行样本未触发上限，改用页内 250 行各 201 词项验证超限降级，不保证页面外文字可提取。

PR #244 已以合并提交 f3f8c5f8716a4c655e84180361283eb98256e9d8 进入 main。8babd25 的 CI 10 项通过，Windows 分片 5/8 重跑 43 项通过。隔离复验主干及分支双栏翻页通过，分支 10 项对照和定位场景通过。隔离环境 GPU 子进程启动受限，仅复验进程使用 ELECTRON_DISABLE_SANDBOX=1。
<!-- SECTION:NOTES:END -->
