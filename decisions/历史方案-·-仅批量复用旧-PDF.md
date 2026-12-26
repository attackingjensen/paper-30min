---
id: decision-9
title: 历史方案 · 仅批量复用旧 PDF
date: '2026-12-26T04:39:27Z'
status: superseded
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
旧笔记、附件、会话和生成产物的迁移代价高。

[ADR-0009 原始记录](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/adr/0009-pdf-only-legacy-import.md)
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
曾计划按 PDF 逐份创建新工程，保留旧文件，不自动解析或调用模型。
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
该方案仍需批量导入。现行 doc-12 已明确取消批量入口，只支持用户手动选择单份 PDF。
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
选择性迁移旧笔记并实现成果重建。
<!-- SECTION:ALTERNATIVES:END -->

