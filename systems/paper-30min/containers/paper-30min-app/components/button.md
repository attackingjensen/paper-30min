---
type: C4 Component
title: 通用控件
status: stable
groma:
  id: button
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/ui/Button.tsx
    - scanner: typescript
      file: app/src/renderer/ui/Button.tsx
    - scanner: react
      file: app/src/renderer/ui/Choice.tsx
    - scanner: typescript
      file: app/src/renderer/ui/Choice.tsx
    - scanner: react
      file: app/src/renderer/ui/ConfirmDialog.tsx
    - scanner: typescript
      file: app/src/renderer/ui/ConfirmDialog.tsx
      symbol: ConfirmDialog
    - scanner: react
      file: app/src/renderer/ui/CredentialHeading.tsx
    - scanner: typescript
      file: app/src/renderer/ui/CredentialHeading.tsx
      symbol: CredentialHeading
    - scanner: react
      file: app/src/renderer/ui/Dialog.tsx
    - scanner: typescript
      file: app/src/renderer/ui/Dialog.tsx
      symbol: Dialog
    - scanner: react
      file: app/src/renderer/ui/Feedback.tsx
    - scanner: typescript
      file: app/src/renderer/ui/Feedback.tsx
    - scanner: react
      file: app/src/renderer/ui/Field.tsx
    - scanner: typescript
      file: app/src/renderer/ui/Field.tsx
      symbol: Field
description: 统一按钮、选择菜单、字段反馈、凭据提示和确认弹窗。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/ui/Choice.tsx](../../../../../../app/src/renderer/ui/Choice.tsx) | [app/src/renderer/AgentPanel.tsx](../../../../../../app/src/renderer/AgentPanel.tsx) | Invokes supplied callbacks: onChoose, onOpenChange | react |
| [app/src/renderer/ui/Dialog.tsx](../../../../../../app/src/renderer/ui/Dialog.tsx) | [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | Invokes supplied callback: onClose | react |
| [app/src/renderer/ui/Dialog.tsx](../../../../../../app/src/renderer/ui/Dialog.tsx) | [app/src/renderer/reader/FullReader.tsx](../../../../../../app/src/renderer/reader/FullReader.tsx) | Invokes supplied callback: onClose | react |
