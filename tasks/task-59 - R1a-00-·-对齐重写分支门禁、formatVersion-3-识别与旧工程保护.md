---
id: TASK-59
title: R1a-00 · 对齐重写分支门禁、formatVersion 3 识别与旧工程保护
status: Done
assignee: []
created_date: '2027-01-02T06:47:10Z'
updated_date: '2027-01-02T13:06:17Z'
field_updated_at:
  status: '2027-01-02T13:06:17.809Z'
  content: '2027-01-02T13:06:17.809Z'
labels: []
milestone: m-7
dependencies: []
references:
  - CONSTRAINTS.md
  - app/src/main/project-core.ts
  - app/src/main/project-service.ts
  - app/src/renderer/App.tsx
documentation:
  - doc-15
  - doc-31
  - doc-32
  - doc-1
decisions:
  - decision-1
  - decision-5
  - decision-11
type: chore
ordinal: 28500
workflow_history:
  - at: '2027-01-02T06:47:11Z'
    status: To Do
  - at: '2027-01-02T12:24:15Z'
    from: To Do
    status: In Progress
  - at: '2027-01-02T12:44:20Z'
    from: In Progress
    status: Done
    checked: {ac: [1, 2, 3]}
  - at: '2027-01-02T12:58:40Z'
    from: Done
    status: In Progress
  - at: '2027-01-02T13:06:17Z'
    from: In Progress
    status: Done
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
重写分支若直接沿用旧版本链门禁、114 个既有测试和 formatVersion 2 清单，会在第一个 PR 就与 knip、floor-guard 及旧协议发生死锁。先在 rewrite/reading-core 建立清晰的工程格式边界与门禁基线，为后续单份正文阅读核心扫清障碍。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 在 rewrite/reading-core 分支通过 PR 对齐 CONSTRAINTS.md 与测试退场策略，移除旧版本链、候选发布、核验与逐单元翻译的阻断耦合，npm run check:fast 与架构检查通过。
- [x] #2 定义新版 paper30min.json 的 formatVersion: 3 清单契约，启动与打开时准确识别历史 formatVersion: 1/2 工程并进入只读保护，禁止就地覆盖或误改用户资料。
- [x] #3 确立新阅读核心单主线入口策略，不长期并行维护两套阅读器与两套项目核心。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Windows 本地 npm run check:full 通过，非桌面 286 项与 Electron 8 项均通过，零跳过。覆盖 v1/v2 最近项、手选目录、拒绝旧命令、同名新建、联接、来源写入与上传确认中途换清单。依赖审计 4 项低或中危，高危及严重 0。保留原 CI 配置并调整测试名后复验 Windows 筛选 6 项通过，check:fast、check:architecture（102 模块零违规）、format:check、分片脚本 4 项和 git diff --check 通过。validation finish task-59 已执行。

限制：当前桌面只显示论文身份、来源及设置，旧导入、正文、工作台编辑、会话和运行时基准已撤下。TASK-52 接入 arXiv，迁移留到 R5。未调用真实付费服务。提交 PR 时远端 CI 未完成。

PR #245 复核六项意见，补锁争用、暂存清理与列表刷新验证，清理旧基准。

PR #245 复审修复 8f47764 已推送。先复现联接及切换旧清单后遗留暂存、旧版徽标不刷新，修复后 Windows npm run check:full 通过（284 非桌面、8 Electron），format:check 通过。含同进程排队与子进程锁争用/退出释放、source 扫描排除。W29 登记退役旧工作台基准脚本与相应用例，移除 knip 入口和错位注释。等待最新 CI。

已核对 8f47764 的 Ubuntu、history 与 Windows 8 个分片共 10 项 CI 全部成功。锁定该提交合入，确认 GitHub MERGED 且 origin/main 包含该提交。已执行 validation merged task-59 245。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #245 已于 2027-01-02 合入 main，合并提交 c73bdda。完成 v3 清单、旧工程只读保护、单入口及门禁切换，六项复审意见已处理。新版导入与连续阅读由 TASK-52 接续，未发布客户端。
<!-- SECTION:FINAL_SUMMARY:END -->
