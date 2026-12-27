---
id: TASK-4
title: 核对 v2 已交付能力并重新规划后续主线
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T06:23:28Z'
updated_date: '2026-12-27T02:22:40Z'
field_updated_at:
  status: '2026-12-27T02:22:40.784Z'
  assignee: '2026-12-27T02:14:42.225Z'
  content: '2026-12-27T02:22:40.785Z'
labels: []
dependencies: []
documentation:
  - doc-15
  - doc-12
  - doc-18
  - doc-19
  - doc-17
decisions:
  - decision-10
priority: medium
type: task
ordinal: 4000
workflow_history:
  - at: '2026-12-26T06:23:31Z'
    status: To Do
  - at: '2026-12-27T02:14:42Z'
    from: To Do
    status: In Progress
  - at: '2026-12-27T02:19:25Z'
    checked: {ac: [1]}
  - at: '2026-12-27T02:22:40Z'
    from: In Progress
    status: Done
    checked: {ac: [2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
R0 至 R8 重构已完成，近期还有前端组件选型、独立原文修正页、翻译通知优化和形式化验证评估。待近期工作收尾后，依据届时的应用重新确定 v2.0.0 范围。能力地图包含尚未实现的目标，旧阶段的拆分和依赖不再沿用。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 对照能力地图逐项记录已交付、部分完成、未实现或待核实的行为，附代码、测试或实际操作证据，标明仍需用户决定的问题。
- [x] #2 与用户确认版本范围与暂缓项，覆盖批注和成果回链、工作区、Agent、PDF 对照、旧工程保护及发布准备。核对真实服务测试对旧书库的依赖、引用和视觉验证缺口、安装与性能验收。
- [x] #3 按确认的交付目标建立里程碑并说明真实依赖，仅细拆首个阶段。批量建票前由用户核对目标和顺序，避免重复已完成的工作。
- [x] #4 主线重新规划完成后，在交付时提醒用户删除本机的 Beads 退役备份（~/.local/share/paper-30min/archives/beads-20261226/）。提醒时说明远端已无完整备份，不自动删除。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以 main 53a6503 为核对基线，追溯 Phase 6–8 的原目标，对照 doc-15 和现行规格逐项查实现与测试。先提交范围、顺序和首阶段交付目标供用户审核，确认后按里程碑建档，仅拆首阶段。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## v2.0.0 交付盘点 · main 53a6503（#220）

按 doc-15 的 13 项能力核对 doc-2 至 doc-14，并参考 doc-16、17、18、19 和有效决策 1、2、5、6、10。单篇精读、本地优先、按论文原结构阅读、显式选择云解析、按工程协调写入与任务继续适用。旧 Beads 仅追溯目标，不沿用旧任务状态和票间依赖。

[主干 Electron CI 51966895163](https://github.com/attackingjensen/paper-30min/actions/runs/51966895163) 两平台成功，Windows 桌面 212 通过、3 项 W2 跳过。下文源码路径相对 app/src，测试名指 app/tests 下的 .spec.ts。已交付指列明的行为有实现与测试依据，不代表规格所有边界已实测。仅有命令或直接调用命令的 Electron 测试，不能当作读者能在界面完成。本次核对源码、测试、已有任务和 CI，未重跑应用、付费服务或安装包。

### 当前可用与缺口

| 能力 | 已有行为与依据 | 未交付或待核实 |
| --- | --- | --- |
| project-core · doc-2 | 已交付格式 2 工程创建、导入恢复、搬迁、单写入者、普通文件监听与笔记冲突保稿。project-core-writer、project-core-recovery、project-changes-electron、desktop、TASK-15/16 | 旧格式分流见 doc-12。多视图改名和恢复另见 doc-9。 |
| document-core · doc-3 | 已交付结构树、稳定锚点、版本差异、修正候选、来源三方合并和关联迁移。document-anchor、document-correction、document-merge-publish、revision-publication、annotation-migrate | 结构命令已存在，读者入口见 doc-6。增加 Agent 写入时复用现有发布校验。 |
| arxiv-import · doc-4 | 部分完成。锁版、HTML 离线阅读、失败恢复、同版 PDF 回退、新版候选已接入。arxiv-import-electron、arxiv-pdf-fallback-electron、renderer/reader/FullReader.tsx | 同版重取和离线重转有命令及测试，未见在已发布正文中的独立入口。检查出新版即取候选，需分开检查和获取。 |
| pdf-import · doc-5 | 部分完成。原件快照、上传确认、回执不明不重传、补号恢复、发布和核验记录展示已具备。pdf-import-electron、pdf-verification、renderer/PdfTaskStatus.tsx | 重解析及续查、离线重转、PDF 候选确认发布、读者按实际范围登记核验有底层命令，未见完整界面流程。真实百度另验。 |
| reader · doc-6 | 部分完成。全文、位置与语言恢复、选区、批注、独立修正页、改字与行内元素、拆分删除、影响预览和冲突处理已具备。reader-position/selection/correction/conflict-electron、#216 | renderer/reader/CorrectionHost.tsx 未见合并、移动、替换图像入口，shared/document/correction.ts 已有契约。精确成果定位见 doc-8。 |
| translation · doc-7 | 部分完成。切语言触发、渐进阅读、补缺、局部过期、重译确认、停止与缓存复用。translation-electron、translation-session、#215 | 新建时选目标语言、纠正源语言误判未见入口。main/translation/run.ts 已限制自动补缺。补齐模型、服务和生成来源展示，复核费用提示。焦点交叠下的历史间歇失败见下。 |
| annotations-results · doc-8 | 部分完成。高亮和批注增删改、迁移、链接编解码、Markdown 扫描、重复合卡、草稿传入、原文跨段往返、宽窄布局和无效项已接入。annotation-commands、annotation-migrate、result-cards、reader-electron:559（CI #162） | 覆盖未保存、冲突、丢弃、移动、复制和迟到结果。renderer/reader/ReaderResults.tsx 的 resultAnchor 将范围降为首句，未见相交成果全量标记。main/results/queries.ts 未给 cards.ts 传 tombstonesByRevision，删除可能显示为修改。需核对精确范围、译文、退役原因与摘录。 |
| workspace · doc-9 | 部分完成。单栏页签、阅读位置、草稿和编辑视图分离、笔记编辑与预览分屏、Agent 独立。renderer/App.tsx、useMarkdownDocuments.ts、main/project-service.ts 的 saveWorkspace、TASK-12/16 | 双正文窗格、侧开与副本、跨栏移动和键盘等价操作、独立语言与位置、共享编辑与输入法、成果打开偏好、缺失文件和冲突草稿恢复未齐。当前保存 tabs/active，修正页关闭可丢弃，缺 doc-16 的完整恢复会话、搬迁与竞争处理。 |
| agent-integration · doc-10 | 部分完成。Pi 持续会话、分支、选区追加、附件、流式与停止、跨模型历史、普通文件工具和读 PDF 已有。desktop-agent-model/runtime-electron、agent-files、pdf-tools、#214/218 | renderer/session-drafts.ts 追加文本，main/chat-materials.ts 校验文档和 Skill，发送前缺正文选区版本复核。main/agent-service.ts 仍提示 text/paper.pdf 与转录稿。缺按需读当前正文和固定来源、按任务授权、限定范围查证、受控修正候选与批注、带真实锚点的成果保存。main/pdf/verification.ts 已有一次性 PDF 证据校验，尚需贯通工具、界面与实际记录。 |
| pdf-comparison · doc-11 | 部分完成。#219 已从正文和选区按同源页码打开原页、手动翻页缩放旋转并返回，原件被替换时可拒绝。pdf-import-electron:458/507、desktop-pdf-electron、TASK-16 | 未实现固定版 arXiv 对照下载、自选副本与低匹配警告、可靠区域和候选映射、缓存重建、PDF 反查、并排配对和单向自动跟随暂停。对照不上传，不把定位当核验。 |
| legacy-projects · doc-12 | 部分完成。main/project-service.ts 能拒绝完整 v1 书库，不误认残缺目录。desktop:2249 通过。main/project-core.ts 单独拒绝旧开发格式 | 工作台的 parseManifest 仍接受数值格式 1，desktop:2267 实际要求可改名写入。需先迁移依赖旧工程的正向用例，覆盖首页和最近入口拒绝、未知或损坏格式及路径风险，目录不变、无登记、无写锁、无会话、无请求，保留手动复用说明。旧客户端源码已退役，不再做批量迁移。 |
| application-runtime · doc-13 | 已交付工程会话、单写、任务退出、按对象刷新、丢失补查、Pi 与翻译隔离。project-session、task-registry、project-changes-electron、TASK-17 运行审计 36/36 | TASK-1 的同工程两会话与翻译分别停止、两会话同在准备期定向停止仅临时验证，补常规回归。沿用已确认暂缓形式化验证的决定。 |
| ui-foundation · doc-14 | 已交付公共控件、焦点、键盘、窄窗、减少动效及跨页统一。TASK-7、12、13、17，#220 | 新增双栏、修正和查证流程沿用这些规则，实测键盘、窄窗、拖动与输入法，不重复改造组件体系。 |

### 旧阶段与发布证据

- Phase 6 bft.1–3 已有。bft.4 的主要路径由 #216 接入，bft.5 的综合验收放回剩余用户场景。Phase 7 复用 R5 与 #212/219。Phase 8 复用 R7、#214/217/218 及 PDF 证据校验。Phase 9 复用 #219 页级对照。Phase 10 的旧源码删除不重开，格式保护和发布继续。
- 旧 8ou（PDF 切页后页码）、0vt（诊断定位后选区工具条）、ze8（翻译停在生成中或缺口）和 TASK-3 记录的删除锚点回退均列待核实。已有通过记录不足以证明根因消失。按 doc-17 随对应工作复放 Windows 用例，记录页码写入、焦点和选区、请求与落盘、恢复时序。分开判断，不因单次重跑通过关项。
- W2 三项在该次 CI 均跳过。desktop:1829 的 Pi 仍读取旧客户端 library.sqlite。:911 视觉和 :1358 记忆卡片均打开格式 1 工程。视觉用例扫描件可缺省，回复仅检查 28.4，不能证明公式与扫描内容。:1409 路径或页码任一通过，须同时核实正确文件、页码与实际内容。TASK-8 的单次记忆卡片实跑不代表新版已验。按 doc-18 改用隔离格式 2 样本和授权配置，分列自动断言和人工原页复核，不扩展跳过。真实 arXiv、百度及模型分开记录，未授权不付费。
- app/package.json 已写 2.0.0，build 为生产运行目录，当前仓库未见 Windows 签名安装包构建链。TASK-17 有普通和长文 37 项性能对照，不能代替安装版或持续负载验收。按 doc-17/19 补构建、签名、全新安装 与升级保留旧数据、安装与磁盘占用、冷暖启动、长文并发输入、内存趋势与退出释放。复核 C1–C9、M1/M4 和例外到期，固定提交并列明限制。需试用时另行安排 Beta。合并、签名和发布均未授权。

### 已确认的 v2.0.0 主线 · 2026-12-27

目标是读者导入单篇论文后，能边读边核对来源，带着准确引用提问、修正和保存成果，重开或搬迁后继续。已有 R0–R8 与 UI 改造作为起点。以下按优先级排列，序号不产生整阶段依赖。

| 阶段 | 读者可验收的结果 | 依赖与边界 |
| --- | --- | --- |
| A 批注与成果回链 | 读者从笔记的任一次引用往返确切原文或译文。草稿冲突、文件变动和正文修订不会造成重复、错跳或静默失效。 | 复用当前单栏，先独立验证，不等双窗格。 |
| B 双窗格与恢复 | 正文、PDF、笔记可侧开或新建独立视图。支持拖放和键盘，编辑共享、位置独立，缺失文件、崩溃、冲突和搬迁可恢复。 | 窗格本身可先做。成果侧开复用 A，双开同文需验证一个视图的扫描不会取消另一侧查询。当前 main/results/queries.ts 按工程取消扫描。 |
| C 读者控制来源、修正与翻译 | 可分步查新和获取、同版重取或离线重转、确认重解析、登记所查范围、合并移动和替换图像。可指定初始语言、纠正误判并了解模型和费用。 | 在已有命令上补交互，独立于 A/B。来源更新不覆盖手工修正，付费操作仅由专门入口确认。 |
| D Agent 查证与授权写入 | 同一会话能解释正文、按需查原件、说明证据范围。读者明确授权后保存带锚点成果、批注或核验，修正只产候选，用户确认后发布。 | 读取与讨论可先做。成果验收复用 A，核验与修正复用 C 的确认流程和底层版本检查。无需等待 PDF 自动跟随。 |
| E PDF 双向对照 | 同源原件、指定 arXiv 版本或自选副本明确可辨。可靠时往返定位、暂停和恢复跟随，不可靠时只指明页面、候选或保留手动浏览。 | 配对和跟随依赖 B，取件和映射可先做。用户确认 2.0.0 按 doc-11 全量交付。 |
| F 旧数据保护与 Windows 发布验收 | 格式 1 和 v1 书库拒绝且不改写，格式 2 正常。具备独立安装、升级、签名、性能、真实服务和回归证据，列明限制。 | 格式 2 样本替换与打包可提前，停用旧工程须保住原有回归覆盖。最终验收依赖纳入范围的能力齐备，实际发布另行授权。 |

已创建 m-1 至 m-6。首阶段 m-1 只建两项，各自可独立交付，无相互阻塞。验证随交付完成，不另设检查点票。

1. TASK-21 笔记变动后成果卡仍与读者所见一致。覆盖普通路径的未保存草稿、外改冲突、保存与丢弃、改名移动与复制、同锚点重复引用、移除最后一处和旧扫描迟到。先补行为验证，已有行为不重复实现。
2. TASK-22 从任一引用准确往返原文或译文并解释失效。覆盖跨句和跨段范围、相交成果、重复引用指定位置、错误论文、移动、修改、删除和重译。保留摘录，不猜测邻近位置。与原生批注独立，使用真实 Electron 串联创建、编辑和往返。

延续单篇、本地优先和受控写入。暂缓云同步、移动端、ACP、形式化验证工具、旧书库批量迁移与阅读地图。后续阶段进入实施前再按最新主干核对和拆分。已提醒用户自行决定何时删除本机 Beads 退役备份，远端无完整备份，未操作本机副本。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
核对 main 53a6503 的 13 项能力与旧 Phase 6–10 后，用户确认按 A–F 推进，PDF 对照按 doc-11 完整交付。已登记 m-1 至 m-6，只为首阶段创建 TASK-21、TASK-22。真实服务、安装包与持续负载仍需专项验收。本次未改业务代码。
<!-- SECTION:FINAL_SUMMARY:END -->
