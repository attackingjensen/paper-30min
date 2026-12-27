---
type: C4 Component
title: 模型、解析与技能设置
status: stable
groma:
  id: agentsettingsform
  parent: paper-30min-app
  code:
    - scanner: react
      file: app/src/renderer/AgentSettingsForm.tsx
    - scanner: typescript
      file: app/src/renderer/AgentSettingsForm.tsx
      symbol: AgentSettingsForm
    - scanner: react
      file: app/src/renderer/ParsingSettingsForm.tsx
    - scanner: typescript
      file: app/src/renderer/ParsingSettingsForm.tsx
      symbol: ParsingSettingsForm
    - scanner: react
      file: app/src/renderer/ProductSkillsForm.tsx
    - scanner: typescript
      file: app/src/renderer/ProductSkillsForm.tsx
      symbol: ProductSkillsForm
description: 编辑服务和模型、解析参数与产品技能，提示尚未保存的修改。
---

## Relationships

| Source | Target | Description | Technology |
| --- | --- | --- | --- |
| [app/src/renderer/AgentSettingsForm.tsx](../../../../../../app/src/renderer/AgentSettingsForm.tsx) | [窗口预加载接口](desktop-bridge.md "desktop-bridge") | 保存模型设置 | window.desktop.agent |
