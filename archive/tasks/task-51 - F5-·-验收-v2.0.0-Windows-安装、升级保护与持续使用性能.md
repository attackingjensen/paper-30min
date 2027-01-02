---
id: TASK-51
title: F5 · 验收 v2.0.0 Windows 安装、升级保护与持续使用性能
status: To Do
assignee: []
created_date: '2027-01-01T13:34:37Z'
updated_date: '2027-01-02T05:54:22Z'
field_updated_at:
  content: '2027-01-02T05:54:22.887Z'
labels: []
milestone: m-6
dependencies:
  - TASK-46
  - TASK-48
  - TASK-49
  - TASK-50
references:
  - app/README.md
  - app/package.json
  - CONSTRAINTS.md
  - .github/workflows/ci.yml
  - CONTRIBUTING.md
documentation:
  - doc-9
  - doc-11
  - doc-12
  - doc-13
  - doc-17
  - doc-18
  - doc-19
decisions:
  - decision-1
  - decision-10
type: task
ordinal: 35000
workflow_history:
  - at: '2027-01-01T13:34:42Z'
    status: To Do
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在 E 双向对照、F 旧数据保护、真实服务和安装包就绪后，对一个明确的主干候选做最终验收，给出可发布或仍有阻塞的结论。签名与正式发布按各自授权办理。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 固定已合入 main 的完整提交号与安装包，核对版本、摘要、签名及对应 Electron CI，覆盖 C1–C9、环境跳过、质量例外有效期和已有缺陷回归。复核 F3 证据与最终版本差异，缺少必要签名或证据时明确阻塞。
- [ ] #2 在隔离 Windows 环境完成全新安装与从旧版升级，使用可还原样本核对旧书库与旧开发工程不变。格式 2 工程、个人配置、工作区、草稿和会话可按规格接续，记录安装版实际表现。
- [ ] #3 在安装版走查导入、原译文与 PDF 双向对照、暂停跟随、批注回链、双栏编辑、Agent 查证与授权写入、退出重开。按 doc-17 同机同样本复测冷暖启动、普通和长文、持续翻译与对话下的输入延迟、内存趋势、退出释放、空闲 CPU 与包体及磁盘占用。
- [ ] #4 记录样本、轮次、波动、复测结论、已知限制、发布说明草稿与阻塞项。开发运行目录和 CI 不能替代安装版。验收本身不授权合并、签名、打标签或发布，正式发布后才按 doc-19 登记发布记录。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
按 decision-11 暂停原 E/F 计划，归档保留记录，未按完成处理。后续按 doc-15 重新评估。
<!-- SECTION:NOTES:END -->
