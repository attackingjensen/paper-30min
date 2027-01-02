---
id: TASK-48
title: F2 · 从首页和最近工程安全拒绝旧格式，保留原始材料
status: To Do
assignee: []
created_date: '2027-01-01T13:34:15Z'
updated_date: '2027-01-02T05:54:11Z'
field_updated_at:
  content: '2027-01-02T05:54:11.800Z'
labels: []
milestone: m-6
dependencies:
  - TASK-47
references:
  - app/src/main/project-service.ts
  - app/src/main/project-core.ts
  - app/tests/desktop.spec.ts
  - app/tests/project-core-electron.spec.ts
documentation:
  - doc-2
  - doc-9
  - doc-12
  - doc-16
decisions:
  - decision-1
  - decision-6
  - decision-10
type: feature
ordinal: 32000
workflow_history:
  - at: '2027-01-01T13:34:20Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
核心读取已区分旧清单，工作台仍可读写旧开发工程。沿用现有 v1 书库提示，在 F1 保住格式 2 的正常回归后统一所有用户入口，避免误改旧目录。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 首页与最近工程均只检查用户所选目录，先检查路径和读取上限。有效清单数值 formatVersion 1 明确拒绝，不读取清单其余字段指向的文件。字符串 1、未知或缺版本、损坏、权限和不安全路径分别按实际问题报告。
- [ ] #2 仅安全的普通文件 database/library.sqlite 与普通目录 attachments 同时存在才识别 v1 书库。不打开数据库、不遍历附件，不把残缺目录误报为书库，不后台搜库。
- [ ] #3 拒绝前后目录内容不变，不新增最近记录、锁、恢复现场、后台任务、会话或网络调用。提示单独复用 PDF、Markdown 和图片，不批量迁移、清理旧数据或沿用旧坐标。新 PDF 上传仍须单独确认。
- [ ] #4 用隔离样本核对两个入口的拒绝结果、目录前后差异和零副作用。验证有效格式 2 工程照常打开、继续导入、恢复工作区及读写。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
按 decision-11 暂停原 E/F 计划，归档保留记录，未按完成处理。后续按 doc-15 重新评估。
<!-- SECTION:NOTES:END -->
