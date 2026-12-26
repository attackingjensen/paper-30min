# Paper30Min V3

V3 独立定义功能、规格和架构。只使用本项目的任务和决策。不要从 V2 导入资料、应用代码或本地数据。当前阶段只搭建开发环境，创建 Flutter 应用需另行确认。

## 开始工作

1. 运行 `git status -sb` 和 `git worktree list --porcelain`。首行给出本次克隆的主目录。
2. 确认主目录下的 `backlog/` 检出 `v3-backlog`，`groma/` 检出 `v3-groma`。缺失时按 [README](README.md) 恢复。分支不符时先核实所在克隆，禁止重新初始化或覆盖已有目录。
3. 只在该主目录运行 `backlog` 和 `groma`。业务文件在当前工作树中修改和验证。

## 任务和架构

- 先运行 `backlog task list --plain`。接手任务时用 `backlog task <ID> --plain` 查看验收条件和关联资料。只读调查无需建票。
- 建票前读 `backlog agent-instructions task-creation`。批量拆票前先确认交付目标和依赖。通过 CLI 记录进度、验证证据和未验证项。
- 用 `groma view --plain` 查看架构，按需用 `groma view <ID或路径> --plain` 查找组件。以当前工作树源码为准。只在明确要求时整理架构图。

## 提交与交付

- 从最新的 `origin/v3` 创建 `v3-feat/<主题>` 分支。业务改动通过 PR 合入，明确指定 `--base v3`。不要向 `main` 提交。未经授权不合并、不发布。
- 修改资料前在对应工作树执行 `git pull --ff-only`。Backlog 自动提交到本地，Groma 变更需检查后单独提交。分别核对提交和状态，按交付范围推送对应资料分支。
- 不把资料工作树、凭据、个人路径或运行产物加入业务提交。提交前检查差异，实跑受影响的命令或应用流程。
