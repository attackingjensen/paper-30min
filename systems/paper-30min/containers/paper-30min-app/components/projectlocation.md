---
type: C4 Component
title: 工程保存位置
status: stable
groma:
  id: projectlocation
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/ProjectLocation.tsx
    - scanner: typescript
      file: app/src/renderer/ProjectLocation.tsx
description: 选择工程父目录、设置默认位置并预览新工程路径。
---

## Derived relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/ProjectLocation.tsx](../../../../../../app/src/renderer/ProjectLocation.tsx) | [app/src/renderer/App.tsx](../../../../../../app/src/renderer/App.tsx) | Invokes supplied callbacks: onDefaultChange, onParentChange | react |
