# 本地工程文件契约

工程格式版本与客户端版本独立。行为见[模块规格](spec/)，资源上限见[质量约束](../CONSTRAINTS.md)。

## 文件组织

首页从 PDF 或 arXiv 新建的工程使用格式 2。正文发布后，全文阅读器从 current 的 `document.json` 渲染正文，按受管登记经 `paper30min://project` 读取资产。原始 PDF 有独立的文件标签。新核拒绝 `formatVersion: 1`，两种格式不自动迁移或双写。

### formatVersion 2（新建工程）

```text
工程文件夹/
  paper30min.json               # 工程身份、名称、主论文身份与 current 指针
  paper/revisions/<revisionId>/ # 已发布受管正文：document.json、source-base.json、tombstones.json、changeset.json、assets/
  sources/<sourceSnapshotId>/   # 不可变来源快照与 snapshot.json（逐文件 SHA-256／大小／可选 MIME）
  .paper30min/revisions/<revisionId>/ # 元数据、核验、原生批注与译文
  .paper30min/cache/translation/ # 可重建翻译模型响应缓存（非译文权威；损坏降级重新请求，不含凭据）
  .paper30min/imports/          # 首次导入恢复记录
  .paper30min/staging/          # 尚未发布的受管候选
  .paper30min/update-candidates/<revisionId>/ # arXiv 更新候选：candidate.json、五棵树与 changeset/tombstones、assets/（发布重载同一字节）
  .paper30min/pdf-evidence/     # 主进程 PDF 来源读取证据（一次性消费）
  .paper30min/parsing/<parseBatchId>/ # PDF 云端任务 task.json
  notes/ memories/ tmp/         # 用户文档、记忆卡片、临时产物
  .pi/sessions/                 # Pi 原生 JSONL 会话
```

### formatVersion 1（旧工程）

```text
工程文件夹/
  paper30min.json       # 轻量清单：id、name、paper{id,path,sha256}
  text/paper.pdf        # 创建时复制的工程论文
  notes/ memories/ tmp/ .pi/sessions/
```

旧 `materials`、`map`、`explanations`、`translations` 字段保留原样，忽略且不再写入。旧批次的 `text/<batchId>/paper.md`、`.paper30min/parsing/<batchId>/run.json`、`mapping.json` 与 `text/candidates/` 保留原位，无读取、恢复或删除入口。

允许增加普通文件和目录，文件树直接从磁盘读取，不要求逐个登记。内部隐藏目录、隐藏临时文件与 `node_modules` 不展示。应用持续监听当前工程，文件树自动更新；也可手动刷新，窗口重新获得焦点时刷新。

## 身份、路径与提交语义

- 相对路径使用 `/`，不允许父级穿越、绝对路径、Windows 保留名称或指向工程外的符号链接。工程与主论文身份是持久化 UUID，不随路径变化；整体搬迁后按相对路径继续工作，机器配置不随工程搬迁。
- 工程论文不能替换。格式 1 中，改名／移动只操作文件，清单 `paper.path` 随路径更新，目标不能覆盖，清单保存失败时尝试回到原路径。外部改名／移动后缺失文件显示「找不到文件」。
- 格式 2 中，`paper.currentRevision` 是 revision ID 或 `null`；`null` 仅在存在有效首次导入记录时合法。
- 来源快照与已发布 revision 不可变。提交先完整落盘正文内容与 revision 元数据，再原子替换 current 指针；替换前复核清单字节、基线、旧／新 revision 与来源摘要。失败保留现场，旧 current 仍可读。受管写入按工程根在进程内串行；文件系统不提供面向任意外部写入的原子 compare-and-swap，不承诺任意跨进程竞态或断电场景的完整事务。
- 快照复用要求字节与来源谱系均一致（PDF：SHA-256＋本地／arXiv base ID 与固定版本；arXiv：abs/HTML 与全部已接受资产的完整摘要集合），否则新建 UUID 快照。SHA-256 不承担工程或 `paper.id` 身份。本地外部绝对路径不进入工程。
- project-core 不按字段名猜测或清洗凭据；来源模块必须在调用发布 API 前完成 Authorization、Cookie、签名 URL 等来源秘密的语义脱敏。

### 正文更新与重试

本地修正、来源合并、arXiv 更新和 PDF 重解析共用发布流程。应用先按已校验的正文和实际 changeset 继承核验记录与译文，再根据新译文重定位批注。核验或译文迁移失败会阻止发布。批注迁移失败时保留旧版批注，记录警告并继续发布，不按相似文本猜测位置。

替换 current 前，应用再次核对来源快照、基线和候选的内容与元数据。提交中断后，用户仍可修改旧版批注。同一候选重试时，应用把上次未发布的关联数据移入 `.paper30min/staging/`，再按最新记录重新迁移。基线已变化的候选不能发布。

## 创建、失败与搬迁（界面链路）

创建前可修改名称和保存位置。父目录必须已存在且可写，应用独占创建新目录，不覆盖同名目录。

从 PDF 新建时，应用把原件保存到 `sources/<sourceSnapshotId>/paper.pdf`，在首次导入记录中写入 `pdfSourceSnapshotId`。复制失败或在提交前取消时，只清理本次创建的目录。强制结束进程或断电可能留下未登记目录，应用不会自动删除。最近工程登记失败时，已建工程仍可通过「打开工程文件夹」重开。

正文尚未发布时，用户可以离线查看原页。上传前需要单独确认。取消上传后可用「继续导入」再次发起确认。解析中断后可用「恢复导入」继续原任务。正文发布后，「原始论文」显示正文，「原始 PDF」打开该正文对应的原件。

PDF 阅读位置及 Markdown 视图、位置保存在工程内 `.paper30min-reading.json`，按工程内路径恢复，不比较 PDF 哈希。文件移动依赖本地文件系统硬链接提供不覆盖保证，跨卷挂载点不支持。

## PDF 云端任务与解析快照

- `task.json` 保存 UUID 批次、父 PDF 快照、PDF 摘要、provider、固定模型与 endpoint、解析选项、`jobId`、阶段、响应摘要与候选 revision 身份；不保存 Token、代理、签名 URL 或原始错误正文（`errorDetail` 为去敏截断后的定位原文）。每个新任务先经调用方显式确认，首次 POST 前原子写入「提交中」；重开把未完成的准备／提交记录视为「提交结果不明」，必须人工关联任务号，不得自动重传。
- 原始 JSONL 只存在于主进程内存，经去敏与资源本地化后发布为解析快照（`kind: "pdf-parse"`：`snapshot.json`、`result.jsonl`、`facts.json`、`assets/`）；含密原始字节不写入工程。资源下载只允许当前 endpoint origin 与百度 HTTPS 资源域名，拒绝凭据、fragment、危险 scheme 与重定向；无法取得或无法证明安全的资源写成占位与 warning，未知字段不持久化，超预算拒绝且不发布快照。快照发布后不可变，转换与验证诊断不回写。
- 恢复直接复用已发布快照，不重复下载；发布后崩溃丢失关联时按批次找回快照并核对谱系与摘要。快照未发布时可从原 `jobId` 重下并核对摘要，不符即保留现场。查询超时和本机停止不冒充远端失败，恢复沿用原 endpoint、模型、解析选项与 PDF 摘要。
- [PDF 转换](spec/SPEC-pdf-import.md)读取 `result.jsonl`、`facts.json`。全部页面转换且整树验证通过才生成正文。首次发布的 `document.json` 与 `source-base.json` 一致。供应商页块 ID 只存为 `sourceAliases`（`page-N/bM`），不替代稳定节点 ID。
- 任务阶段由 `downloaded` 经 `converting` 到 `candidate-complete`；候选身份提交前持久化，崩溃恢复复用已发布候选只推进指针，残留清理后按同一身份重新转换。相同快照离线重新转换内容结构确定；warning 与转换器版本存于 revision 元数据 `pdfParse`。current 已存在时拒绝直写覆盖，更新必须走 document-core 合并路径。
- 无云端资产的视觉块可引用原页裁剪图：仅无旋转、CropBox 与 MediaBox 重合、未预处理且宽高比校验通过的页面产出区域裁剪，否则降为页级＋warning。裁剪图为内容寻址 PNG，随候选 revision 发布，不回写原始 PDF 或解析快照；云端资产存在时优先云端字节。公式块裁剪是可选区域证据，LaTeX／文本仍是权威。

## 文档树、合并与核验

- [文档树](spec/SPEC-document-core.md)按 `documentFormatVersion: 1` 持久化。节点 UUID 在论文内唯一。重开只读并验证，不重新分配 ID、分段或改写 revision。
- 合并候选发布后 current 是合并树，source-base 只含新来源树，后续轮次仍能识别保留的本地修正。冲突必须逐项显式解决；未解决冲突或 baseRevision 变化拒绝发布。提交失败后只有内容、来源、基线与元数据完全一致的同一候选可按原 revisionId 重试。
- 核验记录是 revision 关联的受管侧车 `verification.json`，不属于文档树或不可变正文。每条记录固定创建时的锚点、覆盖节点、内容摘要、PDF／解析快照、actor 与核验方式；用户记录显式确认，Agent 记录必须引用一次性消费的来源读取证据，不接受自述。发布新 current 前按实际 changeset 与 PDF 谱系继承：同 PDF 内容不变保持 `verified`，内容修正 `modified-unreviewed`，换 PDF 内容未变 `historical-source`，拆分／合并／删除 `removed`，新增节点不继承；继承保留原 `verifiedRevisionId`、来源与证据。文档级摘要只汇总状态，不打质量分。见[核验规格](spec/SPEC-pdf-import.md)。
- 直接调用 `coreCommit` 时，调用方须维护 tombstones 的累积与退役语义。
- [arXiv 更新候选](spec/SPEC-arxiv-import.md)由快照、基线与转换器版本确定身份。新版本必须更高。同版重取与离线转换也经三方合并，后者不联网。树、单资产与总资产上限分别为 64、32、512 MiB。发布重载用户确认的候选字节，复核基线、来源 base ID 和固定版本。PDF 回退后沿 `parentSourceSnapshotId` 查父 PDF 快照。谱系缺失或类型错误时拒绝更新。

## 批注与译文

以下路径相对于 `.paper30min/revisions/<revisionId>/`。

[原生高亮与批注](spec/SPEC-annotations-results.md)保存在 `annotations.json`，不修改 PDF 或 Markdown。文件缺失表示尚无记录，损坏或路径不安全时报错。写入前复核 current 与文件摘要。迁移在切换 current 前完成，目标已有不同记录时拒绝覆盖。失效批注保留原选区，编辑评论不清除失效原因。

[译文](spec/SPEC-translation.md)按语言存入 `translations/<language>/`，不修改正文或工程清单，不存凭据或机器配置。单元文件上限 2 MiB，单语言逻辑内容上限 64 MiB。

- `index.json` 是唯一读取入口，记录原文和译文版本、句级摘要与生成信息。`task.json` 只记录任务及缺口，pending 或 failed 不代表译文可用。
- `units/<unitId>.<generation>.json` 保存不可变单元与句级 atom 快照。先写入并校验整代文件，再在同目录原子替换索引。失败时旧索引仍可读，未引用文件不生效。离线重开只读已提交索引。读取时对照原文和 atom 推导 ready、gap、stale。过期译文与摘录按提交时快照还原。
- 论文标题保存为索引的 `paperTitle`，章节标题与 raw 纯文本保存为 `sections/<sectionId>.<generation>.json`，沿用原子发布规则。不为无标题章节生成标题。标题变化不使正文过期，迁移按 changeset 继承。

`.paper30min/cache/translation/<sha256>.json` 可整目录删除。键覆盖原句与 atom、节点身份、上下文、语言、供应商、模型及协议版本。只缓存完整合规且未超预算的响应，不含密钥或代理凭据。命中仍需校验。损坏或键不匹配时删除条目并重新请求，读写失败不影响已提交译文。

## PDF 阅读与来源信息

工程 PDF 只读。高亮与批注不写回 PDF，旧 `#annotation=` 链接和引用字典已退役。

`read_pdf` 每次读取当前 PDF 并独立渲染整页 PNG，不接受区域坐标或预期哈希参数。结果包含图像、路径、文档身份、文件版本、页码、总页数、尺寸（PDF 点单位）、实际缩放与来源信息；不提取文本层、不执行 OCR 或短句匹配，也不创建引用或修改 PDF。模型指出原文位置时使用真实文件路径和页码，不猜链接、坐标或引用 ID。历史 Pi 会话中旧版本生成的来源快照仍完整保留在 JSONL 内，界面仅在显示投影中隐藏。

## 记忆卡片

用户按需生成普通 `memories/*.md`，可编辑、改名和搬迁，无需登记。来源只写实际读取的路径与页码。见[记忆卡片定义](../CONCEPTS.md)。

## 本机配置

- `userData/preferences.json`：`defaultFolder` 与最多 20 个最近工程。默认目录只影响后续新建；不存在或不可写时要求重新选择。不随工程搬迁。
- `agent-settings.json`：模型与代理配置；API 密钥用 Electron `safeStorage` 加密，不进工程或会话。换机需重新配置。
- `parsing-settings.json`：百度解析配置，Token 同样加密、仅请求时解密；代理复用 Agent 选择。停止和查看任务状态不依赖凭据。
- 阅读提示词：默认提示词在 `app/skills/`，本机覆盖存 `userData/product-skills/`，保存按内容 SHA-256 检查冲突。每次调用把实际提示词与版本写入用户消息，历史重开不受后续修改影响。旧根目录 `skills/` 不在新版加载。

## Pi 会话

普通对话使用 Pi SDK 的 JSONL 持久化与原生自动上下文压缩，不另建聊天数据库。历史 `cwd` 可能保留原绝对路径，重开使用当前工程目录。分支建立新的原生会话文件；空会话在首次消息写入前不保证落盘。

运行、补充消息队列和输入草稿是临时状态。停止清空待执行补充消息，保留已收到回复与已完成文件修改；迟到事件不追加到会话，排队写入在提交前检查取消。退出取消运行，工程进程未及时结束时主进程等待落定后关闭（超时兜底强杀）；强制终止不保证保存未落盘的流式片段。工具调用、结果、改动与冲突数据保存在对应消息中，历史重开按 toolCallId 关联。

## Agent 文件与 Shell

read、write、edit 复用 Pi 原生工具，工程服务提供真实读写。读取限定工程内 UTF-8 文本（预算见 CONSTRAINTS B6），拒绝父目录、内部隐藏文件、符号链接及 PDF。已有文件必须先 read；edit/write 使用已读取基线，冲突返回基线、当前磁盘与拟写入内容，先重读再整合，不覆盖双方输入。新文件独占创建，已有文件走与界面保存相同的暂存、同步和替换流程；最后一次检查与替换之间仍存在文件系统竞态。

`text/`、`notes/` 等普通 Markdown 允许界面及 Agent 修正；`sources/`、`paper/`、任何 PDF、已登记工程论文及内部受管文件保持保护，来源模块经受限入口落地。

bash 在 Windows x64 上执行 PowerShell，默认超时 120 秒。每次 Shell 建立 kill-on-close 的 Windows Job Object，退出/取消时清理进程树。模型密钥不进子进程环境；输出在持久化前脱敏。Shell 按用户确认采用受信任主机执行，没有强制文件沙箱：模型指令禁止借 Shell 修改受保护文件，但恶意脚本仍具当前用户权限；越界、系统修改和上传／发布须有明确任务授权。

## Markdown 编辑与外部协作

UTF-8 Markdown 正文为权威（含 BOM），编辑预算见 B6。打开、阅读和切换视图不写正文。CodeMirror 仅应用用户编辑范围；未修改范围的换行风格、注释、空行和尾随空格保留，新输入换行沿用文档首个换行样式。阅读渲染不反向生成 Markdown，原始 HTML 按文本显示；公式 KaTeX 渲染，图片限工程内相对路径，工程外文件与符号链接图片不加载。

Ctrl+S 手动保存，停止输入约 600 毫秒后自动保存。各标签独立保留草稿和撤销记录；关闭脏标签、离开工程或退出需确认放弃，草稿不提供崩溃恢复。保存先检查 SHA-256 基线，再同目录暂存、同步、替换，替换前再次核对磁盘内容，失败不截断旧正文。

无本地修改时载入外部更新；双方修改时保留当前草稿并显示磁盘内容，禁止直接覆盖。删除／改名保留已打开标签内的文本并提示。
