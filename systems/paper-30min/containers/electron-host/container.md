---
type: C4 Container
title: Electron 主进程
status: stable
groma:
  id: electron-host
  parent: paper-30min
  technology: Electron
description: 创建窗口，管理本机凭据和原生能力，转发工程请求与事件。
---

主进程检查请求来源和命令类型，处理本机设置、对话框与打开文件等操作。工程进程按需索取配置。退出时等待工程进程和设置写入收尾。
