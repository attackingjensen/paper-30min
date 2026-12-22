# Paper30Min 开发约定

当前开发 **v2**，目标版本为 `v2.0.0`。产品方向见[文本中心的论文阅读与 Agent 工作台](docs/ideation/text-centered-reading.md)，范围见[能力地图](docs/spec/capability-map.md)。以 Beads 中的阶段、依赖和验收标准决定下一步。

## 开始工作

1. 运行 `bd prime` 恢复上下文。用 `bd list --status=in_progress` 查找在途任务，用 `bd ready` 查看可开始的工作。
2. 用 `bd show <id>` 核对目标、依赖与验收条件。没有对应任务时按[建票规则](docs/agents/issue-tracker.md)建票，用 `bd update <id> --claim` 认领。只读调查无需建票。
3. 检查 `git status -sb`。从最新 `main` 创建短分支，续做时沿用对应 PR 的分支。所有改动都通过 PR 合入，禁止直接在 `main` 上修改、提交或推送。文档、配置和发布收尾也适用。
4. 阅读相关规格、实现、测试与[质量约束](CONSTRAINTS.md)。设计或排障时查阅已有决策，并在 OpenViking 可用时检索历史结论，用当前代码核实结论。

## 当前实现

- 根目录 `app/` 是新版 Electron 客户端；旧 v1 Tauri 客户端源码已删除，历史实现经 git 历史与 Release/tag 追溯。
- v2 使用本地开放工程：正文文件、相对路径清单与 Pi 会话为权威，无 SQLite；Node 负责工程与 Agent 运行，React 负责界面。
- `app/skills/` 是产品阅读提示词，根目录 `skills/` 保留旧版协议。

## 实施与交付

- 先说明目标和可观察的验收结果。小改动直接完成，复杂任务拆成可独立验证的步骤，每步验证后继续。
- 排障先复现并定位根因。多个方案在同处失败时，先验证共同假设。改动只覆盖目标所需范围，不顺手重构无关代码。
- 并行工作先划分写入范围。子任务沿用用户默认模型配置，不新增覆盖文件。负责人检查完整差异并复验结果。
- 提交前按[贡献指南](CONTRIBUTING.md)自查。PR 写明目标、影响、验证结果和限制。未获授权时不合并、不发布。
- 交接前把进度、阻塞和下一步写回 Beads。验收满足后用 `bd close <id> --reason="改动与验证证据"` 关闭。不要用仓库内的待办清单、会话记录或 `bd remember`、`bd memories` 代替任务记录。

## 验证入口

新版在 `app/` 中运行：

- 编写代码前阅读 [CONSTRAINTS.md](CONSTRAINTS.md)；不得为了让变更通过而弱化其中约束。
- 类型检查：`npm run typecheck`。
- 死代码检测：`npm run test:dead-code`，使用 knip 检查死文件、死导出、死类型和依赖问题；基线与有限豁免见 [app/README.md](app/README.md)。
- 生产运行目录构建：`npm run build`，不等同于安装包。
- 完整分层回归：`npm test`，先构建，再运行并行非 Electron 与串行真实 Electron；`npm run test:fast` 只跑非 Electron，`npm run test:desktop` 构建后只跑真实 Electron。
- 开发窗口：`npm run dev`；详见 [app/README.md](app/README.md)，工程契约见 [docs/project-format.md](docs/project-format.md)。

Electron 自动化回归默认隐藏窗口，不弹窗或抢占焦点。只有明确需要现场视觉检查、原生焦点或人工交互验收时，才设置 `PAPER30MIN_TEST_WINDOW=visible` 并通过 Playwright `-g` 筛选相关用例；完成后清除该环境变量，不以可见模式运行整套回归。隐藏模式仍须验证实际渲染、截图和交互，但不能替代原生焦点或人工交互验收；剪贴板用例仍可能使用系统剪贴板。

GitHub 的 `Electron CI` 分为并行的 Linux quality 与 Windows electron：前者运行类型、knip、secrets、floor、依赖漏洞、架构边界、构建和并行非 Electron；后者运行构建、定向 `win32` junction 非 Electron 回归与隐藏窗口串行 Electron 全套回归。只有对应提交实际完成的 CI 才记为通过。旧 `Legacy v1 CI` 已随旧客户端删除一并移除。

## 文档

默认使用中文。术语见 [CONCEPTS.md](CONCEPTS.md)，规格、决策与历史资料见[文档索引](docs/README.md)，发布见[版本交付约定](docs/release-workflow.md)。
