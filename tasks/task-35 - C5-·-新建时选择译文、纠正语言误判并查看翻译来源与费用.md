---
id: TASK-35
title: C5 · 新建时选择译文、纠正语言误判并查看翻译来源与费用
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:31Z'
updated_date: '2026-12-29T14:09:02Z'
field_updated_at:
  status: '2026-12-27T07:49:48.716Z'
  assignee: '2026-12-27T07:49:48.716Z'
  content: '2026-12-29T14:09:02.724Z'
labels: []
milestone: m-3
dependencies: []
references:
  - app/src/renderer/reader/TranslationControls.tsx
  - app/src/renderer/reader/translation-session.ts
  - app/src/main/translation/run.ts
  - app/tests/translation-electron.spec.ts
  - https://github.com/attackingjensen/paper-30min/pull/234
documentation:
  - doc-4
  - doc-5
  - doc-7
  - doc-13
decisions:
  - decision-10
type: feature
ordinal: 19000
workflow_history:
  - at: '2026-12-27T06:37:32Z'
    status: To Do
  - at: '2026-12-27T07:49:48Z'
    from: To Do
    status: In Progress
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
阅读时切换语言、补缺和重译已经可用。读者还需在新建时决定是否翻译，能纠正检测结果，并核对实际使用的服务和模型。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 PDF 和 arXiv 新建可选只读原文或中英目标语言，等原文可读才启动。支持纠正源语言误判，同语、未知、不支持或缺配置时不误发请求，保留原文和可用提示。
- [ ] #2 显示目标语言、模型、服务、进度和潜在费用，能追溯局部重译的生成来源。已有有效译文不因配置变化失效，全文重译单独确认。
- [ ] #3 同版本同目标不重复调度，自动补缺遵守配置、提示、停止和次数约束。离线重开和完整缓存回切不新增请求，失败保留旧结果和手动补译路径。
- [ ] #4 Windows Electron 受控服务覆盖两种导入、纠错及切换语言与刷新交叠。分别复核 TASK-4 的卡在生成中和缺口未消失，核对请求、落盘与界面终态。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
新建 PDF 与 arXiv 统一显式翻译选择，原文可读后才启动，语言纠错与翻译来源保留到单元。通过受控 Windows 桌面核对实际请求与缓存、费用提示，并分别重放 TASK-4 生成中和缺口残留。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
受控定向用例在原版复现标题缺口三次切回触发三次请求（应为两次），且完成回执与初始快照乱序可令界面误保留生成中与缺口。首批修复定向 10/10。原版正常、刷新、重聚焦和补译流程两轮共 8/8 未复现历史间歇状态，记录落盘 finished 且缺口为零，不能将历史症状直接归因为本次两个缺陷。

审查发现同名服务同协议模型可能共用翻译缓存；一条德语句子也会因单个 was 被当作英语。双栏整合与实际请求隔离验证进行中，保留规格中同输入同服务的缓存复用。

4d466d0 对服务端点、模型和缓存来源做隔离，受控 156 非桌面和 27 Windows 桌面通过。新增德语中 was 加 Paper、法语引用 The Study 的反例，原识别各误发 1 次标题和 1 次正文。引入本机语言检测后 27 翻译编排通过，npm audit 572 包、4 低中危、0 高危严重。

2e80bee 本机语言判断分段采样，长英文摘要加德语主体反例先红后绿，近似英语只在短文本结合不同英文特征词接受。#230 合流时旧断言缺生成来源（738/739），补强后 739/739，npm ci、静态、构建、依赖门禁均过，正在独立验证 Windows 受控服务。

法语中含英文论文题名的三个误发反例已在 98ea35d 复验零请求，英文方法名正例正常翻译。独立复核又发现单引号引用、法语与西语短句中小写英文术语仍可能误触发，将补反例并复核语言判定。

独立复核 98ea35d 静态构建、90 非桌面、33 受控 Windows 通过，真实模型未启用。TASK-4 普通、工程刷新和焦点刷新交叠均只有 2 正文加 1 元数据请求，finished、gaps=[]、running=false、ready=2，最后缺口补译为 4 正文加 1 元数据，相同终态。新单引号引文和短混合术语确实误发，另发现同名模型跨服务沿用限次。先红 5/14，修复后短文看引文和题名之外的英文行文证据，法、西、德反例零调用，英文方法名正例保留。自动限次区分 serviceId 和模型，同服务端点变更仍保留停止，缓存另外按端点与服务区分，旧记录不补造服务身份且保留停止。旧凭据边界测试 4 项曾因极短正文被判未知失败，保留全部断言后全套翻译非桌面 168/168。审计 572 包，低中 4、高危严重 0。临时受控工程翻译缓存 38 处 key 均为与文件名相同的摘要，结束该组验证后使用项目生命周期清理再复扫。不以启发式保证所有短句或混合语种识别正确，保留手工纠正。

Ready PR #234，1a13ee6 与 #229/#232/#233 合流。全 757 非桌面、架构、静态、生产构建和 Git LF 格式通过，独立树全新安装并复验 74 非桌面通过，Windows 受控实测和最新 CI 进行中。首组语言探针按生命周期 finish 后重新运行 gitleaks --redact 为 0 命中，未改规则。

1a13ee6 经独立新安装重跑翻译非桌面 168/168、受控 Windows Electron 36/36 全部通过。TASK-4 普通与交叠刷新三组、手补终态和版本切换核验均复现正确结果。两栏同时切译文只启动一次，实际 2 正文和 1 元数据请求，两侧视口独立（314/652）。另对完整 Git 源树 LF 镜像做 oxfmt，292 个有效文件全部通过。

PR #234 在 1a13ee6 的 Windows CI 52433286154 遇到保存位置未写入和渐进翻译锚点偏移，Ubuntu 通过。独立合流树 4b490d9 在本机 52 非桌面、25 Electron 通过。追加受控验证发现异步返回目录覆盖同轮表单修改。1024×768 下整篇文章中心超出滚动区域，滚轮未进入正文，操作栏换行改变 40 px；实滚至文末另复现反馈栏收缩导致锚点偏移 26 px，将分别修复并保持 4 px 原断言。
<!-- SECTION:NOTES:END -->
