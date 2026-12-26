# Paper30Min

## 当前开发版本 v2

目标版本为 `v2.0.0`。新版以论文正文为中心，围绕原文、译文、批注和阅读成果组织工作区。产品范围见[能力地图](https://github.com/attackingjensen/paper-30min/blob/backlog/docs/spec/能力地图.md)，其中包含尚未交付的目标。

开发入口见[桌面客户端](app/README.md)、[项目约定](AGENTS.md)和[贡献指南](CONTRIBUTING.md)。任务、规格与决策见 [Backlog.md](https://github.com/attackingjensen/paper-30min/tree/backlog)，架构图见 [Groma.md](https://github.com/attackingjensen/paper-30min/tree/groma)。

## 已发布版本 v1.4.0

以下介绍和安装说明适用于旧版 Windows 客户端。v2 的开发进度与正式发布分开记录。

论文精读专精 agent harness：用大模型把一篇完整论文压缩成约 30 分钟可读完的形态——先拿到一屏阅读地图，再定向深挖你关心的章节，最后让复述稿把全篇讲清楚。

### 下载安装（Windows）

从 [GitHub Releases](https://github.com/attackingjensen/paper-30min/releases) 下载最新的 `Paper30Min_x.x.x_x64-setup.exe`，双击安装即可（免管理员权限）。主程序安装包不内置本地解析组件；在「设置 → 服务」选择本地解析或百度 AI Studio 云端解析。本地解析需按需安装组件，已有可用组件的升级用户无需重新下载；云端解析需填写自己的凭据并确认上传与费用。

旧版说明对应 [v1.4.0](https://github.com/attackingjensen/paper-30min/releases/tag/v1.4.0)。可选本地解析组件见 [Beta.1 发布页](https://github.com/attackingjensen/paper-30min/releases/tag/v1.2.0-beta.1)；组件 ZIP 不是主程序安装包。验收情况见 [v1.4.0 发布说明](https://github.com/attackingjensen/paper-30min/blob/backlog/docs/history/releases/Paper30Min-v1.4.0.md)。

首次启动书库内置一份「使用说明」。使用前打开右上角「设置」，填入任意 **OpenAI 兼容** 的大模型接口并「连接测试」：

| 提供商             | Base URL                                                                                                                | 模型示例         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- | ---------------- |
| DeepSeek           | `https://api.deepseek.com/v1`                                                                                           | `deepseek-chat`  |
| OpenAI             | `https://api.openai.com/v1`                                                                                             | `gpt-4o-mini`    |
| Moonshot           | `https://api.moonshot.cn/v1`                                                                                            | `moonshot-v1-8k` |
| 阿里云百炼（通义） | `https://dashscope.aliyuncs.com/compatible-mode/v1`（直接填裸域名 `https://dashscope.aliyuncs.com` 也可以，会自动改写） | `qwen-max`       |
| Ollama（本地）     | `http://127.0.0.1:11434/v1`                                                                                             | `qwen2.5:14b`    |

配置解析服务后，导入论文（本地 PDF / arXiv 编号 / 示例论文），解析与视觉资源准备会自动在后台完成，点「开始建图」即可开始精读。云端结果发布后可离线阅读原文与来源资源；更改默认解析服务不改写已有论文，需主动重新解析。

### 阅读协议

- **建图**：一次建图生成一屏阅读地图（问题、方法、贡献、关键证据位置、术语表）+ 全部章节薄摘要；导入后解析与预渲染自动排队，建图一键直达；
- **深挖**：对单个章节按需发起细致分析，模型可用只读工具越过本节取证，取证轨迹随任务可查；
- **复述稿**：综合阶段把全篇按「问题 → 方法 → 证据 → 边界」重讲一遍，未深挖的部分明确标注；
- **出处定位**：产物中的论断都带出处指针，点击跳到原文块、节页图表或 PDF 页；
- **提问**：@节绑定提问、原文选中片段提问、全文提问三形态共用一条会话流；
- **阅读积累**：手动「已读完」标记驱动进度、连续打卡统计、阅读位置跨会话恢复；任务中心统一管理解析/建图/深挖/下载任务，支持取消与重试。

### 技能库

精读各阶段的提示词都是可调整的「技能」：

- `skills/` 顶层是新阅读协议的技能库（四段协议提示词 `map-l2` / `map-l1` / `deep-dive` / `synthesize` + 章节关注点数据 `section-focus.json`），Windows 客户端使用；
- `skills/legacy/` 保留旧五技能，供 Windows 客户端的旧精读路径和存量技能覆盖使用；
- 应用「设置 → 技能库」可在线编辑、恢复默认、导入 `.md` 技能文件覆盖。

### 数据与隐私

- Windows 客户端的书库（论文、PDF、精读产物、问答、设置）保存在本机数据目录；
- 选择百度云端解析并确认上传与费用后，论文 PDF 会发送给百度 AI Studio。建图 / 深挖 / 提问时，相关论文内容会发送给你配置的模型 API；
- API Key 只保存在本机设置表，不进入任何导出文件；
- 支持整库 JSON 导出/导入备份迁移（按论文 id 合并）。

### 平台与限制

- 当前仅 Windows 10/11 x64；Linux / macOS 暂未适配（卡在文档解析侧车的平台构建）；
- 普通任务列表为会话内记录；云端解析的已受理任务另有本机持久记录，重启后可恢复查询与取回，重新付费提交需再次确认；
- 云端同步服务与 Android 阅读伴侣在路线图中，本版未包含。
