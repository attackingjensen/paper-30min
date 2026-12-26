---
id: TASK-6
title: UI 1 · 确认工作台与 Agent 的高保真设计和交互规范
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T06:58:17Z'
updated_date: '2026-12-26T15:33:13Z'
field_updated_at:
  status: '2026-12-26T07:17:31.670Z'
  assignee: '2026-12-26T07:02:11.607Z'
  content: '2026-12-26T15:33:13.076Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/App.tsx
documentation:
  - doc-14
  - doc-10
  - doc-6
priority: high
type: task
ordinal: 6000
workflow_history:
  - at: '2026-12-26T06:58:18Z'
    status: To Do
  - at: '2026-12-26T07:02:11Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T07:11:06Z'
    checked: {ac: [1, 2]}
  - at: '2026-12-26T07:17:31Z'
    from: In Progress
    status: Done
    checked: {ac: [3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
D 原型方向已认可，具体布局仍待打磨。用户反馈疑似多个 PDF 纵向堆叠、轻量选项频繁居中弹窗。以真实客户端为准，保留蓝靛色三栏结构。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 在常用和窄窗口展示工作台、阅读与 Agent 的真实内容和关键状态，核实 PDF 重复展示反馈，明确页签切换和当前文档的展示规则。
- [x] #2 模型、思考等级与会话选择就近弹出，明确越界、键盘、焦点恢复和危险操作确认规则。选区提问、附件、生成、停止与草稿恢复符合现行业务语义。
- [x] #3 核对 TASK-2 的阅读工具栏和修正页往返，给出其他页面可复用的排版、颜色、间距、圆角及动效规范。经用户确认后同步 doc-14，保留无障碍要求，只交付亮色。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
对照实际工作台、Agent 和 TASK-2，隔离制作 D2，在常用和窄窗口操作验证，用户确认后再更新 doc-14。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
D2 本地独立评审稿 Paper30Min-D2.html。按 App.tsx 的当前页签和单个 contentView、AgentPanel.tsx、doc-6、doc-9、doc-10、doc-14 及 TASK-2 核对。Chrome 窗口 1440×960 与 900×720，记录见本地 tmp/validation/frontend-upgrade/evidence/ 下 reader、model、more、busy、edit、pdf 图片。使用改写示例论文和本地模拟会话，未接入真实工程、服务或发布流程。
- 在旧 D 依次打开 PDF、正文、PDF、正文，文档容器为 2、2、3、3。文档与进度条同级 React key 碰撞。D2 分开命名后同样操作始终为 1。默认仅开正文，左侧是入口，同窗格复用已有页签，仅渲染当前文档。关闭最后一项显示空工作区。按 doc-9 只有显式侧开或新视图才分栏，D2 未实现双窗格。未据此认定客户端有相同缺陷。
- 模型、思考等级、会话、更多贴近触发器，留 8px 视口边距，空间不足翻转并限高滚动。当前项对勾与键盘焦点分开。方向键浏览，Enter 选择，Esc 取消并还焦，点击外部收起。发布等高影响操作使用有标题的确认框，默认取消，误点遮罩不提交。发布、丢弃和上传须明确确认。
- 选区提问追加附件，保留输入，等待读者发送。译文关联原文，正式客户端沿用来源版本、章节和邻文校验。附件可预览移除，切换页签不改会话。Enter 发送、Ctrl+Enter 换行，支持仅附件和生成时补充。停止保留已收内容，清空未执行队列。侧栏收放及切换会话后恢复当前草稿。
- TASK-2 阅读工具栏只留语言、批注、更多。更多依次为修正原文、来源与诊断、检查来源更新。修正页按当前段落进入，左选段，右编辑预览，切段和往返保留草稿。实测两种尺寸从滚动位置 410 返回仍为 410，重新进入保留改文。结构化行内元素、冲突、译文失效、真实发布和 Electron 回归归 TASK-2。D2 只在页面存续期间保留草稿。
- 规范提案：亮色蓝靛，背景 #F7F8FB、面板 #FFFFFF、主字 #252735、次字 #62677A、主色 #5951C7、选中 #EEEDFC、边线 #E6E7EE。系统本地字体，控件 13px、消息 14px、正文 15px/1.75、最大宽 860px。间距 4/8/12/16/24/32px，控件与面板圆角 6/10px，焦点 2px，目标至少 24×24。浮层淡入约 100ms，面板约 350ms，拖动即时，减少动态时取消非必要动画。窄窗先收左栏，保留正文与 Agent。错误与状态有文字。原型未逐项验收无障碍、动效或真实 PDF 渲染。

修订 D2。对照 style.css 的 .main、.right 和 .right-slot，在 Chrome 1440、900、390 像素宽度下核查卡片与 Agent 展开收起。两栏并排时间距 8px，圆角 10px，无整页横向溢出。见 evidence/cards.cjs 和 cards*.png。

按反馈统一 D2 输入框三个菜单。Chrome 900 和 1440 宽度检查左缘、36px 选项行高及 Esc 焦点恢复。验证双附件、服务名搜索、切换思考等级及生成时操作栏无溢出。见 evidence/menu.cjs 和 choices.cjs。

横向复查 D2。工程、文档、会话与输入区使用同一选项布局，普通行 36px，批注长内容换行。统一分段按钮、常用操作、状态标识和键盘焦点。方向键仅浏览选项，Tab 仍可访问关闭按钮，重复点击触发器收起。Chrome 1440、900、390 宽度验证工作台、阅读、修正、确认、PDF 示意、笔记与 Agent，检查目标尺寸、溢出、Esc 还焦和方向键。见 evidence/audit.cjs、audit-after.txt 和 after*.png。另复跑 check.cjs、choices.cjs 验证草稿、附件与停止。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
确认工作台、Agent 和阅读修正往返方案，保留中右两张独立圆角卡片，已同步 doc-14。本任务验证了独立 D2 原型。真实客户端已完成迁移，跨页面验收见 TASK-17。
<!-- SECTION:FINAL_SUMMARY:END -->

## Questions & answers

<!-- SECTION:QUESTIONS:BEGIN -->
### Q1

Asked 2026-12-26T07:11:09Z by @codex

> 是否按 D2 的单活动文档、就近菜单、右侧 Agent 和阅读修正往返方案更新 doc-14？

Answered 2026-12-26T07:17:28Z by @codex

> 用户认可 D2 整体方向，并指出中栏和右栏应保留现有的独立圆角卡片。按此修订原型和 doc-14。
<!-- SECTION:QUESTIONS:END -->
