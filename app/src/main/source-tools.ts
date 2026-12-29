import { defineTool } from "@earendil-works/pi-coding-agent";
import Type from "typebox";
import type { SourceSnapshotRecord } from "../shared/contracts.js";
import type { SourceReadReport } from "../shared/source-evidence.js";
import { arxivReferenceOf } from "./arxiv/lineage.js";
import { readSourceSnapshotFile } from "./project-core.js";
import { inspectRasterImage } from "./raster-image.js";
import { redact } from "./agent-tools.js";
import { requireSourceTask, sourceReadFailure, type CurrentSourceTask, type SourceToolResult } from "./source-task.js";

function fixedArxivVersion(snapshot: SourceSnapshotRecord) {
  const reference = arxivReferenceOf(snapshot);
  if (snapshot.kind !== "arxiv" || !reference) throw new Error("本轮固定来源没有可用的 arXiv HTML。");
  return reference.canonicalId;
}

function originalAsset(snapshot: SourceSnapshotRecord, requested: string) {
  if (requested.startsWith("assets/") && snapshot.files.some((file) => file.path === requested)) return requested;
  if (typeof snapshot.htmlUrl !== "string" || !snapshot.assets || typeof snapshot.assets !== "object")
    throw new Error("原始资产没有可复查的 HTML 来源登记。");
  const url = new URL(requested, snapshot.htmlUrl).href;
  for (const value of Object.values(snapshot.assets)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const mapping = value as Record<string, unknown>;
    const file = snapshot.files.find((item) => item.path === mapping.path);
    if (
      mapping.originalUrl === url &&
      file?.path.startsWith("assets/") &&
      file.sha256 === mapping.sha256 &&
      file.size === mapping.size
    )
      return file.path;
  }
  throw new Error("本轮固定快照没有登记此原始资产，不能用图注、网页或当前正文图片替代。");
}

function splitSurrogate(text: string, offset: number) {
  return (
    offset > 0 &&
    offset < text.length &&
    /[\ud800-\udbff]/.test(text[offset - 1]) &&
    /[\udc00-\udfff]/.test(text[offset])
  );
}

export function createSourceTools(current: CurrentSourceTask, vision: boolean, secrets: string[]) {
  return [
    defineTool({
      name: "read_source_html",
      label: "查阅固定 HTML 来源",
      description:
        "读取本轮当前正文所绑定的固定版本 arXiv 原始 HTML 文字/标记。用于逐字引文、数字、公式的原始表示。默认 document.html，也可查 abs.html。可用 find 原样搜索正文的 sourceAliases（原始 HTML 元素 ID）或已知字串，从 offset 起查找；返回实际 UTF-16 半开字符范围、全文及片段摘要和 nextOffset，按需继续。HTML 文字不能证明原图、表格视觉布局或扫描页。没有来源或读取失败时列出未查范围，不下载或替换来源。",
      parameters: Type.Object(
        {
          file: Type.Optional(Type.Union([Type.Literal("document.html"), Type.Literal("abs.html")])),
          offset: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })),
          limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 12000 })),
          find: Type.Optional(Type.String({ minLength: 1, maxLength: 1024 })),
        },
        { additionalProperties: false },
      ),
      async execute(
        _id,
        { file = "document.html", offset = 0, limit = 12000, find },
        signal,
      ): Promise<SourceToolResult> {
        try {
          const task = requireSourceTask(current, signal);
          const snapshot = await task.snapshot(signal);
          const arxivVersion = fixedArxivVersion(snapshot);
          if (file !== "document.html" && file !== "abs.html") throw new Error("请选择固定 HTML 文件。");
          if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 12000)
            throw new Error("HTML 读取位置或长度无效。");
          const { record, bytes } = await readSourceSnapshotFile(
            task.root,
            snapshot,
            file,
            (file === "document.html" ? 128 : 8) * 1024 * 1024,
            signal,
          );
          const html = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
          if (offset >= html.length || splitSurrogate(html, offset))
            throw new Error("HTML 读取位置超出范围或拆开字符。");
          let start = offset;
          if (find !== undefined) {
            if (typeof find !== "string" || !find.length || find.length > Math.min(1024, limit))
              throw new Error("HTML 查找内容超过本次读取长度或无效。");
            const match = html.indexOf(find, offset);
            if (match === -1) throw new Error("固定 HTML 中未找到请求的字串；未返回任何原始片段。");
            start = Math.max(offset, match - Math.min(512, limit - find.length));
            if (splitSurrogate(html, start)) start++;
          }
          let end = Math.min(start + limit, html.length);
          if (splitSurrogate(html, end)) end--;
          if (end <= start) throw new Error("读取长度不足以返回完整字符。");
          const text = html.slice(start, end);
          if (redact(text, secrets) !== text) throw new Error("该片段包含需隐藏的内容，无法提供逐字查证。");
          const coverage = {
            method: "html-text" as const,
            path: `${snapshot.path}/${file}`,
            fileSha256: record.sha256,
            arxivVersion,
            range: { unit: "utf16" as const, start, end, total: html.length },
          };
          const sourceReport: SourceReadReport = {
            checked: [`${arxivVersion} ${file} 字符 [${start}, ${end}) / ${html.length}`],
            unchecked: [
              ...(start ? [`字符 [0, ${start})`] : []),
              ...(end < html.length ? [`字符 [${end}, ${html.length})`] : []),
              "原始资产与视觉布局",
            ],
          };
          const evidence = await task.record(coverage, Buffer.from(text), signal);
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({ evidence, ...sourceReport, nextOffset: end < html.length ? end : null, text }),
              },
            ],
            details: { evidence, sourceReport },
          };
        } catch (error) {
          return sourceReadFailure(error, `${file} 字符 ${offset} 起`, secrets, signal);
        }
      },
    }),
    defineTool({
      name: "read_source_asset",
      label: "查阅固定来源原始图片",
      description:
        "实际查看固定 arXiv 来源快照中的原始 PNG/JPEG 图片或公式图片，需要视觉模型。path 可用 read_source_html 中 img 的原始 src（相对 HTML 或完整地址），或快照已登记 assets/ 文件名。只读本地原始资产，不读正文修正后的图片，不抓取网页。未登记、无视觉、损坏或格式不支持时明确未查。",
      parameters: Type.Object(
        { path: Type.String({ minLength: 1, maxLength: 4096 }) },
        { additionalProperties: false },
      ),
      async execute(_id, { path: requested }, signal): Promise<SourceToolResult> {
        try {
          const task = requireSourceTask(current, signal);
          if (!vision) throw new Error("当前模型没有视觉输入，未查原始图像。");
          const snapshot = await task.snapshot(signal);
          const arxivVersion = fixedArxivVersion(snapshot);
          if (typeof requested !== "string" || !requested || requested.length > 4096)
            throw new Error("原始资产路径无效。");
          const path = originalAsset(snapshot, requested);
          const { record, bytes } = await readSourceSnapshotFile(task.root, snapshot, path, 32 * 1024 * 1024, signal);
          const image = inspectRasterImage(bytes);
          if (image.status !== "ok") throw new Error("原始资产损坏、图片格式不支持或超过像素预算，未提供视觉内容。");
          const coverage = {
            method: "asset-visual" as const,
            path: `${snapshot.path}/${path}`,
            fileSha256: record.sha256,
            arxivVersion,
            mime: image.mime,
          };
          const sourceReport: SourceReadReport = {
            checked: [`${arxivVersion} 原始 ${image.mime} 图像 ${path}`],
            unchecked: ["其他资产、HTML 中的图像定位和文字对应关系"],
          };
          const evidence = await task.record(coverage, bytes, signal);
          return {
            content: [
              { type: "text" as const, text: JSON.stringify({ evidence, ...sourceReport }) },
              { type: "image" as const, mimeType: image.mime, data: bytes.toString("base64") },
            ],
            details: { evidence, sourceReport },
          };
        } catch (error) {
          return sourceReadFailure(error, `原始资产 ${requested}`, secrets, signal);
        }
      },
    }),
  ];
}
