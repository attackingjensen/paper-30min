---
id: doc-25
title: Paper30Min v1.2.0
created_date: '2026-12-26T04:38:35Z'
updated_date: '2026-12-26T04:40:08Z'
labels:
  - history
  - releases
---
> 历史资料，仅适用于当时的版本和样本。[原文](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/releases/v1.2.0.md)

这是 Windows 正式版。主程序从 Beta.2 升为 `1.2.0`；解析组件继续使用 [Beta.1 组件](https://github.com/attackingjensen/paper-30min/releases/tag/v1.2.0-beta.1)。

## 从 v1.1.0 升级

下载并运行 `Paper30Min_1.2.0_x64-setup.exe` 手动升级。v1.1.0 没有应用内更新器，不能从旧版的「关于」页直接升级。安装器沿用原安装目录，首次启动尝试迁移并复用旧版已安装的解析组件；已有可用组件的用户无需重新下载。升级前请等待当前任务结束，并备份重要书库。

## 主要变化

- 主程序安装包不再内置 Docling；需要本地解析时，可在「设置 → 服务 → 解析模型」中按需安装组件，也可选择本地 ZIP。未安装组件时仍可查看 PDF 和已有阅读内容。
- 设置页整合服务、网络代理、技能库和关于。网络代理页目前只有界面，更新器使用系统代理。
- 建图失败后可从已校验的章节产物续跑；新地图仅覆盖摘要和正文，原文中的参考文献、附录和致谢仍保留。
- 关于页加入主程序更新入口，后续版本可通过签名清单检查更新。
- 翻译默认关闭受支持模型的思考模式，任务中心显示等待、接收与完成耗时。云电脑 Beta.2 安装版的两条翻译任务首字响应分别为 0.5 s 和 0.7 s，总耗时分别为 7.3 s 和 27.6 s。

## 修复的问题

- 修复更新安装与任务、组件操作的准入竞态（[#93](https://github.com/attackingjensen/paper-30min/issues/93)）。
- 修复组件下载停流时缺少超时和取消响应（[#94](https://github.com/attackingjensen/paper-30min/issues/94)）。
- 发布清单核对安装包字节签名、签名文件名和版本（[#95](https://github.com/attackingjensen/paper-30min/issues/95)）。
- 修复建图完整覆盖失败后重试丢失确认及提前显示完成（[#96](https://github.com/attackingjensen/paper-30min/issues/96)）。

## 下载文件

| 文件                                 | 用途                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------- |
| `Paper30Min_1.2.0_x64-setup.exe`     | Windows 主程序安装包；首次安装或从 v1.1.0、Beta 手动升级。不包含解析组件。 |
| `Paper30Min_1.2.0_x64-setup.exe.sig` | 更新器核验主程序的签名；普通用户无需手动打开。                             |
| `latest.json`                        | 稳定版应用内更新清单；普通用户无需手动下载。                               |

解析组件继续使用 [Beta.1 组件 ZIP](https://github.com/attackingjensen/paper-30min/releases/tag/v1.2.0-beta.1)。已安装且可用的组件无需重装；新安装用户也可以从设置中下载。该 ZIP 不是主程序安装包。

主程序安装包 SHA-256：`A8DD9AD7BBC6EFD095D257E44288DCE79C27CC1EBC91428B5EB59F539D4B802A`。构建签名及发布清单已在本机复验。GitHub CI 因账户问题未运行。更新检查及下载尚无超时保护，见 [#97](https://github.com/attackingjensen/paper-30min/issues/97)。

Beta 已在云电脑完成下载、安装、旧侧车识别和翻译体验验证。默认/自选路径升级矩阵、应用内签名更新、组件安装/卸载及旧书库副本尚未完成完整安装版走查。
