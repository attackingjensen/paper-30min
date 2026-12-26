---
id: TASK-17
title: UI 6 · 完成全量 Tailwind 迁移与跨页面验收
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T09:12:42Z'
updated_date: '2026-12-26T15:17:43Z'
field_updated_at:
  status: '2026-12-26T15:12:37.566Z'
  assignee: '2026-12-26T14:43:27.202Z'
  content: '2026-12-26T15:17:43.629Z'
labels: []
milestone: m-0
dependencies:
  - TASK-2
  - TASK-10
  - TASK-12
  - TASK-13
  - TASK-14
  - TASK-15
  - TASK-16
references:
  - app/src/renderer/main.tsx
  - app/src/renderer/ui/tokens.css
  - app/src/renderer/style.css
documentation:
  - doc-14
  - doc-9
  - doc-13
  - doc-17
priority: high
type: task
ordinal: 17000
workflow_history:
  - at: '2026-12-26T09:12:46Z'
    status: To Do
  - at: '2026-12-26T14:43:27Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T15:02:14Z'
    checked: {ac: [1, 2]}
  - at: '2026-12-26T15:12:37Z'
    from: In Progress
    status: Done
    checked: {ac: [3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
按里程碑完成标准核对整个客户端，发现并清除各页面迁移后遗留的旧规则与交互差异。以 TASK-5 的覆盖清单和 TASK-7 的实测记录为参照。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 逐页核对全部自有界面已采用统一 Tailwind 体系，移除被替代的旧样式和重复组件。逐项说明保留的设计变量、第三方样式与特殊规则的用途和边界。
- [x] #2 在真实 Electron 对照 doc-14 检查主要流程、长文本、禁用与选中态、键盘焦点、弹层、窄窗和减少动效，确认阅读位置、编辑草稿与 Agent 会话不丢失。
- [x] #3 按 doc-17 核对生产构建的普通和长文性能，记录基线、波动和异常复测结论。汇总回归结果、视觉证据与未验范围，列明仍阻碍合入的问题。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 前置核对 TASK-5、7 和现行样式入口，在 f14fa11 生产构建按 doc-17 校准自然波动。2. 隔离工作树并行核查工作台及公共控件、阅读与冲突处理、Agent 与设置，清除旧规则，保留特殊样式边界。3. 共享控件、界面状态与验证输出集中集成，审计与性能采样分开。4. 分区复核改动，再以跨页 Electron 回归、窄窗与键盘实测、生产性能对照和 CI 验收，按项记录证据与限制。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
对照 TASK-5 覆盖表与 TASK-7 校准记录，以 PR #219 合并后的 f14fa11 为改动前样本。当前脚本比 2e94c95 新增翻译通知数和查询数，已在原生产构建固定 1440×960、缩放 1、受控服务下运行 calibrate:runtime，普通与长文各 10 次通过，校准数据存 ui-tailwind-17/evidence/before。390×740、保留左栏的笔记列表实测长文件名引起内容区额外横向滚动 607px，改动后同输入为 0，既有页签条独立滚动。基线与新图见 evidence/old、new 的 notes-mobile.png。

按 TASK-5 和 doc-14 逐区核对。main.tsx 引入 Tailwind v4（tw 前缀，不引入 Preflight），tokens.css 声明 theme、base、utilities 的层序。设计变量映射 4px 间距、13/14px 控件与消息、6/10px 圆角，保留 canvas、surface、text、border、accent、focus 及 danger、warning、success、info 状态色和遮罩、阴影，供 tw、编辑器和 PDF 主题共用。保留本地字体、box-sizing、2px 键盘轮廓和 110/100/350ms 控件、弹层、面板动效，减少动效时关闭。Lucide 尺寸只约束自有图标。移除旧 row、between、pill、tiny、muted、error 等通用类与重叠的手写选中样式。静态核对剩余变量及动态状态类均有使用位置。

页面清单 ① 首页、最近工程、侧栏、页签、面板、普通文件与笔记列表沿用 home.css、style.css 的 tw 规则和 Button。运行时宽度变量、滚动条、容器断点、拖拽即刻响应保留。② 通用弹窗、文件位置、arXiv 与 PDF 确认复用 Field/Dialog/InlineMessage，原生 dialog 遮罩、焦点和 sticky 页脚尺寸保留。③ Agent 会话、附件、模型菜单、设置和解析共享按钮、凭据标题和状态，保留原生 select 的 picker 与对勾、popover 锚点、Base UI 焦点、工具详情和富文本。PDF 恢复条由 PdfTaskStatus 自行引入样式。④ 正文、批注、来源、修正、冲突采用同一控件、数据标记和窄窗容器规则，保留选区定位、浏览器 highlight、宽表与公式局部滚动。⑤ Markdown 外壳和反馈用 tw，CodeMirror 保留编辑器主题、搜索面板和选区规则。KaTeX 样式字体限数学排版。PDF 外壳与窄窗工具用 tw，EmbedPDF 通过主题和 Shadow DOM 适配选区，内部渲染与 PDFium WASM 不改。没有新增依赖、外部资源或 Rare UI 源码。

PR https://github.com/attackingjensen/paper-30min/pull/220 。生产 Electron 运行 40 项跨页专项全部通过，另在 8650724 复验 7 项通过（范围有重叠）。样本涵盖 320px 冲突面板、390×700 左栏打开时长笔记名换行及键盘打开、560px 长文与宽表、普通与大窗口、150 页 PDF。验证禁用与选择、遮罩和键盘焦点、低动效、附件与流式阅读、多份修正草稿、Markdown 冲突及来源重试。复验读者截图时关闭侧栏收起动画，避免截取中间帧。记录在 ui-tailwind-17/evidence/ui.log、verify.log、desktop/、new/。图片包括 reader-conflict-narrow、reader-narrow、markdown-split-narrow、comparison-narrow、ui2-panels-narrow、ou7-unsaved-confirm、agent-conversation。

npm run audit:runtime -- --repeat-each=2 全部 36 项通过，含用户停止、选区跨页、工程写入、修正草稿、PDF 重开和刷新切换，见 evidence/audit.json。verify.log 中编辑笔记、批注、译文的访问分别为 222/823/10042 查询字节，正文节点与选区均保留，外部 current 替换节点。构建、check:fast、架构和类型感知 lint 均通过，LF 隔离检出 264 文件 oxfmt 通过。主树 CRLF 导致本地格式检查误报。临时 Electron profile 的 Local State 曾触发凭据检查，按生命周期清理后复跑零命中。依赖审计 569 包、5 个低中危、0 高危或严重。未使用真实模型、云端解析和安装包。

doc-17 性能复核。Windows 10.0.26300，i5-13500H、Node 24.15.0，隐藏窗口 1440×960、缩放 1，统一 npm run build。先在 f14fa11 校准普通与追加 80 段各 10 次，按奇偶分组。c8a1e6d、最终 8650724 分别 npm run baseline:runtime，各 5 对交替样本，未与审计并跑。两次各 37 个指标的中位数均未超过预先确定的 reviewAbove，TASK-7 原记录共有指标也未超线。长文打开基线两组中位 403/471 ms、波动 135 ms、复核线 606 ms，首次中位 472 ms、终版 396 ms（343–415），普通终版 387 ms（352–466）。普通/长文冷启动 1678/1636 ms，暖启动 1603/1667 ms，放行到首次译文 343/332 ms，缓存 164/277 ms，输入 60/59 ms，长文定位恢复 261 ms，帧间隔均 16.7 ms。含等待绘制和本地读写，未剥离系统调度与帧周期，不判定提速。

普通/长文请求数每轮 13/93，缓存额外请求 0，100 段流式输出完整，Agent 状态均 976973 字节，翻译事件 2380/15980 字节、通知 14/94、译文读取 16/96。空闲 CPU 0.124/0.185%，进程工作集采样峰值中位 941272/960212 KiB，关闭工程后 838224/871252 KiB，共享页可能重复计算。renderer 产物由 9993386 到 9993513 字节，CSS 由 98626 到 98951 字节。各项波动、范围和 p95 见 ui-tailwind-17/summary/final.tsv、after.tsv，原始样本见 evidence/before、after、final。无越线异常待复测，未测安装包和安装占用。

最终提交 8650724。https://github.com/attackingjensen/paper-30min/actions/runs/51964930053 全绿。Ubuntu 非桌面 721 通过，Windows 专项 9 通过，Electron 212 通过、3 个真实模型用例按 W2 跳过（视觉 PDF、记忆卡片、真实 Pi 旧配置重开），零失败。复核无未解决线程，GitHub 报 CLEAN。验收未发现合入阻塞，未合并、未发布。已执行 validation finish，后续合并时运行 npm run validation -- merged ui-tailwind-17 220。

PR #220 已压缩合入 main，合并提交 53a6503，文件树与 8650724 一致。独立 Windows 生产构建对照 f14fa11 和 8650724，均通过面板、解析凭据和冲突处理三项 Electron 验收。已运行 validation merged ui-tailwind-17 220。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
统一 Tailwind 基础样式、选中和错误状态，移除遗留规则，修复长笔记名溢出、窄窗冲突操作和凭据替换反馈。跨页专项、运行时复现及两端 CI 通过，性能未越复核线。PR #220 已合入 main（53a6503）。
<!-- SECTION:FINAL_SUMMARY:END -->
