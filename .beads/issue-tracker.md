# Beads 任务管理

新增和已迁移任务只在 Backlog 维护。下列旧票保留原始状态供追溯，不在 Beads 认领或更新。

| Beads | Backlog | 内容 |
| --- | --- | --- |
| paper-30min-d5a | TASK-1 | 形式化验证评估 |
| paper-30min-pfh | TASK-2 | 阅读页精简与独立原文修正页 |
| paper-30min-njx | TASK-3 | 翻译通知优化 |

以下为迁移前的工作约定，仅供查阅旧任务时参考。

## 开始与交接

运行 `bd prime` 查看认领步骤。先核对已有任务，避免重复建票。跨阶段维护任务使用版本标签，不强加阶段标签。以下命令以第六阶段为例，依赖命令中的变量替换为实际票号。

```bash
bd list --type=epic -l v2.0.0
bd create "任务名" --parent=paper-30min-bft -l v2.0.0,phase6 --acceptance="可观察的结果"
bd dep add "$TASK" "$PREREQUISITE"
bd dep add "$NEW" "$SOURCE" -t discovered-from
bd dep cycles
bd lint
```

暂停时用 `bd update <id> --append-notes="进展、阻塞、下一步"` 交接。验收通过后用 `bd close <id> --reason="改动、命令与结果、提交或 PR"` 关闭。保留历史票，纠错用替代关系或调整归属。

## 阶段和依赖

- 沿用 `v2.0.0 Phase 6 批注与成果` 这样的阶段标题和 `v2.0.0,phase6` 标签。子票沿用阶段标签。只有一层父子关系，版本不建根 epic。独立维护轮次本身就是工作单元。
- 仅用 `blocks` 表达必要先后。同阶段任务之间可相互指定前置关系，但不得成环或添加可推导的边。跨阶段依赖连到阶段之间，禁止任务与阶段交叉阻塞。
- 有实际验收动作才建检查点。检查点依赖本阶段的任务，不作为其他工作的前置条件。对照契约审查完整差异和验证结果，记录阻断项及复验结果。
- 分范围审查可建同级审查票。确认需要修复时建独立票，不挂父子关系，用 `discovered-from` 关联检查点或指定来源。子票全部关闭且审查发现都有去向后再关闭阶段，禁止强关。
