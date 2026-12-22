# Paper30Min v2 文档

[Beads](agents/issue-tracker.md) 记录当前计划、依赖和验收进度。旧提案中的分支名、任务编号和交付顺序只反映当时安排。

- 产品方向见[文本中心的阅读工作台](ideation/text-centered-reading.md)，范围见[能力地图](spec/capability-map.md)。行为、术语与存储分别见[模块规格](spec/)、[概念表](../CONCEPTS.md)、[工程格式](project-format.md)。
- v2 的技术选型与取舍见 [ADR-0010](adr/0010-v2-application-architecture.md)，跨模块行为与性能验收见[应用运行时规格](spec/SPEC-application-runtime.md)。
- 开发见[项目约定](../AGENTS.md)、[客户端运行与测试](../app/README.md)、[质量约束](../CONSTRAINTS.md)、[贡献指南](../CONTRIBUTING.md)和[发布流程](release-workflow.md)。

[提案](ideation/)按主题分文件。确认行为后更新对应规格。[架构决策](adr/)递增编号，保留原文。按需创建文档，不另写进度清单。

## 历史资料

[旧版发布说明](releases/v1.4.0.md)记录安装验收范围。[百度 49 页复核](research/2026-10-06-aistudio-full-audit.md)和 [Docling 对照](research/2026-10-06-docling-full-audit.md)仅覆盖报告中的配置与样本。

旧版计划见 Linear 历史票据。已移除的 `STRATEGY.md` 和 `docs/current.md` 末版分别见 `366fb74`、`49fbec0`。旧工程[退役盘点](https://github.com/attackingjensen/paper-30min/blob/9c2312b/docs/legacy-retirement-inventory.md)与[现行规格](spec/SPEC-legacy-projects.md)分开查阅。

早期文档见 [Git 历史 35324e7](https://github.com/attackingjensen/paper-30min/tree/35324e785c16059e6d4932ab5b483024733c1f01/docs)。

- 阅读协议与进度取舍：[三层阅读协议](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/adr/0006-three-layer-reading-protocol.md)、[进度与产物数据模型](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/adr/0007-progress-and-products-data-model.md)。
- 客户端与未来移动阅读边界：[客户端与前端边界](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/background/client-and-frontend-boundaries.md)、[Rust/JavaScript 接口边界](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/background/client-local-rust-js-boundary.md)。
- 侧车发版与升级核对：[模型权重再分发许可核实](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/background/2026-09-10-docling-sidecar/model-license-review.md)、[打包体积与速度复核](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/background/2026-09-10-docling-sidecar/packaging-measurements.md)。
- 性能对照：[v1.0.0 与 #74 优化后的 #85 走查](https://github.com/attackingjensen/paper-30min/blob/35324e785c16059e6d4932ab5b483024733c1f01/docs/draft/2026-09-19-issue85-walkthrough.md)。
