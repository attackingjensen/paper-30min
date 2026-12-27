---
type: Guide
title: Paper30Min 架构图
---

# Paper30Min 架构图

本图对应[客户端源码 53a6503](https://github.com/attackingjensen/paper-30min/tree/53a6503bccbd2558450b16928fdc6579eb452c33/app)。从[系统索引](index.md)浏览全部记录，或选一项操作，按顺序查看参与模块。每个步骤都可以点进对应组件查看源码路径。

## 按读者操作查找

| 流程 | 重点 |
| --- | --- |
| [打开工程并阅读正文](flows/open-paper.md) | 工作台恢复页签后，阅读页如何读取指定版本并定位正文 |
| [从 arXiv 导入论文](flows/import-arxiv.md) | 如何锁定版本、保存来源快照并发布初始正文 |
| [确认上传并解析 PDF](flows/parse-pdf.md) | 确认请求如何往返窗口，何时才允许上传 |
| [预览并发布原文修正](flows/correct-paper.md) | 预览与提交如何分开，发布时怎样处理旧版译文和批注 |
| [翻译正文并单独停止](flows/translate-paper.md) | 如何调度翻译单元、保留完成项并停止后续请求 |
| [向 Agent 提问并停止回复](flows/ask-agent.md) | 如何把流式内容送回窗口，如何只停止选中的会话 |

## 运行边界

- [阅读与编辑窗口](systems/paper-30min/containers/paper-30min-app/container.md)管理页签、选区和草稿，通过 `window.desktop` 发出请求。[共享契约](groups/paper-30min-app-shared.md)在图中只登记一次，多个进程都使用它们。
- [Electron 主进程](systems/paper-30min/containers/electron-host/container.md)创建窗口、保护本机凭据并处理原生对话框。它通过消息端口与工程进程通信。
- [工程进程](systems/paper-30min/containers/project-runtime/container.md)协调单篇论文工程的文件和版本写入。翻译按工程和语言停止，Agent 按工程和会话停止。两者可以并行。
- [开发与验证工具](systems/paper-30min/containers/dev-tools/container.md)集中列出构建脚本、质量检查和测试样例，方便查验。它们由开发者或 CI 单独运行。

## 查阅

按[贡献指南](https://github.com/attackingjensen/paper-30min/blob/main/CONTRIBUTING.md#共享项目资料)挂载资料后，在业务仓库主工作树根目录运行命令。

```sh
groma view --plain
groma view translate-paper --plain
groma view app/src/main/translation/run.ts --plain
groma web --no-scan
```

## 扫描边界

TypeScript、React 和 JavaScript 扫描器识别 `app/` 中的源码和脚本。图中按实际调用补充了跨进程消息、外部服务和主要用户流程。部分 React 回调和动态调用仍需查看源码。组件中的相对源码链接按本地工作树布局解析，在线查阅请用上方固定版本的源码入口。

扫描器未给 [Electron 预加载脚本](https://github.com/attackingjensen/paper-30min/blob/53a6503bccbd2558450b16928fdc6579eb452c33/app/src/main/preload.cts) 和[窗口类型声明](https://github.com/attackingjensen/paper-30min/blob/53a6503bccbd2558450b16928fdc6579eb452c33/app/src/renderer/global.d.ts) 分配组件。图中用手工标注的[窗口预加载接口](systems/paper-30min/containers/paper-30min-app/components/desktop-bridge.md)说明这段通信。产品目标与验收记录见 [Backlog](https://github.com/attackingjensen/paper-30min/tree/backlog)。
