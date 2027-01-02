---
id: TASK-58
title: R1a-05 · 验收真实长论文 arXiv 连续阅读体验与性能
status: To Do
assignee: []
created_date: '2027-01-02T05:57:31Z'
updated_date: '2027-01-02T06:46:48Z'
field_updated_at:
  content: '2027-01-02T06:46:48.820Z'
labels: []
milestone: m-7
dependencies:
  - TASK-53
  - TASK-54
  - TASK-55
references:
  - app/src/renderer/reader/FullReader.tsx
  - app/tests/runtime.perf.ts
documentation:
  - doc-15
  - doc-31
  - doc-32
  - doc-33
  - doc-14
decisions:
  - decision-1
  - decision-2
  - decision-5
  - decision-11
  - decision-6
type: task
ordinal: 35000
workflow_history:
  - at: '2027-01-02T05:57:34Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
旧性能样例未覆盖图表密集论文，且把 arXiv 验收绑在双栏 PDF 后会阻塞翻译交付。用真实桌面操作验收 R1a 是否达标，通过后即可展开 R2 翻译，并与 R1b PDF 解析并行或先后推进。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 覆盖 doc-33 两篇指定 arXiv 样本及公式密集、复杂图表样本，按来源列出缺漏、重复、子图、公式组与定位结果。
- [ ] #2 实际完成零阻力导入、常驻大纲、文内查找（Ctrl+F）、图片灯箱、引用浮层预览与跳转返回、复制、连续滚动、同栏切页签恢复、关闭及离线续读；无逐单元状态与多余操作，位置稳定。
- [ ] #3 同机记录首次与重复打开、本地图片缓存与跨进程加载、切页签恢复、滚动卡顿、CPU、内存、磁盘及切窗重读，注明样本、提交、方法和未验证项。
- [ ] #4 给出 R1a 通过或阻塞结论及可复核证据，真实数据不公开；通过后即可细拆 R2（全文翻译）。
<!-- AC:END -->
