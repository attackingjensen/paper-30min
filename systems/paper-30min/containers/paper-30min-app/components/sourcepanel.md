---
type: C4 Component
title: 来源与版本面板
status: stable
groma:
  id: sourcepanel
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/reader/SourcePanel.tsx
    - scanner: typescript
      file: app/src/renderer/reader/SourcePanel.tsx
description: 展示来源证据、版本信息和可用的来源操作。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/SourcePanel.tsx](../../../../../../app/src/renderer/reader/SourcePanel.tsx) | [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | Invokes supplied callback: onLocate | react |
