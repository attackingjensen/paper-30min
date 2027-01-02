---
id: TASK-50
title: F4 · 从指定提交构建可独立运行的 Windows 安装包
status: To Do
assignee: []
created_date: '2027-01-01T13:34:32Z'
updated_date: '2027-01-02T05:54:19Z'
field_updated_at:
  content: '2027-01-02T05:54:19.257Z'
labels: []
milestone: m-6
dependencies: []
references:
  - app/package.json
  - app/README.md
  - app/scripts/build-worker.mjs
  - CONTRIBUTING.md
documentation:
  - doc-13
  - doc-16
  - doc-17
  - doc-19
decisions:
  - decision-1
  - decision-10
type: task
ordinal: 34000
workflow_history:
  - at: '2027-01-01T13:34:33Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有生产构建生成开发运行目录。正式验收需要一份能在无开发环境的 Windows 上安装、独立启动并追溯到源提交的候选包。本项可使用本地未签名候选验证打包，正式签名与发布另行授权。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 从明确提交和锁定依赖可重复构建 Windows 候选安装包，记录版本、完整提交号、构建命令、产物名称、大小、摘要和实际签名状态。测试包与正式发布产物可区分。
- [ ] #2 在隔离 Windows 环境验证安装后可独立启动，无需源码目录、开发服务器或本机开发依赖。实际打开格式 2 工程，核对正文、公式、PDF、笔记及后台工程进程可用。
- [ ] #3 安装包不携带本机配置、凭据、私人文件、测试工程或验证产物。程序更新与用户工程、个人配置的存放位置明确，能核对打包依赖和必要许可。
- [ ] #4 记录可复现构建与安装检查入口、现有限制及后续签名条件。无需借用真实凭据即可验证本地打包，不上传安装包、不签名或发布。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
按 decision-11 暂停原 E/F 计划，归档保留记录，未按完成处理。后续按 doc-15 重新评估。
<!-- SECTION:NOTES:END -->
