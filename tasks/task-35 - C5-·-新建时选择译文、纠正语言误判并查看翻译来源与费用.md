---
id: TASK-35
title: C5 · 新建时选择译文、纠正语言误判并查看翻译来源与费用
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:37:31Z'
updated_date: '2026-12-29T15:40:32Z'
field_updated_at:
  status: '2026-12-29T15:26:51.472Z'
  assignee: '2026-12-27T07:49:48.716Z'
  content: '2026-12-29T15:40:32.542Z'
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
modified_files:
  - app/package-lock.json
  - app/package.json
  - app/src/main/agent-settings.ts
  - app/src/main/core-commands.ts
  - app/src/main/model-config.ts
  - app/src/main/project-service.ts
  - app/src/main/translation/model-request.ts
  - app/src/main/translation/response-cache.ts
  - app/src/main/translation/run.ts
  - app/src/main/translation/store.ts
  - app/src/renderer/AgentPanel.tsx
  - app/src/renderer/App.tsx
  - app/src/renderer/ArxivProjectDialog.tsx
  - app/src/renderer/DocumentTabs.tsx
  - app/src/renderer/TranslationTarget.tsx
  - app/src/renderer/reader/FullReader.tsx
  - app/src/renderer/reader/ReaderSentence.tsx
  - app/src/renderer/reader/TranslationControls.tsx
  - app/src/renderer/reader/translation-session.ts
  - app/src/renderer/useModelCatalog.ts
  - app/src/shared/contracts.ts
  - app/src/shared/reader/position.ts
  - app/src/shared/reader/translation-view.ts
  - app/src/shared/translation/contracts.ts
  - app/tests/arxiv-import-electron.spec.ts
  - app/tests/fixtures/translation-server.ts
  - app/tests/markdown-views-electron.spec.ts
  - app/tests/pdf-import-electron.spec.ts
  - app/tests/translation-boundary.spec.ts
  - app/tests/translation-cache.spec.ts
  - app/tests/translation-electron.spec.ts
  - app/tests/translation-meta.spec.ts
  - app/tests/translation-migrate.spec.ts
  - app/tests/translation-run.spec.ts
  - app/tests/translation-session.spec.ts
  - app/tests/translation-store.spec.ts
  - app/tests/translation-view.spec.ts
  - app/tests/workspace-electron.spec.ts
type: feature
ordinal: 19000
workflow_history:
  - at: '2026-12-27T06:37:32Z'
    status: To Do
  - at: '2026-12-27T07:49:48Z'
    from: To Do
    status: In Progress
  - at: '2026-12-29T15:26:51Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
阅读时切换语言、补缺和重译已经可用。读者还需在新建时决定是否翻译，能纠正检测结果，并核对实际使用的服务和模型。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 PDF 和 arXiv 新建可选只读原文或中英目标语言，等原文可读才启动。支持纠正源语言误判，同语、未知、不支持或缺配置时不误发请求，保留原文和可用提示。
- [x] #2 显示目标语言、模型、服务、进度和潜在费用，能追溯局部重译的生成来源。已有有效译文不因配置变化失效，全文重译单独确认。
- [x] #3 同版本同目标不重复调度，自动补缺遵守配置、提示、停止和次数约束。离线重开和完整缓存回切不新增请求，失败保留旧结果和手动补译路径。
- [x] #4 Windows Electron 受控服务覆盖两种导入、纠错及切换语言与刷新交叠。分别复核 TASK-4 的卡在生成中和缺口未消失，核对请求、落盘与界面终态。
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

d42869d 在新建选择时逐字段合入最新表单。目录延迟返回时旧版把新工程名恢复为原文件名，修后工程名、语言和默认路径选项均保留。正文滚到文末后按实测高度保留反馈空间，离开时释放。实际宽度 610、700、800、900、956、1024、1100、1139、1280、1400 px 逐个运行，锚点偏差均为 0 px 且滚回文首后已释放。原英文新建、目录等待修改和渐进定位 3 轮 9/9；定向 188 非桌面、12 Windows 桌面及静态、架构、凭据与格式通过。

第二轮 PR #234 在 d42869d 中 Ubuntu 和上轮两处 Windows 回归均通过。Windows 52539081779 仅双开正文脚注用例在 Enter 选择新视图后失焦。用 #235 合入后的同一文件树 5892971 做真实键盘循环，默认动画与原始读取在第 37、41 次记录右栏 main 获得焦点、左栏更多操作按钮随后抢回焦点，此时 document.hasFocus() 为真。加速相同正文读取也在第 4、28 次复现。该集成修复沿用原 PR，菜单选中时完成按钮回焦，交给待打开的正文接管。原样保留脚注断言并新增控制读取和菜单结束顺序的回归。

合入 #235 主线后，bd65427 的受控读主动延迟、菜单退场和 Escape 新用例在原版先红，修后通过；改变动画时长并加速同一正文读取的键盘循环 73 次全过。故意令读取失败时按钮保留焦点，提示条挤下文档 47px，正文在窗格内仍为 45px、scrollTop 234，解除提示后绝对位置也恢复，Esc 和鼠标重试后脚注定位通过。原较宽回归 31 非桌面通过，桌面 42/43，失败在放回文件后重试按钮已因在途读取自动恢复消失。受控延迟同一路径旧读取后观察两栏自动恢复并落盘原文xy。0817654 将测试的通知拦截提前到首次移走前，手动刷新两栏后放回并点重试；重启通知后第二次移走，验证两栏实际自动提示。保留所有原有断言，双 worker 与键盘脚注 4 轮 8/8 通过。

上一条中 0817654 为临时本地提交。质量检查要求保留原右栏断言原句，最终 fc3d0e2 逐行检查左右栏，保留所有既有断言。类型、依赖使用、凭据、架构 204 模块、类型感知 lint、293 文件格式均过。独立验证在 bd65427 的真实构建中通过 25 项 Windows 及 48 次默认 100ms 动画压力，键盘打开后等菜单完全离开 DOM，右栏仍聚焦，原栏位置与脚注、副本关闭均符合预期。fc3d0e2 相比此构建只改手动重试测试。

最终头 fc3d0e2 的非桌面复跑 757/757，脚注双开与笔记手动重试在双进程各四轮共 8/8。首次额外非桌面验证时 arxiv-transport 有 0 ms 的 Windows 进程异常退出 0xC0000409，未记录业务断言失败，拆组 20 项复验三轮通过。PR CI 52545321309 首次 Ubuntu 通过，Windows 专项 9 通过，桌面 264 通过、3 真实模型门控跳过、4 失败。三项在约一分钟内集中超时，名称及目录正确、界面处于创建处理中，同期启动和关闭也慢。另一次为 PDF 第 2 页放大至 150% 后页码显示 1。独立树原样串行三轮 12/12，另用真实查看器观测 40 轮缩放，预览页码、工具栏和落盘均为第 2 页。尚未确定初次异常的具体原因，保留原断言与原有时限，正复验并行场景和相同提交的 Windows CI。

PR #234（fc3d0e2）已通过独立验收及增量审查，squash 合入 main 015035c，文件树与验收一致。Electron CI 52545321309 首次 Ubuntu 757 项通过，原提交重跑 Windows 专项 9 项和桌面 268 项通过，仅 W2 登记的 3 项跳过。先前四项失败原断言分单、双进程各三轮共 24/24 通过，另 6 次降低渲染速度的冷启动缩放保持第 2 页，屏幕与磁盘位置差小于 1 px。未修改验收时限或跳过条件，初次异常未能复现。最终头独立 Windows Electron 全量单进程 268 通过、3 项 W2 真实模型门控跳过、0 失败，另验笔记放回与末视图保护和菜单退场焦点 2/2。两栏共用单次任务，仅 2 次正文和 1 次元数据，左右独立滚动位置 314 与 652，切回缓存零新增调用。先前与双栏笔记合流后另验 33 非桌面、45 次桌面及 @good 历史回归 24 非桌面、32 桌面。受控服务下原文入口零翻译请求，arXiv 英译中 19 次正文和 1 次元数据，PDF 中译英 3 次正文。普通、工程刷新、窗口重聚焦各 2 次正文和 1 次元数据，剩余缺口手补共 4 次正文和 1 次元数据，落盘结束、运行停止、已就绪 2 句且缺口清零。原 TASK-4 历史偶发症状未稳定复现，已覆盖可控乱序与限次反例。语言识别不保证所有短句或混合语种，保留人工纠正。未使用付费模型或真实云解析。

最终集成 015035c。隔离工作树全新 npm ci，npm run check:full 通过。非桌面 757/757，Windows Electron 双进程 268 通过、3 项 W2 真实模型环境跳过、0 失败，报告未发现不稳定用例。主线 CI 52552208981 首轮 Ubuntu、Windows 均通过。合并树 293 个文件格式通过，凭据检查通过。依赖审计 572 项，无高危或严重项，2 个低危与 2 个中危涉及的包版本与本批改动前相同。新建翻译、语言切换与刷新交叠通过受控服务验证，未调用真实付费模型。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
新建 PDF 和 arXiv 工程时可只读原文或选择中、英文译文。正文可用后按需启动，原文语言可纠正并保留。阅读时可核对运行模型、费用、进度及每条译文的生成来源，切换配置不会使现有译文失效。请求回执与刷新交叠、重复补译、文末跳动和创建表单覆盖均补了回归。新视图打开时保留对侧焦点，菜单退出不会再抢回焦点。
<!-- SECTION:FINAL_SUMMARY:END -->
