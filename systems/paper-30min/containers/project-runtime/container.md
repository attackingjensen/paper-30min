---
type: C4 Container
title: 工程进程
status: stable
groma:
  id: project-runtime
  parent: paper-30min
  technology: Node.js · Electron utilityProcess
description: 协调本地工程、版本写入、导入、翻译与 Agent 会话。
---

worker 按消息种类分发。普通工程操作走 ProjectService，正文命令走 runCoreRequest，会话走 AgentService。长任务有独立的操作身份，停止会话按工程和会话定位。
