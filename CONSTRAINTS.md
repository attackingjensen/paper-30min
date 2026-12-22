# Paper30Min 质量约束

修改质量标准须经 PR 审查。检查入口见[客户端验证指南](app/README.md)。以下编号供差异检查和例外登记使用。

## Floor（始终阻断）

- 禁止新增抑制注释: 修复触发检查的原因。
- 禁止未完成桩: 不用空异常处理、占位异常或待办标记替代实现。
- 禁止静默弱化测试: 跳过用例、删除测试文件或移除断言须先登记适用例外。
- 禁止源码秘密: 源码、测试、文档、会话及 CI 日志不得包含凭据。gitleaks 输出始终使用 `--redact`。
- 禁止私自降低质量线: 不得放宽阈值、删规则、降级为警告、扩大排除范围或新增未登记例外。

## 合入条件

检查无法运行、报告不完整、解析器不支持或严重度未知时阻断合入。扫描范围必须包括产品源码。推送保护不能覆盖未提交的文件，保留本地及 CI 的凭据检查。

| 编号 | 检查                                  | 要求                                                                   |
| ---- | ------------------------------------- | ---------------------------------------------------------------------- |
| C1   | TypeScript                            | `0` 错误                                                               |
| C2   | 未使用代码与依赖                      | `0` 问题                                                               |
| C3   | 凭据                                  | `0` 泄漏                                                               |
| C4   | 架构                                  | `0` 违规，扫描模块 `>= 1`，须能解析 TS、TSX 和 CTS，0 模块视为检查失败 |
| C9   | 正确性、React Hooks、未处理的 Promise | `0` 违规                                                               |
| C5   | 依赖漏洞                              | high / critical 为 `0`，扫描包数 `>= 1`                                |
| C6   | 生产构建                              | `0` 错误                                                               |
| C7   | 契约测试                              | `0` 失败                                                               |
| C8   | Windows Electron 全量回归             | `0` 失败，环境跳过仅按 M1 和 W2 执行                                   |

渲染进程不可直接访问主进程、Node 或 Electron。共享代码保持进程中立，预加载脚本只暴露契约允许的能力。

## Contract budgets（硬约束）

修改预算时同步更新规格、实现与边界测试。不得截断正文、删除资产或跳过校验。外部输入同时限制声明大小和实际字节。上传前检查预算，超限不提交。下载有进展时不以短时限中断。

| 编号 | 上限或范围                                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| B1   | 工程元数据与来源读取证据 `<= 1 MiB`；`document.json` / `source-base.json` / changeset / tombstones / `verification.json` 单文件 `<= 64 MiB` |
| B2   | 单棵树节点 `<= 200,000`；章节深度 `<= 64`；单个 raw HTML block `<= 2 MiB`                                                                   |
| B3   | 单个 revision 资产 `<= 32 MiB`；单 revision 引用资产总量 `<= 512 MiB`                                                                       |
| B4   | arXiv `abs.html <= 8 MiB`、`document.html <= 128 MiB`、单原始资产 `<= 32 MiB`、单快照原始资产合计 `<= 512 MiB`                              |
| B5   | arXiv 自动额外重试 `<= 2` 次、重定向 `<= 5` 次、资产并发默认 `4`                                                                            |
| B6   | 普通工程文本读取与编辑 `<= 2 MiB`                                                                                                           |
| B7   | 云端解析上传 PDF `<= 50 MiB`、页数 `1–1000`                                                                                                 |
| B8   | 任务状态响应 `<= 1 MiB`、受管 JSONL `<= 256 MiB`、单页解析块 `<= 10,000`                                                                    |
| B9   | 单解析资产 `<= 32 MiB`、单解析快照资产合计 `<= 256 MiB`、单 PNG `<= 16,000,000` 像素                                                        |
| B10  | 单轮远端查询等待 `<= 30 分钟`，之后必须保留原任务供恢复                                                                                     |

## 监测基线

以下为历史基线，非本次实测。整数计数不得增长，比例指标容差为 **0.5 个百分点**。首次回退警告，连续 **3 次**回退必须阻断或经评审重设基线。

| 编号 | Metric                                    |           基线（2026-11-17） | Direction | 理由与命令                                                                                           |
| ---- | ----------------------------------------- | ---------------------------: | --------- | ---------------------------------------------------------------------------------------------------- |
| M1   | 默认全量回归环境跳过数                    |                          `3` | 不得增长  | 防止用环境条件静默扩大未测范围；`npm test`，既有 3 项登记为 W2（真实百度门控用例已随旧路径退役删除） |
| M2   | 历史 OSV low + moderate finding（已退役） | `2`（LOW `1`、MODERATE `1`） | 不得增长  | 历史值为 katex LOW 与 minimatch MODERATE；OSV 已退役，仅保留作覆盖对照，不再执行                     |
| M4   | npm audit low + moderate finding          | `4`（LOW `2`、MODERATE `2`） | 不得增长  | 当时为 katex、minimatch 及两个直接依赖 meta-vulnerability；`npm run check:dependencies`              |
| M3   | knip 临时源码豁免                         |                          `0` | 不得增长  | 历史豁免已全部移除，新增豁免须 review；`npm run test:dead-code` 并 review `knip.jsonc`               |

## Exceptions

到期前修复、移除或重新评审，禁止静默续期。退役例外仅限列明的测试文件。

| 编号 | Rule                                      | Path                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Reason                                                                                                                                                                                                                  | Owner            | Expires    |
| ---- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ---------- |
| W2   | 默认回归允许 `3` 个环境门控跳过           | `app/tests/desktop.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 真实视觉模型与真实 Pi 验证需要本机凭据、费用授权和隔离配置；默认 CI 不伪造这些证据，发布前按 README 显式验收                                                                                                            | @attackingjensen | 2027-02-15 |
| W3   | 旧解析退役删除测试与断言                  | `app/tests/parsing.spec.ts`、`app/tests/desktop.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                | s08.6 退役被新 corePdf* 链路取代的旧解析实现；等价行为由 pdf-import-task／pdf-snapshot-parse／pdf-import-electron 套件承担，设置加密与损坏恢复断言保留为新用例                                                          | @attackingjensen | 2027-02-15 |
| W4   | 启动断言旧行退役，等价断言加 30s 超时保留 | `app/tests/arxiv-import-electron.spec.ts`、`app/tests/arxiv-pdf-fallback-electron.spec.ts`、`app/tests/desktop.spec.ts`、`app/tests/pdf-import-electron.spec.ts`、`app/tests/project-core-electron.spec.ts`、`app/tests/reader-conflict-electron.spec.ts`、`app/tests/reader-correction-electron.spec.ts`、`app/tests/reader-electron.spec.ts`、`app/tests/reader-position-electron.spec.ts`、`app/tests/reader-selection-electron.spec.ts`、`app/tests/reader-source-electron.spec.ts` | 离屏 CI runner 首帧渲染迟到，默认 10s 误报启动失败；旧断言行退役但同断言（Paper30Min 首屏可见）以 30s 超时保留，非弱化；floor-guard 字面匹配将超时修改误判为断言移除，登记豁免至 guard 支持等价断言识别                 | @attackingjensen | 2027-02-18 |
| W5   | OSV 工具退役删除自测                      | `app/tests/osv-gate.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                            | c3e 以 npm audit 接管依赖门禁，OSV 报告解析、例外配置与其自测单独进入 review；产品测试与断言不变                                                                                                                        | @attackingjensen | 2027-02-19 |
| W6   | 协议版本契约断言扩展，旧行退役            | `app/tests/translation-meta.spec.ts`、`app/tests/translation-boundary.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                          | crd.7 新增 normalizationVersion 协议事实，版本同源断言由两字段扩展为三字段（原断言全部保留且更严格），非弱化；floor-guard 字面匹配将契约扩展误判为断言移除，登记豁免至 guard 支持等价断言识别                           | @attackingjensen | 2027-02-21 |
| W7   | 重复用例合并，旧行退役                    | `app/tests/pdf-page-crop.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 6hg 将「相同区域去重」并入「同区域别名共享资产」：两用例输入与调用完全相同，前者断言为后者真子集，合并后全部断言逐字保留且仍执行；floor-guard 字面匹配将重复断言行删除误判为断言移除，登记豁免至 guard 支持等价断言识别 | @attackingjensen | 2027-02-15 |
| W8   | 成果来源诊断断言更新，旧行退役            | `app/tests/result-cards.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 按 SPEC-annotations-results 将过期正文快照从 unresolved 改为 source-changed、缺失译文索引改为 translation-changed；行为覆盖仍执行，floor-guard 无法识别契约预期更新，待支持等价断言识别                                 | @attackingjensen | 2027-03-01 |
| W9   | 批注选区契约更新，旧断言行退役            | `app/tests/annotation-migrate.spec.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                  | baseRevision 移入 ReaderSelection；原有基线与创建 revision 断言仍覆盖，新增译文重基与失效检查。字面匹配无法识别字段迁移。                                                                                               | @attackingjensen | 2027-02-15 |

## 人工审查

- 仅在开发、验证、审查和 CI 阶段运行检查。不要为每次编辑安装钩子、保存时全仓格式化或引入第二套同类工具。
- 全仓机械格式化单独提交。注释只解释非显然的不变量、外部契约和取舍。
- 变更测试分组时，记录前后耗时、运行成本、跳过数和覆盖差异。新增质量指标前，先在真实桌面场景建立可复测基线。
