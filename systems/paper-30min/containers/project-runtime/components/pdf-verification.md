---
type: C4 Component
title: 原页核验记录
status: stable
groma:
  id: pdf-verification
  parent: project-runtime
  code:
    - scanner: typescript
      file: app/src/main/pdf/verification.ts
description: 保存正文与 PDF 页面的核验信息，按版本变化判断能否沿用。
---
