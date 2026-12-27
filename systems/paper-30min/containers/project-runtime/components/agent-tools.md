---
type: C4 Component
title: Agent 工具
status: stable
groma:
  id: agent-tools
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/agent-tools.ts
    - scanner: typescript
      file: app/src/main/web-tools.ts
      symbol: createWebTools
    - scanner: typescript
      file: app/src/main/pdf-tools.ts
      symbol: createPdfTools
description: 按授权访问工程文件、查阅 PDF 和检索外部资料。
---

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/main/agent-tools.ts](../../../../../../app/src/main/agent-tools.ts) | [app/src/main/project-service.ts](../../../../../../app/src/main/project-service.ts) | 按会话和版本读写文件 | ProjectService |
