---
id: TASK-44
title: E2 · 显示正文可定位范围，识别 PDF 错版风险并恢复失效映射
status: In Progress
assignee:
  - '@steven123397'
created_date: '2027-01-01T13:32:53Z'
updated_date: '2027-01-01T13:59:26Z'
field_updated_at:
  status: '2027-01-01T13:59:26.224Z'
  assignee: '2027-01-01T13:59:26.224Z'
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
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
已有页码不能说明某段话在页内的准确区域。使用 E1 所选 PDF，让读者分辨可靠区域、仅页级、多个候选和无法定位，避免用相似文字猜测位置。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 依次采用校准可靠的原解析区域、唯一且顺序一致的 PDF 文本区域、可证明的页码。图表、重复段落、缺失文本、旋转和无法校准的区域展示可支持的精度和原因。
- [ ] #2 自选副本显示可证实文本区域匹配的正文单元比例。低于 30% 提醒可能错版，再次确认才可跟随，零匹配只允许手动浏览。主来源如实显示覆盖情况但不套用阈值，比例不能当作质量结论。
- [ ] #3 正文或原件更新后重验，过期坐标不复用。缓存损坏或保存中断可重建，不妨碍手动阅读。每页最多 5 万词项、全篇 500 万，单份映射缓存不超过 256 MiB。
- [ ] #4 用固定样本核对零匹配、低于、等于和高于 30% 的可见差异，验证歧义、仅页级、修订、超限及缓存重建后定位等级与实际证据一致。
<!-- AC:END -->
