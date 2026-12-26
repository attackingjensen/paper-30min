---
type: C4 Component
title: CorrectionHost
status: stable
groma:
  id: correctionhost
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/reader/CorrectionHost.tsx
    - scanner: typescript
      file: app/src/renderer/reader/CorrectionHost.tsx
      symbol: CorrectionHost
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/CorrectionHost.tsx](../../../../../../app/src/renderer/reader/CorrectionHost.tsx) | [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | Invokes supplied callback: onPublished | react |
