---
type: C4 Component
title: 本机服务设置
status: stable
groma:
  id: agent-settings
  parent: electron-host
  code:
    - scanner: typescript
      file: app/src/main/agent-settings.ts
    - scanner: typescript
      file: app/src/main/parsing-settings.ts
description: 分开保存模型与解析配置，通过系统加密能力保护凭据。
---

窗口读取可展示的设置。主进程按任务需要提供模型或解析配置，凭据加解密由 Electron safeStorage 处理。
