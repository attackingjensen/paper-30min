# Paper30Min v2

目标版本 `v2.0.0`。能力地图为 Backlog `doc-15`，规格包含已确认但可能尚未交付的行为。

1. 先核对 Backlog 任务和 `git status -sb`。只读调查不建票。任务、进度、验收证据和限制只在 Backlog 维护。
2. 业务仓库改动走 PR。禁止在 `main` 修改、提交或直推。续做沿用原 PR 分支，未授权不合并、不发布。
3. 改动前读[质量约束](CONSTRAINTS.md)和对应规格。用[客户端指南](app/README.md)验证实际行为。交付时按[贡献指南](CONTRIBUTING.md)记录证据和限制。

本仓库的 PR、评审和 CI 操作用本机 `gh`，不使用 GitHub 连接器，不擅自切换账号。

自定义验证产物只放在当前工作树的 `tmp/validation/<PR 代号>/`，按[生命周期](app/README.md#验证产物)登记和清理。禁止写入 `.local/`、`.git/` 或散放到源码目录。验证结束执行 `finish`，PR 合并后执行 `merged`，正式发布后执行 `released`。

真实模型验证先读 `backlog doc view doc-18 --plain` 和[本机授权说明](app/README.md#专项验证)。Windows 从用户级 `PAPER30MIN_REAL_PROFILE` 定位 `validation-scope.md`。已有授权范围内可按需调用，无需逐次询问。禁止从历史产物提取密钥，禁止把凭据写入 Git、聊天或日志。

并行工作隔离写入范围，负责人复核全部差异。沿用用户默认模型配置，不另建覆盖文件。

<!-- nexuskit:backlog:start -->

## 共享 Backlog

所有工作树均在主工作树根目录（`git worktree list --porcelain` 首行的路径）执行 `backlog` 和 `groma` 命令。`backlog/` 和 `groma/` 分别检出同名孤儿分支，缺失时按[贡献指南](CONTRIBUTING.md#共享项目资料)恢复，不要重新初始化或加入业务分支。Backlog 自动提交到本地，资料分支各自推送。业务代码在当前工作树调查、修改和验证。

- 接手任务用 `backlog task <ID> --plain`，读取关联 Spec 与适用的有效 Decision，沿替代关系查到现行版本。记录通过 CLI 更新。
- 创建或拆分任务时读 `backlog agent-instructions task-creation`。多阶段项目用 Milestone，只细拆当前阶段。按可独立验证的完整交付目标纵向拆分，不限定 PR 数量。只剩工程步骤就停止拆分。仅真实阻塞设依赖。
- 批量拆票先展示交付目标和依赖供用户审核。已确认的直接写入。具体实施与验证由执行阶段安排。
- 按需用 `groma view <ID或路径> --plain` 查阅架构，以当前工作树源码为准。可在检查点批量追加实际修改路径。仅在明确要求时整理架构图。

<!-- nexuskit:backlog:end -->
