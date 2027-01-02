---
id: TASK-59
title: R1a-00 · 对齐重写分支门禁、formatVersion 3 识别与旧工程保护
status: In Progress
assignee: []
created_date: '2027-01-02T06:47:10Z'
updated_date: '2027-01-02T12:24:15Z'
field_updated_at:
  status: '2027-01-02T12:24:15.916Z'
labels: []
milestone: m-7
dependencies: []
references:
  - CONSTRAINTS.md
  - app/src/main/project-core.ts
  - app/src/main/project-service.ts
  - app/src/renderer/App.tsx
documentation:
  - doc-15
  - doc-31
  - doc-32
  - doc-1
decisions:
  - decision-1
  - decision-5
  - decision-11
type: chore
ordinal: 28500
workflow_history:
  - at: '2027-01-02T06:47:11Z'
    status: To Do
  - at: '2027-01-02T12:24:15Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
重写分支若直接沿用旧版本链门禁、114 个既有测试和 formatVersion 2 清单，会在第一个 PR 就与 knip、floor-guard 及旧协议发生死锁。先在 rewrite/reading-core 建立清晰的工程格式边界与门禁基线，为后续单份正文阅读核心扫清障碍。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 在 rewrite/reading-core 分支通过 PR 对齐 CONSTRAINTS.md 与测试退场策略，移除旧版本链、候选发布、核验与逐单元翻译的阻断耦合，npm run check:fast 与架构检查通过。
- [ ] #2 定义新版 paper30min.json 的 formatVersion: 3 清单契约，启动与打开时准确识别历史 formatVersion: 1/2 工程并进入只读保护，禁止就地覆盖或误改用户资料。
- [ ] #3 确立新阅读核心单主线入口策略，不长期并行维护两套阅读器与两套项目核心。
<!-- AC:END -->
