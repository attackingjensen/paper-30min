---
id: doc-29
title: Paper30Min v2.0.0 构想与 v1.3.0 提前交付项
created_date: '2026-12-26T04:38:49Z'
updated_date: '2026-12-26T04:42:02Z'
labels:
  - history
  - ideation
---
> 历史资料，仅适用于当时的版本和样本。[原文](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/ideation/2026-09-24-paper30min-v2-revision.md)

本记录承接[初版方向报告](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/ideation/2026-09-24-paper30min-v2-ideation.html)。v2.0.0 的核心构想仍是升级现有阅读链路；其中 PDF 证据阅读和更新停流修复提前到 v1.3.0。下表是方向总览，不表示所有后续项目已经承诺在 v2.0.0 同版交付。具体实施与验收以各自的 Plan 或 Issue 为准。

| 方向                        | 要做的内容与当前基础                                                                                        | 归属 / 状态                                                                                                                                            |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 客户端代码品质              | 已完成 v1.2.0 发布前的审查、问题修复与窗口体验检查；后续改动继续按受影响路径做回归。                        | **v1.2.0 已交付**；旧计划与审查流水见 Git 历史 `be4dedf`，不再作为 v2 开工门槛。                                                                       |
| 应用内更新与组件拆分        | 版本检查、签名清单、主程序更新入口及解析组件按需安装已经实现。                                              | **v1.2.0 已交付**；v1.1.0 用户须手动升级，见[正式版说明](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/releases/v1.2.0.md)。                                                                      |
| PDF 连续阅读                | 连续滚动多页；同一阅读器可在可调宽右侧对照与全页面之间切换，保留页内位置与缩放锚点。                        | **v1.3.0 代码已交付**；见 [发布说明](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/releases/v1.3.0.md)。                                                                                          |
| 产物引用联动                | 正文与 Markdown 表格中的页、块、图、表引用都可进入 PDF；可信区域才高亮，旧数据精度不足时提示“仅页级定位”。  | **v1.3.0 代码已交付**；来源契约见 [长期取舍](https://github.com/attackingjensen/paper-30min/blob/366fb74eac0c2118e06e4990228dcd2a398e93bf/docs/solutions/architecture-patterns/pdf-provenance-and-selection.md)。                                     |
| PDF 选区操作                | 单页或跨页文字、框选区域可翻译和提问，抓手可拖动浏览；选区无需精确映射块，实际文字或截图是问题对象。        | **v1.3.0 代码已交付**；扫描页可框选，截图理解依赖模型能力。                                                                                            |
| 更新停流恢复                | 更新检查设置有界等待，安装包下载按读空闲而非总下载时长判定停流；失败后释放任务与组件准入。                  | **v1.3.0 代码已交付**；见 [#97](https://github.com/attackingjensen/paper-30min/issues/97) 与 [发布说明](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/releases/v1.3.0.md)。                       |
| 统一阅读工作台              | 地图保留全文概览，章节要点、原文、译文、深挖、问答和 PDF 围绕同一阅读位置协作，减少切视图后找回证据的成本。 | **v1.3.0 之后待规划**；先观察 PDF 双模式实际使用，再决定主阅读表面。                                                                                   |
| 块级译文                    | 在现有整节或全文译文之外，探索按文本块并排对照；定义稳定锚点及重解析后的失效、回退。                        | **v1.3.0 之后待验证**；本版选区临时译文不改写已有译文。                                                                                                |
| 论文问答取证                | 基于已有多轮历史和绑定提问，探索当前论文内的只读按需取证、工具轨迹、上下文预算与失败恢复。                  | **v1.3.0 之后待验证**；本版仅接入 PDF 可信块选区提问。                                                                                                 |
| 解析组件进一步瘦身          | 在现有按需安装基础上，试验运行依赖与模型分开交付，核对下载量、首次可用时间、校验、取消和离线行为。          | **后续独立试验**；不把历史安装包测量当成当前收益。                                                                                                     |
| 替代解析后端                | 对专用云端文档 OCR 做同集对照；比较结构、文本、图表、页完整性、PDF 坐标、最终产物与费用。                   | **后续独立试验**；未经质量验证不作为默认块模型来源。                                                                                                   |
| 内容版本与引用契约          | 为重解析、移动阅读副本和未来同步明确内容单位、版本、引用地址及失效规则，兼容旧书库。                        | **v1.3.0 之后待规划**；按实际阅读改造需要推进。                                                                                                        |
| 云端同步与 Android 阅读伴侣 | Windows 本地书库继续作为权威来源；主动选取的论文形成可恢复的移动阅读副本，由移动端离线缓存。                | **独立方向**；分别见[#25](https://github.com/attackingjensen/paper-30min/issues/25)、[#26](https://github.com/attackingjensen/paper-30min/issues/26)。 |
| 安装版验收矩阵              | 补齐默认/自选路径升级、真实签名更新、组件安装/卸载和旧书库一致性副本的完整安装版记录。                      | **已发布版本的验证缺口**；与“窗口审核已做”区分，见[正式版说明](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/releases/v1.2.0.md)。                                                                |

## PDF 证据阅读的约束

来源矩形经身份核验后用于精确高亮，旧数据不足时回退页级定位；不能把页级线索画成精确命中。选区不能可靠对应书库原文块时仍可翻译与提问，实际文字或截图与附近块上下文分开。连续阅读、跨页选区、双栏、扫描页、旧数据以及 WebView2 缩放和模式切换已有本版验收证据，限制见发布说明。v1.3.0 不重排地图、原文、译文、深挖和问答的整体信息架构。

## 后续阅读与问答取舍

统一工作台应让地图作为全文概览，同时保留 PDF 独立阅读与原文阅读，不把节树、原文、译文、PDF 和问答永久挤成多个窄栏。默认以 PDF 还是提取原文为主，需等 v1.3.0 真实论文走查后决定。块级译文若加入，必须处理块地址变化和旧整节译文；问答已支持多轮历史，未来价值在证据准确性和可回看取证过程，而不是重做聊天记录。

## 解析与跨端试验门槛

解析后端统一按同一论文集比较章节与双栏顺序、公式和表格数字、图表归属、页完整性、PDF 坐标叠加、建图和引用跳转。专用云端 OCR 要明示上传、费用和失败回退；通用多模态模型或无模型原生提取尚未证明能稳定生成本项目的块地址。模型单独下载须绑定解析器版本、校验完整性，不能把半套下载标为就绪。历史对照和旧打包测量可在 Git 历史 `35324e7` 的 `docs/background/` 中追溯，试验前需要重新测量现行版本。

Windows 本地书库已采用 SQLite 和版本化 Rust 桥接。未来移动副本应通过版本化内容契约传输，不直接同步 SQLite 文件，也不包含 API Key、本机设置或未选论文。旧书库迁移和备份须使用 SQLite 一致性机制；WAL 模式下仅复制数据库主文件不足以证明可恢复。

## v2.0.0 技术栈边界（2026-10-09 确认）

- 外壳维持 Tauri 2，不迁移 Electron。当前痛点（流式渲染、PDF 阅读、界面美观）均为外壳无关问题；换壳会使 smoke、原生集成、更新器与安装版矩阵的既有验证证据清零。触发再议条件：必须使用的 npm-only 关键库无法经侧车接入；WebView2 在实际环境出现可测量故障且影响面扩大；必需的新 Web 平台能力不能容忍 WebView2 跟进延迟；演变为多用户分发且需要插件体系。
- 前端迁移到 React + TypeScript（构建与样式方案在 v2.0.0 spec 中确定）。驱动因素：阅读工作台同时维护论文位置、PDF 状态、流式回答、阶段产物与布局五类状态，命令式 DOM 维护成本已不可持续（主控单文件超 4500 行且仍在增长）。
- 流式渲染单列重做：首选评估 Streamdown（面向不完整 Markdown 的流式渲染）；引用语法与 Markdown 排版职责分开。
- PDF 不换引擎（保留 PDF.js），分两层重做：阅读工作台交互架构、页面调度（虚拟化、可视区渲染、过期渲染任务取消）。
- 保留：Rust 业务层、SQLite、版本化桥接命令、阅读协议与提示词、解析侧车、应用内更新。
- 云端服务与 Android 伴侣不改变上述边界：服务端独立选型（Node/TS 合理），移动伴侣走版本化内容契约，可复用 React 组件层；Electron 对移动端无贡献。
- v2.0.0 的正式 spec 另行产生，输入包括本文件、全量简洁性审查的保留/重写清单（Linear 项目 P-STE-3）与用户摩擦清单。参考讨论：[ChatGPT 技术栈讨论](https://chatgpt.com/share/6ac8cce2-2e30-83ee-8307-2db14d659c61)（2026-10-09 读取，结论已经本文档过滤，以其原文为准时需重读）。

## 依据入口

- [PDF 阅读器](https://github.com/attackingjensen/paper-30min/blob/5199ba868b480c3db0940059e866874de8644b0f/app/ui/js/main.js)、[引用路由](https://github.com/attackingjensen/paper-30min/blob/5199ba868b480c3db0940059e866874de8644b0f/app/ui/js/view.js)、[引用语法](https://github.com/attackingjensen/paper-30min/blob/5199ba868b480c3db0940059e866874de8644b0f/app/ui/js/protocol.js)和[块模型](https://github.com/attackingjensen/paper-30min/blob/5199ba868b480c3db0940059e866874de8644b0f/app/src-tauri/src/pdfmap.rs)。
- [更新器实现](https://github.com/attackingjensen/paper-30min/blob/5199ba868b480c3db0940059e866874de8644b0f/app/src-tauri/src/updater.rs)、[发布约定](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/release-workflow.md)、[产品边界](https://github.com/attackingjensen/paper-30min/blob/366fb74eac0c2118e06e4990228dcd2a398e93bf/STRATEGY.md)。
- 整理前的完整 v2 推演留在 Git 历史 `be4dedf`；其中的旧版状态、外部接口和体积数据应在再次使用前核实。
