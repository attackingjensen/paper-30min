---
type: C4 Container
title: 阅读与编辑窗口
status: stable
groma:
  id: paper-30min-app
  parent: paper-30min
  technology: React · Tailwind CSS
description: 展示当前工程，把阅读、编辑和会话操作转换为桌面请求。
---

React 管理面板、页签、选区和草稿。页面经 window.desktop 调用主进程，按工程和对象刷新。跨进程共享契约在图中集中放在这里，实际也由主进程和工程进程使用。
