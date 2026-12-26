---
id: TASK-3
title: 减少翻译提交和文件监听产生的重复通知
status: Done
assignee: []
created_date: '2026-12-26T06:13:29Z'
updated_date: '2026-12-26T13:07:11Z'
field_updated_at:
  status: '2026-12-26T12:30:25.405Z'
  content: '2026-12-26T13:07:11.965Z'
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
  - at: '2026-12-26T12:21:30Z'
    checked: {ac: [2]}
  - at: '2026-12-26T12:24:36Z'
    checked: {ac: [1, 3]}
  - at: '2026-12-26T12:30:25Z'
    from: In Progress
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
原 Beads paper-30min-njx。R8 在 527dc6b 上两批各五轮测得翻译通知 UTF-8 JSON 估算量中位数，普通论文 3060、3910 B，长文 19890、23800 B，原复核线为 1092、7812 B。单条通知从 84 增至 170 B。另测普通论文 14 次直接通知和 13 次监听批次，长文 94 次和 45 次。尚未证实每次监听都是重复，也未观察到模型重复请求。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 同一笔本地提交不引发冗余刷新，交叠的外部写入、其他进程的变更和新版本仍能被识别，漏收或断线后能恢复。
- [x] #2 以同口径对比普通、长文各自的通知次数、估算字节、重读次数和阅读延迟，区分消息变大与重复发送，说明实际收益和剩余差异。
- [x] #3 重放六组运行时场景，缓存回切不增加模型请求，交叠刷新不会覆盖较新的译文。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
在独立工作树复测主干，核对同一提交的来源与实际重读。验证外部交叠、恢复和六组场景，交替对照普通与长文，提 PR 待评审。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基于 origin/main 8da96ba，新分支 perf/task-3-translation-notifications。Windows 生产构建配合本地受控服务试跑，普通、长文单条均 170 B，通知 18/112 次，coreTranslationRead 20/114 次。将按正文版本和语言核对索引内容，保留结束通知。正式采样按两版交替各五轮，启动失败样本不计。

Windows 10.0.26300 / i5-13500H / Node 24.15.0。8da96ba 与候选版均用 npm run build。沿用 doc-17 的受控服务、隐藏窗口和样本，在两版上使用 2b1ea1a 的计数脚本。逐轮交替构建，每版每种论文各 5 轮，共 20 个完整样本。正式采样前有一轮 Playwright worker 启动异常，整轮作废并重跑。复测单个版本用 npm run baseline:runtime。表中为中位数（最小至最大），时间单位 ms。

|样本|指标|主干|候选|
|---|---|---|---|
|普通|翻译通知条数|17（15 至 17）|14（每轮）|
|普通|估算 B|2890（2550 至 2890）|2380（每轮）|
|普通|coreTranslationRead|19（17 至 19）|16（每轮）|
|普通|正文可读|464（338 至 723）|499（359 至 675）|
|普通|首译可读|873（356 至 918）|900（332 至 923）|
|普通|缓存回切|160（146 至 346）|215（172 至 269）|
|长文|翻译通知条数|122（111 至 125）|94（每轮）|
|长文|估算 B|20740（18870 至 21250）|15980（每轮）|
|长文|coreTranslationRead|124（113 至 127）|96（每轮）|
|长文|正文可读|515（350 至 611）|491（355 至 763）|
|长文|首译可读|852（326 至 888）|860（328 至 904）|
|长文|缓存回切|307（242 至 425）|355（246 至 470）|

每轮普通 13、长文 93 次模型请求，译文缺口归零，缓存回切均零新增。每笔索引提交和任务结束各通知一次，另有首次选择和缓存回切两次读取。窗口通知按 [root, change] 的 UTF-8 JSON 估算，单条均 170 B。普通少 510 B（17.6%），长文少 4760 B（23.0%）。相对旧复核线仍多 1288 / 8168 B，来自单条比历史 84 B 多 86 B 以及保留一次终态通知。未计协议、工程进程传给主进程的摘要和监听复核索引的磁盘读取。回切中位数增加 55 / 48 ms，正文、首译和回切差值均小于组内最大极差。共享机器并行开发，不能证明阅读提速或稳定退化。

9835f9e 按订阅、正文版本和语言核对索引字节，异步核对只允许最新结果生效，失联和补查清空历史。保留任务结束通知。npm run audit:runtime -- --repeat-each=2 重放六组核心场景，两轮通过。含对照共 35/36，PDF 重开对照一次 Playwright worker 异常退出（3221226505，0 ms），npm run audit:runtime -- --repeat-each=2 desktop.spec.ts 独立复跑 2/2 通过。按 doc-17 工程通知专项另加焦点刷新共 10/10，通过子进程写入同一路径、删除恢复、两种先后顺序、漏收和重连检查。单段提交实测一条通知、一次 coreTranslationRead，选区与滚动保留。translation-session.spec.ts 覆盖同正文后发读取先返回、旧译文不得覆盖。

生产构建、npm run test:fast（720/720）、check:fast、check:architecture、check:lint:type-aware、check:dependencies 通过。Windows 默认 CRLF 会导致格式检查报差异，取 Git LF 内容后 format:check 259 个文件通过，树与提交一致。初扫仅命中两份验证用构建副本的相同五行，validation finish task3 后 gitleaks --redact 复扫零命中。依赖审计 5 项低或中风险，0 项高或严重，依赖及锁文件未改动。Windows 全量 Electron 回归交由 PR CI，开 PR 时 Ubuntu 与 Windows 均在运行。

PR #215 在 9835f9e 上的 CI 已通过。Ubuntu 首次通过。Windows 首轮 197 通过、3 环境跳过、1 失败，reader-position-electron.spec.ts:285 删除目标单元后回退位置等待 8 秒，scrollTop 为 3168，期望小于 200。该用例未启动翻译。相同构建本机 npx playwright test --config=playwright.electron.config.ts reader-position-electron.spec.ts -g 'revision 删除目标单元' --repeat-each=8 全部通过。仅重跑失败的 Windows 作业后通过，未改代码或断言，首次失败原因未确认。https://github.com/attackingjensen/paper-30min/actions/runs/51947888325/attempts/2 。核对时无评审评论或未解决线程，PR 仍开放，未合并。

合入前独立复验 8da96ba 与 9835f9e，普通论文通知 17 → 14，重读 19 → 16，另复核原 20 份样本。单次耗时受负载影响，不据此判断提速。GitHub 回读 MERGED，83587ad 与 9835f9e 的 Git 树相同。已执行 validation finish task3 与 merged task3 215，保留期内证据移交主工作树；TASK-3 工作树和本地、远端短分支均已移除。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #215 已按授权压缩合入 main，合并提交 83587ad。普通论文与长文的通知及重读中位数分别减少 3 次和 28 次，缓存回切均未新增模型请求。https://github.com/attackingjensen/paper-30min/pull/215
<!-- SECTION:FINAL_SUMMARY:END -->
