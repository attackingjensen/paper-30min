# 贡献指南

## 分支与合入

代码、配置和仓库内的说明通过 PR 合入 `main`。禁止在主分支修改、提交或直接推送。已有 PR 的补充改动沿用原分支，禁止强推共享分支。

新任务从最新主干创建短分支。使用 fork 时将起点换成上游的 `upstream/main`，推送到自己的 fork。

```bash
git fetch origin
git switch -c feat/my-change origin/main
```

## 实施与验收

1. 按[项目约定](AGENTS.md)核对并认领任务，明确用户能观察到的结果。复杂改动按可独立验证的步骤推进。先确定数据归属和接口边界，在外部输入处校验。
2. 缺陷先复现再修复。多个方案在同处失败时先验证共同假设。测试对准行为。性能结论需给出相同环境、输入和测量方法下的前后数据。
3. 按[质量约束](CONSTRAINTS.md)选择[验证命令](app/README.md)。界面用真实应用操作，命令行直接运行，文档检查链接、命令和格式。未运行的检查标明原因。
4. 审查暂存与未暂存差异，检查兼容性、数据风险和无关改动。禁止提交凭据、个人路径、真实论文和本地运行产物。每次提交只做一件事，用 `feat`、`fix`、`docs`、`test`、`ci` 或 `refactor` 加中文简述。

## 评审与交接

推送短分支后向上游 `main` 提 PR。先写目标，再列影响、实际验证结果和已知限制。新增依赖说明用途和替代方案。逐条核实评审意见，解决阻断项后复验。人工评审按需发起。合并前确认最新提交通过 [Electron CI](.github/workflows/ci.yml)。

进度、验收证据和限制写回对应任务。签名、安装与升级按[发布流程](https://github.com/attackingjensen/paper-30min/blob/backlog/docs/guides/版本发布流程.md)另行验收。

## 共享项目资料

[任务、规格和决策](https://github.com/attackingjensen/paper-30min/tree/backlog)与[架构图](https://github.com/attackingjensen/paper-30min/tree/groma)各用一个独立分支，不合入 `main`。在主工作树根目录运行两个 CLI，其他工作树共用这份资料。首次克隆后按需挂载已有分支。

```bash
git fetch origin
git worktree add --track -b backlog ./backlog origin/backlog
backlog doc view doc-15 --plain
git worktree add --track -b groma ./groma origin/groma
groma plugin install
groma view --plain
```

若本地分支已存在，只需用 `git worktree add ./backlog backlog` 或 `git worktree add ./groma groma` 恢复缺失的挂载。不要重复初始化。

编辑前用 `git -C backlog pull --ff-only` 同步。Backlog 自动提交到本地，交付前核对 `git -C backlog status -sb` 和提交，再用 `git -C backlog push` 单独推送。GitHub Issues 保留外部反馈，确认执行后在 Backlog 建票并附来源。

Groma 同样单独拉取和推送。需要更新架构图时，先确认主工作树检出的源码版本，运行 `groma scanner check` 和 `groma scan`，用 `groma view --plain` 核对结果。检查 `git -C groma status -sb`，只在 `groma` 分支提交架构资料。两个分支均公开，不提交个人路径、凭据或原始运行产物。

确认产品行为变化时更新原规格。能力边界、依赖或引用变化时再改能力地图。已按规格完成的功能只需在任务里记录结果。
