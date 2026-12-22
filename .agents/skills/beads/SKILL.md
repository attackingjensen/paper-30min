---
name: beads
description: Use when working in a repository that uses bd or Beads for durable project task tracking, issue dependencies, blocker management, multi-session handoff, or shared work memory. Trigger when the user asks to find ready work, claim or close tasks, create follow-up work, inspect blockers, recover project context, or choose between local planning and persistent project tracking.
---

# Beads

先执行 `bd prime`。没有输出时用 `bd where` 确认工作区。遵循 [项目任务规则](../../../docs/agents/issue-tracker.md)。

自动化读取优先用 `--json`。用 `bd update` 参数修改任务，避免交互式编辑。临时清单只用于当前会话。
