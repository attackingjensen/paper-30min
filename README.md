# Paper30Min V3

V3 在 `v3` 分支独立开发。项目目前只有开发环境，没有应用代码。请先阅读 [AGENTS.md](AGENTS.md)。

## 在新目录恢复环境

安装 Git、Backlog.md 和 Groma CLI。初始化时使用 Backlog.md 2.0.6 和 Groma 1.0.0。

在目标目录的上一级执行以下命令。

```powershell
git clone --no-tags --single-branch --branch v3 https://github.com/attackingjensen/paper-30min.git paper-30min-v3
Set-Location paper-30min-v3
git remote set-branches --add origin 'v3-*'
git fetch origin
git worktree add --track -b v3-backlog ./backlog origin/v3-backlog
git worktree add --track -b v3-groma ./groma origin/v3-groma
groma plugin install
```

已有克隆缺少资料目录时，先用 `git worktree list` 和 `git branch -a` 核对分支。只挂载缺失的目录。若本地分支已存在，使用 `git worktree add ./backlog v3-backlog` 或 `git worktree add ./groma v3-groma`。

## 核对环境

在 V3 主目录运行以下命令。

```powershell
git worktree list
backlog task list --plain
groma plugin list
groma view --plain
```

确认 `backlog/` 指向 [v3-backlog](https://github.com/attackingjensen/paper-30min/tree/v3-backlog)，`groma/` 指向 [v3-groma](https://github.com/attackingjensen/paper-30min/tree/v3-groma)。Groma 应能找到 Backlog。加入应用源码前，架构图为空。

运行 `backlog browser` 可打开本地看板，默认端口为 `6422`。
