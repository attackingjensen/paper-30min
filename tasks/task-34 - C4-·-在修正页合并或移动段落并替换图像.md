---
id: TASK-34
title: C4 · 在修正页合并或移动段落并替换图像
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:28Z'
updated_date: '2026-12-27T09:03:14Z'
field_updated_at:
  status: '2026-12-27T09:03:14.974Z'
  assignee: '2026-12-27T07:20:41.125Z'
  content: '2026-12-27T09:03:14.975Z'
labels: []
milestone: m-3
dependencies: []
references:
  - app/src/shared/document/correction.ts
  - app/src/renderer/reader/CorrectionHost.tsx
  - app/tests/reader-correction-electron.spec.ts
  - app/tests/reader-position-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/230
documentation:
  - doc-3
  - doc-6
  - doc-7
  - doc-8
  - doc-13
decisions:
  - decision-2
  - decision-10
modified_files:
  - app/src/main/core-commands.ts
  - app/src/main/correction-preview.ts
  - app/src/main/document/correction-engine.ts
  - app/src/main/document/correction.ts
  - app/src/main/parsing/parse-snapshot.ts
  - app/src/main/project-core.ts
  - app/src/main/raster-image.ts
  - app/src/renderer/reader/CorrectionHost.tsx
  - app/src/renderer/reader/CorrectionPage.tsx
  - app/src/renderer/reader/CorrectionStructure.tsx
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/reader/correction-draft.ts
  - app/src/renderer/reader/reader.css
  - app/src/shared/annotations/migrate.ts
  - app/src/shared/contracts.ts
  - app/src/shared/document/anchor.ts
  - app/src/shared/document/correction.ts
  - app/src/shared/reader/position.ts
  - app/tests/document-correction.spec.ts
  - app/tests/reader-correction-electron.spec.ts
  - app/tests/reader-position-electron.spec.ts
  - app/tests/reader-results-electron.spec.ts
  - app/tests/result-cards.spec.ts
  - app/tests/translation-electron.spec.ts
  - app/tests/translation-meta.spec.ts
type: feature
ordinal: 18000
workflow_history:
  - at: '2026-12-27T06:37:29Z'
    status: To Do
  - at: '2026-12-27T07:20:41Z'
    from: To Do
    status: In Progress
  - at: '2026-12-27T09:03:14Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
独立修正页已有改字、行内元素、拆分和删除。已有结构修正契约仍缺读者可完成的合并、移动与换图流程。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 读者可明确选择相邻内容合并、移到目标前后或替换图像，预览顺序和新旧资产。拒绝无效目标、危险或超预算资产，原始来源不变。
- [x] #2 预览指出锚点、批注、译文和核验影响。移动保留可证明身份，合并退役旧身份，修改只影响相关范围，不把旧关联套给新节点。
- [x] #3 取消或基线变化时保留草稿与原版本，只有用户确认且重新校验成功才发布。往返恢复语言和位置，失效目标给出原因和合理回退。
- [x] #4 Windows Electron 串联预览、拒绝、并发修订、确认与重开。复核 TASK-3 的删除目标后阅读位置偶发错误，记录恢复时序与限制。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
围绕既有正文修正与影响预览，将合并、移动和安全换图贯通到读者独立修正页。覆盖重查基线、拒绝、草稿保留、发布与重开，追查 TASK-3 删除后的定位时序。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
工程层提交 74b3229。结构修正初轮 71 项契约、5 项 Windows Electron 通过。TASK-3 删除定位在基线完成 7 次，另 1 次 worker 0 ms 退出；处理后单 worker 连续 8/8 通过。位置保存为 2554，提交后仍为 2554，刷新后 167–319 ms 归零，201–409 ms 出现新正文和失效提示，两帧后仍为 0。未复现旧记录 3168 卡住，保留原等待与断言。

10af61b 独立验证 91 契约、10 桌面通过，删除定位又复测 5/5，独立采样从 1682 经 116ms 到 0，154ms 出现修订与提示，182ms 三帧稳定。另构造多句合并发现预览与实际阅读的句间空格不一致，移动小节最后一段也未计退役标题译文。补齐两项、交叉引用处理及必填预览影响复核后再验收。

混排复核发现 Last.中文。改为 Last.B. 后再次编辑会多出空格。原测试明确失败，d3d5ea1 已将句间空白只在合并时写入，修正、显示和预览按保存文字读取。成果回链用例改为先核对第二句再删除，保留全部原断言。171 非桌面、26 Windows Electron 通过，覆盖标题译文、交叉引用和写锁内关联复核。

d3d5ea1 本机静态、构建、171 非桌面和 26 桌面通过，独立复验 54 非桌面、10 Windows Electron 与两组额外探针通过。中英交界合并后再编辑和预览一致，Last.Final. 保留身份。TASK-3 删除定位 8/8 从 2554 在刷新后 167–319ms 归零；独立复验提交时仍为 1682，刷新后 76ms 归零、98ms 更新正文并说明、126ms 连续三帧归零。与 #229 组合静态和构建、53 非桌面、12 桌面通过。CI 52084228092 Ubuntu 730，Windows 9+228 通过，原有 W2 三项环境跳过。验证仅用受控本地文件和模型。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
读者现可预览并确认相邻合并、按目标前后移动和替图。发布时重新校验版本及影响，移动保留身份，合并使旧引用失效。取消或目标消失保留草稿，锚点失效时解释原因并回到文首。PR #230 已合入 ae67ae0。
<!-- SECTION:FINAL_SUMMARY:END -->
