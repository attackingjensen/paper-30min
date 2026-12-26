---
id: doc-1
title: Paper30Min V3 功能全图（Capability Map）
created_date: '2026-12-26T11:45:27Z'
updated_date: '2026-12-26T15:29:22Z'
---
本表是 Paper30Min V3 的功能索引。稳定 ID 用于跨文档引用。功能依赖表示用户使用一项能力时需要的其他能力。各模块的具体行为、规则和边界以最新确认的需求和对应 Spec 为准。列入本表不代表承诺交付表中所有功能。

术语定义与易混概念见 [doc-4 术语表](./Paper30Min-V3-术语表.md)。

| 稳定 ID | 功能职责 | 功能依赖 | Spec |
| --- | --- | --- | --- |
| library | 文献库。收藏、浏览、搜索、分类和管理文献条目及附件。 | — | doc-3 |
| import | 论文导入。获取文献信息和全文，按需将原始资料解析为可阅读的结构化文档。 | library | — |
| reading | 论文阅读。呈现结构化原文，支持排版、导航、选中内容和定位原文。 | import | doc-2 |
| translation | 论文翻译。提供全文翻译、局部翻译和双语对照。 | reading | — |
| folding | 信息层级。调节文章的信息密度，局部展开内容并追溯原文。 | reading | — |
| annotation | 高亮与批注。创建、管理和回看关联原文位置的高亮与批注。 | reading | — |
| correction | 原文纠错。原地修正解析错误，支持恢复修改前的内容。 | reading | — |
| notes | 个人笔记。编写独立的 Markdown 笔记，引用论文内容。 | library | — |
| agent | Agent 接入。连接外部 Agent，管理连接配置和自定义提示词。 | — | — |
| conversation | Agent 会话。收发消息，选择上下文，管理会话并回看历史。 | agent | — |
| integration | 阅读器与 Agent 联动。支持全库检索与跨文献比较、单篇查阅、选区提问、原文定位、批注和辅助纠错。 | 全库检索需 library、conversation。单篇阅读联动需 reading、conversation。批注操作另需 annotation，纠错操作另需 correction。 | doc-5 |
| project | 研究项目。围绕研究主题组织多篇论文、笔记和相关资料，支持跨论文研究。 | library | — |

## 职责边界

- 已解析论文的基础阅读、手动批注和个人笔记不依赖 Agent。会话也可在未打开论文时使用。
- 批注关联原文位置，个人笔记是可独立编辑的文档。会话内容不会直接写入论文正文。
- 批注和纠错各自定义操作规则。阅读器与 Agent 联动负责传递上下文、调用相应能力并向用户反馈结果。
