---
type: C4 Component
title: Dialog
status: stable
groma:
  id: dialog
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/ui/Dialog.tsx
    - scanner: typescript
      file: app/src/renderer/ui/Dialog.tsx
      symbol: Dialog
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/ui/Dialog.tsx](../../../../../../app/src/renderer/ui/Dialog.tsx) | [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | Invokes supplied callback: onClose | react |
