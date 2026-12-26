---
type: Guide
title: Paper30Min 架构图
---

# Paper30Min 架构图

从[系统索引](index.md)浏览扫描结果。[任务与规格](https://github.com/attackingjensen/paper-30min/tree/backlog)保存在独立的 Backlog 分支。

## 查阅

按[贡献指南](https://github.com/attackingjensen/paper-30min/blob/main/CONTRIBUTING.md#共享项目资料)挂载资料后，在业务仓库主工作树根目录运行命令。

```sh
groma view --plain
groma view app/src/main/project-watcher.ts --plain
```

## 扫描边界

首次扫描对应[客户端源码](https://github.com/attackingjensen/paper-30min/tree/747695cf6599f9033d6a6598c899350898a45d4a/app)。TypeScript、React 和 JavaScript 扫描器从 `app/` 中识别源码和脚本。自动识别的容器也包括 npm 命令，不能据此推断实际的进程边界。组件职责和业务流程尚未人工整理。

首次扫描未给 [Electron 预加载脚本](https://github.com/attackingjensen/paper-30min/blob/747695cf6599f9033d6a6598c899350898a45d4a/app/src/main/preload.cts) 和 [窗口类型声明](https://github.com/attackingjensen/paper-30min/blob/747695cf6599f9033d6a6598c899350898a45d4a/app/src/renderer/global.d.ts) 分配部件。核对跨进程调用时请直接查看这两个文件。部分 React 回调和 JavaScript 动态调用也需对照源码确认。
