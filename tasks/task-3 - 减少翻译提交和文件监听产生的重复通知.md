---
id: TASK-3
title: 减少翻译提交和文件监听产生的重复通知
status: In Progress
assignee: []
created_date: '2026-12-26T06:13:29Z'
updated_date: '2026-12-26T12:12:27Z'
field_updated_at:
  status: '2026-12-26T12:05:45.959Z'
  content: '2026-12-26T12:12:27.204Z'
labels: []
dependencies: []
references:
  - app/src/main/project-watcher.ts
documentation:
  - doc-7
  - doc-13
  - doc-17
decisions:
  - decision-10
priority: high
type: enhancement
ordinal: 3000
workflow_history:
  - at: '2026-12-26T06:13:30Z'
    status: To Do
  - at: '2026-12-26T12:05:45Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
原 Beads paper-30min-njx。R8 在 527dc6b 上两批各五轮测得翻译通知 UTF-8 JSON 估算量中位数，普通论文 3060、3910 B，长文 19890、23800 B，原复核线为 1092、7812 B。单条通知从 84 增至 170 B。另测普通论文 14 次直接通知和 13 次监听批次，长文 94 次和 45 次。尚未证实每次监听都是重复，也未观察到模型重复请求。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 同一笔本地提交不引发冗余刷新，交叠的外部写入、其他进程的变更和新版本仍能被识别，漏收或断线后能恢复。
- [ ] #2 以同口径对比普通、长文各自的通知次数、估算字节、重读次数和阅读延迟，区分消息变大与重复发送，说明实际收益和剩余差异。
- [ ] #3 重放六组运行时场景，缓存回切不增加模型请求，交叠刷新不会覆盖较新的译文。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在独立工作树复测主干，核对同一提交的来源与实际重读。验证外部交叠、恢复和六组场景，交替对照普通与长文，提 PR 待评审。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基于 origin/main 8da96ba，新分支 perf/task-3-translation-notifications。Windows 生产构建配合本地受控服务试跑，普通、长文单条均 170 B，通知 18/112 次，coreTranslationRead 20/114 次。将按正文版本和语言核对索引内容，保留结束通知。正式采样按两版交替各五轮，启动失败样本不计。
<!-- SECTION:NOTES:END -->
