---
id: TASK-16
title: UI 5.2 · 统一 Markdown 编辑、PDF 查看与原页对照体验
status: Done
assignee: []
created_date: '2026-12-26T09:12:37Z'
updated_date: '2026-12-26T15:33:30Z'
field_updated_at:
  status: '2026-12-26T14:01:38.188Z'
  content: '2026-12-26T15:33:30.904Z'
labels: []
milestone: m-0
dependencies: []
references:
  - app/src/renderer/MarkdownDocument.tsx
  - app/src/renderer/PdfReader.tsx
documentation:
  - doc-14
  - doc-2
  - doc-8
  - doc-9
  - doc-11
  - doc-13
priority: medium
type: enhancement
ordinal: 16000
workflow_history:
  - at: '2026-12-26T09:12:39Z'
    status: To Do
  - at: '2026-12-26T13:45:44Z'
    from: To Do
    status: In Progress
  - at: '2026-12-26T14:01:38Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让读者在笔记与原页间切换时保持编辑和阅读现场。覆盖应用自有工具栏、内容容器及异常提示，保留第三方编辑器与查看器必需样式。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Markdown 阅读、编辑和分栏视图使用统一 Tailwind 控件。切换页签保留草稿，外部修改、保存失败及关闭未保存内容时可核对或继续编辑。
- [x] #2 PDF 加载、翻页、缩放、旋转、原页定位和返回入口清晰可用，无法打开或定位时说明原因并保留可用的阅读现场。
- [x] #3 在 Electron 检查图文、公式、长笔记与多页 PDF。窄窗与调整面板后工具仍可达，编辑器快捷键、滚动、阅读位置与焦点恢复正常。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
基于 TASK-15 验收提交。分开改 Markdown、PDF 查看和正文定位。主工作树统一接入页签，来源使用已保存快照和真实页码，恢复阅读、窄窗与错误行为用 Electron 验收。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
1201559、14f5dde。Windows Electron 在 app 下执行 npm run test:electron -- desktop.spec.ts -g 'Markdown|UI 页签切换|UI 面板独立'，8 项通过。受控服务验证本地 PDF 发布后通过菜单定位第 1 页，选区定位第 2 页，窄窗翻页、缩放、旋转、返回正文焦点及重新打开，未重复上传。无同源原件留在正文，原件被替换后可返回。最终 PDF、Markdown、来源和恢复复测 9 项通过。定位只用同源解析页码，不推测区域，未新增双窗格同步、自选 PDF 或反向映射。共同验收于 feat/settings-reader-15-16，PR https://github.com/attackingjensen/paper-30min/pull/219，head 14f5dde。Windows Node 24 生产构建、npm run check:fast、架构、类型感知 lint 通过，依赖检查 0 high/critical，5 low/moderate。当前检出有历史 CRLF，改动文件格式检查和全新 LF 检出全仓 271 文件格式检查通过。npm run test:fast 首轮 720 通过，1 项 worker 在 0ms 退出，单独复跑 arxiv-transport.spec.ts 全部 21 项通过。桌面使用隔离配置和受控服务，未调用真实付费服务，完整 Windows 桌面回归和 Linux 检查在 CI 运行中。未合并或发布。

PR #219 已压缩合入 main（f14fa11）。合入前独立 Windows Electron 对照验收通过，基线 aa4349e 与提交 668c0ac 均通过 PDF 查看器重开恢复，提交版另通过选区定位原页后返回正文。验证目录已执行 finish 和 merged。两端 CI 通过 https://github.com/attackingjensen/paper-30min/actions/runs/51960008291 。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
与 TASK-15 一同通过 PR #219 合入 main（f14fa11）。窄窗笔记上下分屏，外部冲突可核对并继续编辑。正文和选区可按已确认的页码打开 PDF，窄窗支持翻页缩放旋转，返回保留阅读位置。
<!-- SECTION:FINAL_SUMMARY:END -->
