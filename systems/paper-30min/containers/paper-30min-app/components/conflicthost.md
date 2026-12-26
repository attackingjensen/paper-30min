---
type: C4 Component
title: ConflictHost
status: stable
groma:
  id: conflicthost
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/reader/ConflictHost.tsx
    - scanner: typescript
      file: app/src/renderer/reader/ConflictHost.tsx
      symbol: ConflictHost
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/reader/ConflictHost.tsx](../../../../../../app/src/renderer/reader/ConflictHost.tsx) | [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | Invokes supplied callback: onPublished | react |
