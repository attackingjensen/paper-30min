# Paper30Min v2 核心概念

行为见[模块规格](docs/spec/)，存储见[工程格式](docs/project-format.md)，旧格式边界见[退役规格](docs/spec/SPEC-legacy-projects.md)。

## 工程与文档

### 工程与工程论文

可直接编辑和搬迁的本地文件夹，围绕创建时的固定论文组织正文、成果与会话。工程论文身份保持固定，不能被替换；外部原文件不构成运行依赖。

### 工程清单

`paper30min.json`。`formatVersion: 2`（新核）以 current 指针选择正文；`formatVersion: 1`（界面过渡形态）保存论文身份与相对路径。两者不自动迁移。默认工程文件夹与最近工程是本机偏好，不随工程搬迁。

### 来源快照（source snapshot）

不可变的原始来源字节与逐文件摘要登记（`sources/<sourceSnapshotId>/`）。PDF、arXiv HTML、去敏解析结果各成一类快照；同字节同谱系复用，异字节新建，不原地更新。

### revision 与 current

revision 是一次发布的正文及其来源基线、变更记录与资产。current 是工程清单中指向当前阅读版本的指针。

### 文档树（documentFormatVersion 1）

Section／Unit／Sentence／Atom／Block 的类型化树，节点使用论文内唯一 UUID。`document.json` 是当前正文，`source-base.json` 是来源基线；重开不重新分配 ID、不重新分段。

### 锚点与选区

指向文档树稳定节点的结构化位置；精确选区按 UTF-16 code unit 保存连续 ranges，内联 atom 占一个逻辑位置。不凭重复 quote 或相似文本自动重锚。

### changeset 与 tombstone

按稳定 ID 记录 retained／moved／changed／removed／added（合并阶段另有 conflicted）；tombstone 累积保存退役节点的最后出现与原因，退役 ID 不得复用。

### 三方合并候选

以旧 source-base、current 与新来源 candidate 做单元级合并的待发布 revision。冲突必须逐项显式选择 current 或 candidate；未解决冲突或基线变化拒绝发布。

## 导入与核验

### arXiv 固定版本

无版本输入在导入开始时解析为确定的 `vN`，之后全部请求保持该版本；显式版本绝不静默改用其他版本。

### PDF 回退交接

arXiv HTML 不可用时，经用户显式确认把固定版本身份交接给 PDF 导入；交接不携带 URL、不自动下载 PDF、不产生云端费用。

### 云端解析与解析快照

用户主动确认上传后由所配置服务（当前为百度 AI Studio）解析 PDF；原始响应经去敏与资源本地化后发布为不可变解析快照。含密原始字节不写入工程。提交结果不明时不得自动重传。

### 原页裁剪图

无云端资产的视觉块从原 PDF 校准区域渲染的内容寻址 PNG，随候选 revision 发布，不回写快照；公式块的裁剪是可选区域证据，LaTeX／文本仍是权威。

### 核验记录（verification）

revision 关联的受管侧车，记录用户显式确认或 Agent 凭来源读取证据建立的"已对照原文"标记。发布新 current 时按实际 changeset 与 PDF 谱系继承：verified／modified-unreviewed／historical-source／removed。页码不代表精确选区。

### 来源读取证据

主进程在 `read_pdf` 真实渲染时签发的受管记录，绑定 PDF 快照、页、session／task 与内容摘要，一次性消费；Agent 核验必须引用证据，不接受自述。

## 阅读与积累

### 全文阅读器

按当前文档树展示正文与译文，选区可用于高亮、批注和提问。见[阅读器规格](docs/spec/SPEC-reader.md)。

### 原生批注与成果卡片

高亮与批注是独立保存的选区记录。成果卡片由 Markdown 中的锚点链接派生，删除链接不删除原生记录。见[批注与成果规格](docs/spec/SPEC-annotations-results.md)。

### 记忆卡片

用户按需指定值得保留的原文或讨论，经整理得到的可编辑 `memories/*.md`。保留解释、适用条件、疑问与真实来源；不自动生成，不承担复习调度。

### 阅读提示词

用户可编辑的阅读任务提示词（`app/skills/`，本机覆盖）。作用于明确发起的任务，不控制仓库开发流程。

### 阅读位置

从哪个视图、章节或 PDF 页继续阅读；保存在工程内，随搬迁恢复。位置不表示阅读进度百分比。

## 尚未实现的方向

- **本地基础解析／可选解析能力**：带文本层论文的本地解析，及按需安装的扫描页 OCR、高精表格扩展（[ADR-0001](docs/adr/0001-local-first-reading.md)、[ADR-0006](docs/adr/0006-optional-cloud-parsing.md)）。
- **云端同步与移动阅读**：跨设备接续阅读是既定方向（见 [ADR-0005](docs/adr/0005-product-positioning-boundaries.md)）；移动书架／阅读副本的历史契约见 [#25](https://github.com/attackingjensen/paper-30min/issues/25)、[#26](https://github.com/attackingjensen/paper-30min/issues/26)。
