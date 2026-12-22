# Paper30Min 文档

当前开发 **v2**，目标版本为 `v2.0.0`。计划、依赖、进度与验收证据以 [Beads](agents/issue-tracker.md) 为准。运行 `bd prime` 恢复上下文，再用 `bd ready` 查看可开始的工作。

## 按问题查找

- 产品方向见[文本中心的阅读工作台](ideation/text-centered-reading.md)。[能力地图](spec/capability-map.md)划分功能范围，各模块的行为契约见[规格目录](spec/)。
- 开发流程见[项目约定](../AGENTS.md)和[贡献指南](../CONTRIBUTING.md)。所有改动通过 PR 合入主分支。
- 运行与测试见[客户端说明](../app/README.md)，质量要求见[工程约束](../CONSTRAINTS.md)，数据布局见[工程格式](project-format.md)。
- 发布流程见[版本交付约定](release-workflow.md)。[v1.4.0 发布说明](releases/v1.4.0.md)记录旧版安装验收范围。

## 维护文档

新想法写入 [ideation/](ideation/)，每个主题一份文档。确认行为后更新对应规格。术语维护在[概念表](../CONCEPTS.md)。关键决策在 [adr/](adr/) 递增编号，保留历史记录。按需创建文件，不预建模板或另写进度清单。

## 历史资料索引

早期文档见 [Git 历史 35324e7](https://github.com/attackingjensen/paper-30min/tree/35324e785c16059e6d4932ab5b483024733c1f01/docs)。

2026-10-09 知识重组：`STRATEGY.md`（末版 366fb74）、`docs/current.md`（末版 49fbec0）与 `docs/solutions/` 已移出工作区，历史文档中指向它们的路径随之失效；仍有效的决策转写为 [adr/](adr/)，两条经验迁入 OpenViking 个人资源（「Windows 签名发布的证据分层」与「PDF 来源定位与实际选区分开建模」）。

2026-11-19 文档治理：`docs/legacy-retirement-inventory.md`（Phase 0 amw.1 只读退役盘点，基线 f3164fe）已随退役完成移出工作区，末版见 [Git 历史 9c2312b](https://github.com/attackingjensen/paper-30min/blob/9c2312b/docs/legacy-retirement-inventory.md)；退役边界以 `spec/SPEC-legacy-projects.md` 与对应 ADR 为准。同批精简了 `CONCEPTS.md`（只留活术语）、`app/README.md`（去检查点流水账）与 `docs/project-format.md`（去重指向 spec）。

v1.4.0 解析试点的质量证据见 [百度 49 页复核](research/2026-10-06-aistudio-full-audit.md) 和 [Docling 49 页对照](research/2026-10-06-docling-full-audit.md)，仅限报告中的配置与样本。

v1.4.0 的实施范围与当时的后续需求计划留存在 Linear 历史票据中；当前任务不沿用该执行入口，改用 beads，配置见 [agents/issue-tracker.md](agents/issue-tracker.md)。

以下链接固定到迁移前的 Git 提交，用于追溯当时的决定和验证，不代表现行实现；行为变更仍以当前代码、测试和相关 Issue 为准。

- 阅读协议与进度取舍：[三层阅读协议](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/adr/0006-three-layer-reading-protocol.md)、[进度与产物数据模型](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/adr/0007-progress-and-products-data-model.md)。
- 客户端与未来移动阅读边界：[客户端与前端边界](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/background/client-and-frontend-boundaries.md)、[Rust/JavaScript 接口边界](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/background/client-local-rust-js-boundary.md)。
- 侧车发版与升级核对：[模型权重再分发许可核实](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/background/2026-09-10-docling-sidecar/model-license-review.md)、[打包体积与速度复核](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/background/2026-09-10-docling-sidecar/packaging-measurements.md)。
- 性能对照：[v1.0.0 与 #74 优化后的 #85 走查](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/draft/2026-09-19-issue85-walkthrough.md)。
