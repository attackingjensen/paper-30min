---
type: C4 Component
title: 桌面通信契约
status: stable
groma:
  id: shared-contracts
  parent: paper-30min-app
  code:
    - scanner: typescript
      file: app/src/shared/contracts.ts
    - scanner: typescript
      file: app/src/shared/canonical-json.ts
      symbol: canonical
    - scanner: typescript
      file: app/src/shared/arxiv.ts
    - scanner: typescript
      file: app/src/shared/parsing.ts
    - scanner: typescript
      file: app/src/shared/verification.ts
description: 定义工程查询、命令、事件及导入核验数据，区分只读请求与写入。
---
