import { createHash } from "node:crypto";
import { PNG as PngCodec } from "pngjs";
import { complexReaderTree } from "./complex-document";
// 真实可解码 PNG：隐藏窗口下 naturalWidth>0 才是资产真实加载的证据。
const pngImage = new PngCodec({ width: 8, height: 6 });
pngImage.data.fill(0x66);
const PNG = PngCodec.sync.write(pngImage);
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="#dde"/></svg>',
);
export const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** 复杂 fixture ＋真实资产字节：树内资产路径/摘要与登记文件一致。 */
export function complexFiles(paperId: string, paragraphs = 0) {
  const { tree, ids } = complexReaderTree(paperId, paragraphs);
  const pngHash = sha256(PNG);
  const svgHash = sha256(SVG);
  for (const block of tree.blocks) {
    if (block.kind !== "figure" || !block.asset) continue;
    const [bytes, mime] = block.asset.mime === "image/png" ? [PNG, "image/png"] : [SVG, "image/svg+xml"];
    const hash = sha256(bytes);
    block.asset = { path: `assets/${hash}.${mime === "image/png" ? "png" : "svg"}`, sha256: hash, mime };
  }
  const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  const files: Record<string, Uint8Array> = {
    "document.json": json(tree),
    "source-base.json": json(tree),
    "tombstones.json": json([]),
    "changeset.json": json({ baseRevision: null }),
    [`assets/${pngHash}.png`]: new Uint8Array(PNG),
    [`assets/${svgHash}.svg`]: new Uint8Array(SVG),
  };
  return { tree, ids, files };
}
