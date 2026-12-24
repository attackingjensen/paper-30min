# Paper30Min v2

目标版本 `v2.0.0`。[能力地图](docs/spec/capability-map.md)定义范围，Beads 决定当前阶段和验收顺序。

1. 运行 `bd prime`，核对[任务](docs/agents/issue-tracker.md)和 `git status -sb`。只读调查不建票。
2. 所有改动走 PR。禁止在 `main` 修改、提交或直推。续做沿用原 PR 分支，未授权不合并、不发布。
3. 改动前读[质量约束](CONSTRAINTS.md)和对应规格。用[客户端指南](app/README.md)验证实际行为。交付时按[贡献指南](CONTRIBUTING.md)记录证据和限制。

自定义验证产物按[生命周期](app/README.md#验证产物)登记，禁止写入 `.git`。验证结束执行 `finish`，PR 合并后执行 `merged`，正式发布后执行 `released`。

涉及设计或排障时，核对现有决策和可用的 OpenViking 记录。并行工作隔离写入范围，负责人复核全部差异。沿用用户默认模型配置，不另建覆盖文件。
