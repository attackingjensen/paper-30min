---
type: C4 Component
title: 窗口预加载接口
status: stable
groma:
  id: desktop-bridge
  parent: paper-30min-app
  technology: Electron contextBridge
description: 通过 window.desktop 暴露受限的查询、命令和订阅。
---

实现见 app/src/main/preload.cts，类型入口见 app/src/renderer/global.d.ts。预加载脚本按订阅和序号过滤工程事件，发现缺失时发出恢复信号。两处源码由人工核对。

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [窗口预加载接口](desktop-bridge.md "desktop-bridge") | [app/src/main/main.ts](../../../../../../app/src/main/main.ts) | 提交窗口请求 | Electron IPC |
| [窗口预加载接口](desktop-bridge.md "desktop-bridge") | [app/src/renderer/AgentPanel.tsx](../../../../../../app/src/renderer/AgentPanel.tsx) | 通知回复变化 | watchAgent |
| [窗口预加载接口](desktop-bridge.md "desktop-bridge") | [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | 通知工程变化或上传确认 | window.desktop |
