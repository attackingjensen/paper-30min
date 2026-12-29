import * as fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { PNG } from "pngjs";
import { Type } from "typebox";
import { defineTool } from "@earendil-works/pi-coding-agent";
import type { PdfTask } from "@embedpdf/models";
import type { PdfSource } from "../shared/contracts.js";
import type { SourceReadReport } from "../shared/source-evidence.js";
import { ProjectService } from "./project-service.js";
import { originalPdfSnapshotId } from "./pdf/verification.js";
import { readSourceSnapshotFile, readSourceSnapshotMetadata } from "./project-core.js";
import { requireSourceTask, sourceReadFailure, type CurrentSourceTask, type SourceToolResult } from "./source-task.js";

async function readPdfSource(
  root: string,
  relative: string,
  projects: ProjectService,
  attachments?: ReadonlyMap<string, string>,
): Promise<PdfSource> {
  if (relative.includes("\\") || path.posix.isAbsolute(relative)) throw new Error("需要工程内相对路径。");
  if (attachments) {
    const version = attachments.get(relative);
    if (!version) throw new Error("只能读取本条消息指定的 PDF 附件。");
    const pdf = (await projects.dispatch({ type: "readPdf", root, path: relative })) as PdfSource;
    if (pdf.sha256 !== version) throw new Error("PDF 附件版本已变化，请重新指定。");
    return pdf;
  }
  const manifestPath = path.join(root, "paper30min.json");
  if ((await fs.lstat(manifestPath)).isSymbolicLink()) throw new Error("工程清单不能是符号链接。");
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8")) as { formatVersion?: unknown };
  if (manifest.formatVersion !== 2)
    return (await projects.dispatch({ type: "readPdf", root, path: relative })) as PdfSource;
  let cursor = await fs.realpath(root);
  for (const part of relative.split("/")) {
    if (part === "." || part === ".." || part === "") throw new Error("需要工程内相对路径。");
    cursor = path.join(cursor, part);
    if ((await fs.lstat(cursor)).isSymbolicLink()) throw new Error("工程文件不能通过链接指向其他位置。");
  }
  const handle = await fs.open(cursor, "r");
  let bytes: Buffer;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || !/\.pdf$/i.test(cursor)) throw new Error("请选择 PDF 文件。");
    if (stat.size > 128 * 1024 * 1024) throw new Error("PDF 超过 128 MiB 阅读预算，请在外部应用中打开。");
    bytes = await handle.readFile();
  } finally {
    await handle.close();
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { bytes: new Uint8Array(bytes), sha256 };
}

const pageParameters = {
  page: Type.Optional(Type.Integer({ minimum: 1 })),
  scale: Type.Optional(
    Type.Number({
      minimum: 0.5,
      maximum: 4,
      description:
        "Pixels per PDF point; default 1.5; maximum image edge 2048 pixels. Always renders the complete page.",
    }),
  ),
};

async function renderPdfPage(
  bytes: Uint8Array,
  pageNumber: number,
  scale: number,
  check: () => void,
  signal?: AbortSignal,
) {
  if (!Number.isSafeInteger(pageNumber) || pageNumber < 1) throw new Error("PDF 页码必须是从 1 开始的整数。");
  if (!Number.isFinite(scale) || scale < 0.5 || scale > 4) throw new Error("图像放大比例必须在 0.5 到 4 之间。");
  const task = async <T>(value: PdfTask<T>) => {
    const abort = () => value.abort({ code: 0, message: "任务已停止。" });
    signal?.addEventListener("abort", abort, { once: true });
    try {
      check();
      const result = await value.toPromise();
      check();
      return result;
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  };
  const wasmBinary = await fs.readFile(new URL(import.meta.resolve("@embedpdf/pdfium/pdfium.wasm")));
  const [{ init }, { PdfEngine, PdfiumNative }] = await Promise.all([
    import("@embedpdf/pdfium"),
    import("@embedpdf/engines/pdfium"),
  ]);
  check();
  const engine = new PdfEngine(new PdfiumNative(await init({ wasmBinary })), {
    imageConverter: async (getImage) => {
      check();
      const image = getImage();
      const png = new PNG({ width: image.width, height: image.height });
      png.data = Buffer.from(image.data);
      return PNG.sync.write(png);
    },
  });
  try {
    const doc = await task(
      engine.openDocumentBuffer(
        {
          id: randomUUID(),
          content: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
        },
        { normalizeRotation: true },
      ),
    ).catch((error: Error) => {
      check();
      throw new Error(`PDF 打开失败（文件可能损坏或需要密码）：${error.message}`);
    });
    const page = doc.pages[pageNumber - 1];
    if (!page) throw new Error(`PDF 页码越界：共 ${doc.pages.length} 页。`);
    const { width, height } = page.size;
    const actualScale = Math.min(scale, 2048 / Math.max(width, height));
    const image = await task(engine.renderPage(doc, page, { scaleFactor: actualScale, rotation: 0, dpr: 1 }));
    check();
    return { image, page: pageNumber, pageCount: doc.pages.length, width, height, scale: actualScale };
  } finally {
    try {
      await engine.closeAllDocuments().toPromise();
    } finally {
      await engine.destroy().toPromise();
    }
  }
}

export function createPdfTools(
  root: string,
  projects: ProjectService,
  vision: boolean,
  active: () => boolean,
  session?: { attachments: ReadonlyMap<string, string> },
) {
  const attachments = session?.attachments;
  return [
    defineTool({
      name: "read_pdf",
      label: "查看 PDF 图像",
      description: attachments
        ? "Inspect one full page of a PDF explicitly attached to this user message. Use its exact project-relative path and a 1-based page number. Requires vision. Attachments do not provide verification evidence."
        : "Visually inspect a complete PDF page in the current project, independently of the viewer and parsing. Requires a vision-enabled model. Returns a real full-page PNG, project-relative path and document ID, PDF version, page number and count, width and height in PDF points, and actual rendering scale. Pages are 1-based. Omit page to inspect page 1. No region cropping, PDF text extraction, OCR or fixed-source verification evidence.",
      parameters: Type.Object({
        path: Type.String({
          description: "Project-relative path of the requested PDF",
        }),
        ...pageParameters,
      }),
      async execute(_id, args, signal) {
        const check = () => {
          signal?.throwIfAborted();
          if (!active()) throw new Error("任务已停止。");
        };
        check();
        if (!vision) throw new Error("read_pdf 需要支持视觉输入的模型，请切换模型并启用视觉输入；不提供文本层降级。");
        const source = await readPdfSource(root, args.path, projects, attachments);
        const record = source.document;
        check();
        const { image, ...page } = await renderPdfPage(source.bytes, args.page ?? 1, args.scale ?? 1.5, check, signal);
        check();
        const info = {
          path: args.path,
          documentId: record?.id ?? args.path,
          sha256: source.sha256,
          ...page,
          source: attachments
            ? "本次指定的 PDF 附件，未核验论文来源"
            : "PDF 原文件；PDFium 渲染，未提取文本层，未使用解析稿或 OCR",
          granularity: "页面",
          image: "实际 PNG 整页图，非原生 PDF 输入",
        };
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(info) },
            { type: "image" as const, mimeType: "image/png", data: image.toString("base64") },
          ],
          details: { pdf: info },
        };
      },
    }),
  ];
}

export function createSourcePdfTool(current: CurrentSourceTask, vision: boolean, secrets: string[]) {
  return defineTool({
    name: "read_source_pdf",
    label: "查阅固定 PDF 原页",
    description:
      "按当前读者任务绑定正文的原始 PDF 来源实际查看整页（解析快照追溯原始 PDF）。page 从 1 开始，默认第 1 页；根据正文的 page-N 来源线索指定页码。需要视觉模型。返回原 PDF 摘要、页数、实际整页 PNG 和本轮证据。页级视觉范围不能证明文字转录或页内块坐标，没有视觉或原件时明确未查。",
    parameters: Type.Object(pageParameters, { additionalProperties: false }),
    async execute(_id, { page = 1, scale = 1.5 }, signal): Promise<SourceToolResult> {
      try {
        const task = requireSourceTask(current, signal);
        if (!vision) throw new Error("当前模型没有视觉输入，未查 PDF 原页。");
        const source = await task.snapshot(signal);
        const id = originalPdfSnapshotId(source);
        if (!id) throw new Error("本轮固定正文没有可用的原始 PDF 来源。");
        const pdf = source.kind === "pdf" ? source : await readSourceSnapshotMetadata(task.root, id);
        if (pdf.kind !== "pdf") throw new Error("解析快照的父级不是 PDF 来源快照。");
        const { record, bytes } = await readSourceSnapshotFile(task.root, pdf, "paper.pdf", 128 * 1024 * 1024, signal);
        if (record.sha256 !== pdf.sha256) throw new Error("原始 PDF 摘要与来源登记不符。");
        const { image, ...actual } = await renderPdfPage(bytes, page, scale, () => task.assertActive(signal), signal);
        if (pdf.pageCount !== actual.pageCount) throw new Error("原始 PDF 页数与来源登记不符。");
        const coverage = {
          method: "pdf-page" as const,
          path: `${pdf.path}/paper.pdf`,
          fileSha256: record.sha256,
          pdfSnapshotId: pdf.sourceSnapshotId,
          ...actual,
        };
        const sourceReport: SourceReadReport = {
          checked: [`原始 PDF 第 ${page} 页整页图（共 ${actual.pageCount} 页）`],
          unchecked: [
            ...(page > 1 ? [`第 1–${page - 1} 页`] : []),
            ...(page < actual.pageCount ? [`第 ${page + 1}–${actual.pageCount} 页`] : []),
            "PDF 文字层、OCR 及页内块或坐标归属",
          ],
        };
        const evidence = await task.record(coverage, image, signal);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ evidenceId: evidence.evidenceId, evidence, ...sourceReport }),
            },
            { type: "image" as const, mimeType: "image/png", data: image.toString("base64") },
          ],
          details: { evidence, sourceReport, pdf: coverage },
        };
      } catch (error) {
        return sourceReadFailure(error, `原始 PDF 第 ${page} 页`, secrets, signal);
      }
    },
  });
}
