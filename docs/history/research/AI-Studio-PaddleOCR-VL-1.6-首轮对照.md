---
id: doc-21
title: AI Studio PaddleOCR-VL-1.6 首轮对照
created_date: '2026-12-26T04:38:20Z'
labels:
  - history
  - research
---
> 历史资料，仅适用于当时的版本和样本。[原文](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/research/2026-10-06-aistudio-pilot.md)

2026-10-06，本机 4 篇公开论文、49 页已完成真实提交、查询及原始 JSONL 下载。同一 PDF 与 U1 的 Docling 2.126.0 / FAST 基线对照。**当前不能判定 U2 通过，也未进入客户端功能开发**：复杂表格出现结构性错误，其他质量与边界检查尚未齐备。

本文记录首轮 5 页抽查。随后用户要求多个 `gpt-6-luna high` 全页核对，已完成全部 49 页，新增确认表格标签、附录条件/符号与语义格式问题；最新覆盖和结论见 [全量复核](https://github.com/attackingjensen/paper-30min/blob/527dc6b723078fb7dd02ffa836ff18767a48a972/docs/research/2026-10-06-aistudio-full-audit.md)。不应继续将本文的抽查结果理解为只有一处错误。

## 接口与原始证据

- 接口：`https://paddleocr.aistudio-app.com/api/v2/ocr/jobs`，用户提供登录后的官方示例；模型请求值为 `PaddleOCR-VL-1.6`，不能据此证明服务端实际版本。
- 三个请求参数均关闭：`useDocOrientationClassify`、`useDocUnwarping`、`useChartRecognition`。响应中 `use_doc_preprocessor=false`、`use_layout_detection=true`、`merge_layout_blocks=true`。
- 每篇上传一次，无重新提交；共 49 页。PDF SHA-256 与 U1 保存的身份值核对，原始 JSONL、任务与摘要保留在本机 `tmp/aistudio-pilot-20261006/<论文>/`；未将 Token、图片临时链接或完整原始结果提交入库。
- 百度智能云与 AI Studio 是不同入口；本轮不沿用之前的智能云页价、免费测试额度、凭据组合或返回结构。当前 AI Studio [配额说明](https://ai.baidu.com/ai-doc/AISTUDIO/Xmjclapam) 为每用户、每模型每天 20,000 页，超额 429。

| 论文                  | 页数 | JSONL / 页面     | 本地解析耗时 | 云端提交至取回耗时 |
| --------------------- | ---- | ---------------- | ------------ | ------------------ |
| Adam `1412.6980`      | 15   | 已取回全部 15 页 | 44.69 秒     | 41.81 秒           |
| 知识蒸馏 `1503.02531` | 9    | 已取回全部 9 页  | 87.53 秒     | 25.07 秒           |
| ResNet `1512.03385`   | 12   | 已取回全部 12 页 | 71.72 秒     | 41.89 秒           |
| XGBoost `1603.02754`  | 13   | 已取回全部 13 页 | 52.60 秒     | 42.05 秒           |

耗时口径不同：本地包含进程与模型加载；云端包含提交后人工准备工具、延后启动轮询、排队和下载。部分远端进度的 startTime / endTime 相同，原因未验证。**不能用本表宣称服务速度优于本地，或将远端相同时间当作零耗时推理。**

## 已观察到的能力

真实结果包含 `prunedResult.parsing_res_list`：块类别、文本/HTML/LaTeX、`block_bbox=[x1,y1,x2,y2]`、阅读顺序和分组；页尺寸在 `width/height`。公式编号、标题、图表、脚注和参考文献分别返回。Markdown 并不是唯一可用结果。

全部 49 页已生成原 PDF 叠加图，自动尺寸/越界检查没有拒绝区域；这只证明候选框可生成。人工抽查：知识蒸馏第 1、5 页，Adam 第 4 页，ResNet 第 1、5 页。所查标题、段落、公式、表格和图形框落在原 PDF 对应区域，尚未逐块验证全组坐标，也未检验扫描、旋转、CropBox 和跨页表格。

知识蒸馏第 5 页简单表格的 Baseline、10xEnsemble、Distilled Single model 三行，帧准确率 `58.9% / 61.1% / 60.8%` 与 WER `10.9% / 10.7% / 10.7%` 与原 PDF 一致。Adam 第 4 页抽查的主要收敛界公式保留 LaTeX 与对应矩形，未逐式校验全篇。ResNet 第 1 页正文的 `block_order` 从左栏跨到右栏，图表与标题另有记录；该样本未见系统性左右栏混排。

## 阻止进入完整开发的发现

### ResNet 第 5 页 Table 1：复杂表格被拆成多余列

原 PDF 为 7 列：layer name、output size、18-layer、34-layer、50-layer、101-layer、152-layer。AI Studio 返回 HTML 把 `152-layer` 表头设为 `colspan="3"`，其数据行总宽度扩展至 9 列。

例如原 PDF 的 conv3_x / 152-layer 为一组 `[1×1,128; 3×3,128; 1×1,512] ×8`。结果在多余列中复制同组结构并写入 `×4`，又把 `x8` 放到独立单元格。conv4_x / 152-layer 的 `×36` 也被拆到独立列。这不仅是排版差异：按表头解析会让结构和重复次数关联错误，可能误导后续建图或问答。

同页 Table 2 的 `27.94 / 27.88 / 28.54 / 25.03` 简单数字表正常。Docling 基线的同一复杂表也有拆列、括号与倍数分散，不能把 Docling 当作真值，也不能声称云端在此全面退化；应以原 PDF 为判断依据。

### 来源适配需要保留分组多框及核实页序

知识蒸馏首页作者信息被合并到一个非空文本块，同 `group_id` 的后续块有空文本和各自坐标。把合并内容只绑定第一框会产生错误出处；来源应保留同组多个区域，细粒度字符绑定仍待验证。

JSONL 按批返回，每批有 `layoutParsingResults`，初测没有绝对 `page_index`；工具以官方示例顺序分配页码并标记 `jsonl-order`。页面完整数量不等于页序正确，需要逐页内容锚点或独立来源验证，不能直接作为产品可信页码。

## 结论与下一步

API 和内容坐标链路具备继续试验的条件；目前 **不满足复杂表格验收，U2 未通过**。不能先接入产品再把损坏 HTML 当完整成功。

后续可核对供应商支持的表格参数，做针对性重测；或明确设计复杂表格保留原始图像、结构化内容降级的行为，再评估是否满足阅读契约。参数试验不能暗中改写结果，视觉降级也不能冒充无损表格解析。确定路线后还须补全逐页锚点、公式/附录、扫描和几何专项；U3 的来源验证、离线资源、安全替换和历史引用兼容均尚未开发。
