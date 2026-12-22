# 贡献指南

当前开发 **v2**，目标版本为 `v2.0.0`。所有改动必须通过 PR 合入 `main`，包括文档、配置、紧急修复和发布收尾。禁止直接在主分支上修改、提交或推送。

## 从任务到验收

1. 按[项目约定](AGENTS.md)找到并认领 Beads 任务。确认要改变的行为、范围和验收条件。跨阶段工作按依赖拆分，已有任务沿用原票。
2. 改动前明确数据归属和接口边界。优先复用现有结构，在外部输入处校验。新增依赖时说明用途与替代方案。
3. 修复缺陷时先用失败用例复现，再验证修复。测试覆盖用户能观察到的结果。性能结论需给出相同环境、输入和测量方法下的前后数据。
4. 对照 `git diff` 和 `git diff --cached` 清理无关改动。检查边界情况、数据兼容性和回归风险。按事实核实评审意见，修复阻断项后复验。

## 分支策略

- `main`：保持可构建、通过自动化门禁的集成状态；正式稳定版由 Release/tag 及对应验收证据界定。
- 短分支：从最新 `main` 创建，按阶段或任务命名，建议使用 `feat/<主题>`、`fix/<主题>`、`docs/<主题>`、`refactor/<主题>`。
- PR：base 选择 `main`，范围保持聚焦，能够独立审查、验证和回退；不再把多个阶段累积到长期版本分支。
- 同一目标的补充修改推送到原 PR 分支。不要强推共享分支。

### 有写权限时

```bash
git fetch origin
git switch -c feat/my-change origin/main
# ... 修改并本地验证 ...
git push -u origin feat/my-change
```

然后在 GitHub 上创建 PR：base = `main`，compare = `feat/my-change`。

### 没有写权限时（fork 流程）

先 fork 仓库，再基于上游的 `main` 开发：

```bash
git remote add upstream https://github.com/attackingjensen/paper-30min.git
git fetch upstream
git switch -c feat/my-change upstream/main
git push -u origin feat/my-change   # origin 指向自己的 fork
```

创建跨 fork PR 时，base 选择上游仓库的 `main`。这条路径不需要仓库写权限。

## 代码与文档约定

- 新版在 `app/` 开发；旧 v1 Tauri 客户端源码已删除，历史实现经 git 历史与 Release/tag 追溯。
- 本地开放式工程：正文文件、相对路径清单与 Pi 会话为权威，不引入 SQLite。
- 文档默认中文；代码标识符与文件元数据保持自身格式。
- 当前任务与进度由 Beads 承接，配置见 [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md)；Linear 仅作历史参考，GitHub Issues 只承担外部问题记录。
- 不在仓库新增进度或审查流水账文档；审查结论、验证结果与未解决项写入对应 PR 和 Beads。
- 提交信息使用 `feat` / `fix` / `docs` / `test` / `ci` / `refactor` 前缀加中文简述，一个提交只做一件事。
- 不提交密钥、token、个人绝对路径或真实论文数据；`.local/`、`tmp/`、`test-results/` 等为本地目录，不进版本库。

## 自动化验证与合并

- PR 应通过 Electron CI：Linux quality 跑静态门禁、构建与并行非 Electron 测试；Windows electron 跑构建、定向 `win32` junction 非 Electron 回归与隐藏窗口串行 Electron 全套回归。若 CI 发现真实阻断，先修复并重新验证；对已确认的环境偶发失败可重跑并记录结果。
- 按[验证入口](app/README.md)选择相关检查。界面改动要在真实应用中操作并检查结果，命令行改动要实际运行命令。纯文档改动检查链接、命令和格式。
- PR 先写目标，再说明改动范围、实际执行的命令、结果和未验证项。合并前确认最新提交的检查通过，阻断意见已处理。人工评审按需发起。
- 合入 `main` 后，安装包、签名、升级与发布验收另按[版本交付约定](docs/release-workflow.md)执行。
