---
type: C4 Component
title: FullReader
status: stable
groma:
  id: fullreader
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/reader/FullReader.tsx
    - scanner: typescript
      file: app/src/renderer/reader/FullReader.tsx
      symbol: FullReader
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | Invokes supplied callback: onAsk | react |
