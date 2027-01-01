import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import Schema from "typebox/schema";
import type { CoreCommand, PdfSource, SourceSnapshotRecord } from "../../shared/contracts.js";
import {
  PdfReferenceSchema,
  pdfReferenceDirectory,
  referencePath,
  type PdfReference,
  type PreparedPdfReference,
} from "../../shared/pdf-reference.js";
import { arxivReferenceOf } from "../arxiv/lineage.js";
import { parseArxivReference } from "../arxiv/reference.js";
import { assertArxivVersionConsistent } from "../arxiv/version.js";
import { ArxivFetchError, arxivFetch } from "../arxiv/transport.js";
import {
  atomicJson,
  ensureManagedDirectory,
  readCurrentRevisionId,
  readCurrentRevisionMetadata,
  readManagedJson,
  readSourceSnapshotMetadata,
  verifyOriginalPdf,
} from "../project-core.js";
import { withProjectWriteLock } from "../project-writer.js";
import { managedEntry, validDigest } from "../workspace-drafts.js";
import { validUuid } from "../workspace-validation.js";
import { inspectPdf, PdfInspectionError } from "./snapshot.js";

const budget = 100 * 1024 * 1024;
const tooLarge = "对照 PDF 超过 100 MiB。";
const changed = "正文来源已变化，请从当前正文重新打开对照。";
const missing = "找不到原始 PDF 或对照副本，请恢复文件或自选 PDF 对照。";
const referenceSchema = Schema.Compile(PdfReferenceSchema);

function digest(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function inspect(bytes: Uint8Array) {
  try {
    await inspectPdf(bytes, budget);
  } catch (error) {
    if (!(error instanceof PdfInspectionError)) throw error;
    if (error.code === "pdf-budget-exceeded") throw new Error(tooLarge);
    if (error.code === "pdf-page-count-invalid") throw new Error("对照 PDF 必须有 1 至 1000 页。");
    if (error.code === "pdf-encrypted") throw new Error("请先解除对照 PDF 的密码保护。");
    throw new Error("对照 PDF 已损坏或格式无效。");
  }
}

async function readFile(file: string, signal?: AbortSignal) {
  const handle = await fs.open(file, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error("请选择 PDF 文件。");
    if (stat.size > budget) throw new Error(tooLarge);
    const bytes = await handle.readFile({ signal });
    if (bytes.length > budget) throw new Error(tooLarge);
    return bytes;
  } finally {
    await handle.close();
  }
}

function pinnedId(snapshot: SourceSnapshotRecord) {
  const ref = arxivReferenceOf(snapshot);
  if (ref && Number.isSafeInteger(ref.version)) {
    const parsed = parseArxivReference(ref.canonicalId);
    if (parsed.ok && parsed.reference.baseId === ref.baseId && parsed.reference.version === ref.version)
      return ref.canonicalId;
  }
  throw new Error("无法确认当前正文的 arXiv 论文和固定版本，未下载 PDF。");
}

function indexPath(canonicalId: string) {
  return `${pdfReferenceDirectory}/arxiv-${digest(canonicalId)}.json`;
}

async function storedDigest(root: string, canonicalId: string) {
  const relative = indexPath(canonicalId);
  if (!(await managedEntry(root, relative, false))) return null;
  const { value } = await readManagedJson(root, relative, "arXiv 对照记录");
  if (
    !value ||
    typeof value !== "object" ||
    !("canonicalId" in value) ||
    value.canonicalId !== canonicalId ||
    !("sha256" in value) ||
    !validDigest(value.sha256)
  )
    throw new Error("arXiv 对照记录损坏或与固定版本不符。");
  return value.sha256;
}

function matchesPinnedPdf(snapshot: SourceSnapshotRecord, canonicalId: string) {
  const ref = arxivReferenceOf(snapshot);
  const provenance = snapshot.arxiv;
  return (
    snapshot.kind === "pdf" &&
    ref?.canonicalId === canonicalId &&
    typeof provenance === "object" &&
    provenance !== null &&
    "pdfUrl" in provenance &&
    typeof provenance.pdfUrl === "string" &&
    assertArxivVersionConsistent(ref, provenance.pdfUrl).ok
  );
}

async function pinnedOriginal(root: string, canonicalId: string, signal: AbortSignal) {
  const sources = await managedEntry(root, "sources", true);
  if (!sources) return;
  for (const entry of await fs.readdir(sources.file, { withFileTypes: true })) {
    signal.throwIfAborted();
    if (!entry.isDirectory() || !validUuid(entry.name)) continue;
    if (!(await managedEntry(root, `sources/${entry.name}/paper.pdf`, false))) continue;
    const snapshot = await readSourceSnapshotMetadata(root, entry.name);
    if (matchesPinnedPdf(snapshot, canonicalId) && validDigest(snapshot.sha256))
      return { originalId: entry.name, sha256: snapshot.sha256 };
  }
}

async function readVerified(root: string, reference: PdfReference, signal?: AbortSignal): Promise<PdfSource> {
  const entry = await managedEntry(root, referencePath(reference), false);
  if (!entry) throw new Error(missing);
  const bytes = await readFile(entry.file, signal);
  if (digest(bytes) !== reference.sha256) throw new Error("原始 PDF 或对照副本已被替换，摘要不符。");
  if (reference.kind !== "local" && reference.originalId)
    await verifyOriginalPdf(root, reference.originalId, reference.sha256, bytes.length);
  await inspect(bytes);
  return { bytes, sha256: reference.sha256 };
}

function originalId(snapshot: SourceSnapshotRecord) {
  if (snapshot.kind === "pdf") return snapshot.sourceSnapshotId;
  if (snapshot.kind === "pdf-parse" && validUuid(snapshot.parentSourceSnapshotId))
    return snapshot.parentSourceSnapshotId;
  throw new Error("当前正文没有可确认的原始 PDF，请自选 PDF 对照。");
}

export async function readPdfReference(root: string, relative: string, input: unknown) {
  if (!referenceSchema.Check(input) || relative !== referencePath(input)) throw new Error("对照 PDF 地址或身份无效。");
  const revisionId = await readCurrentRevisionId(root);
  if (!revisionId) throw new Error(changed);
  const revision = await readCurrentRevisionMetadata(root, revisionId);
  if (revision.sourceSnapshotId !== input.sourceSnapshotId) throw new Error(changed);
  if (input.kind !== "local") {
    const snapshot = await readSourceSnapshotMetadata(root, revision.sourceSnapshotId);
    if (input.kind === "original") {
      if (originalId(snapshot) !== input.originalId) throw new Error(changed);
    } else {
      if (snapshot.kind !== "arxiv" || pinnedId(snapshot) !== input.canonicalId) throw new Error(changed);
      const matches = input.originalId
        ? matchesPinnedPdf(await readSourceSnapshotMetadata(root, input.originalId), input.canonicalId)
        : (await storedDigest(root, input.canonicalId)) === input.sha256;
      if (!matches) throw new Error("对照 PDF 与当前 arXiv 固定版本或摘要不符。");
    }
  }
  return readVerified(root, input);
}

async function download(canonicalId: string, signal: AbortSignal, baseUrl?: string) {
  const url = new URL(`/pdf/${canonicalId}`, baseUrl ?? "https://arxiv.org");
  try {
    const response = await arxivFetch(url.href, {
      signal,
      budgetBytes: budget,
      allowFixtureLoopback: !!baseUrl,
      validateRedirect(next) {
        if (next.href !== url.href && next.href !== url.href + ".pdf")
          throw new Error(`重定向与 arXiv ${canonicalId} 的固定版本不符，已停止下载。`);
      },
    });
    return response.bytes;
  } catch (error) {
    if (!(error instanceof ArxivFetchError)) throw error;
    if (error.code === "arxiv-fetch-budget") throw new Error(tooLarge);
    if (error.code === "arxiv-fetch-redirect-invalid") throw new Error("arXiv PDF 重定向地址不安全，已停止下载。");
    throw new Error(
      `无法下载 arXiv ${canonicalId} 的 PDF。${error.status ? `HTTP ${error.status}` : "请检查网络后重试。"}`,
    );
  }
}

async function publish(
  root: string,
  reference: Exclude<PdfReference, { kind: "original" }>,
  bytes: Uint8Array,
  signal: AbortSignal,
) {
  const directory = await ensureManagedDirectory(root, pdfReferenceDirectory);
  const relative = referencePath(reference);
  const existing = await managedEntry(root, relative, false);
  if (existing) {
    if (digest(await readFile(existing.file, signal)) !== reference.sha256)
      throw new Error("对照副本已被替换，摘要不符。");
  } else {
    const temporary = path.join(directory, `${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporary, bytes, { flag: "wx", signal, flush: true });
      signal.throwIfAborted();
      await fs.rename(temporary, path.join(root, relative));
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }
  if (reference.kind === "arxiv") {
    const { canonicalId, sha256 } = reference;
    const prior = await storedDigest(root, canonicalId);
    if (prior && prior !== sha256) throw new Error("同一 arXiv 版本的 PDF 摘要发生变化，已保留原副本。");
    if (!prior)
      await atomicJson(path.join(root, indexPath(canonicalId)), { canonicalId, sha256 }, () => signal.throwIfAborted());
  }
}

export async function preparePdfReference(
  { root, baseRevision, choice }: Extract<CoreCommand, { type: "corePdfReference" }>,
  signal: AbortSignal,
  baseUrl?: string,
): Promise<PreparedPdfReference> {
  try {
    signal.throwIfAborted();
    const { sourceSnapshotId } = await readCurrentRevisionMetadata(root, baseRevision);
    let reference: PdfReference;
    let bytes: Uint8Array | undefined;
    if (choice.kind === "local") {
      if (!choice.source || !path.isAbsolute(choice.source) || !/\.pdf$/i.test(choice.source))
        throw new Error("请明确选择本地 PDF 文件。");
      bytes = await readFile(choice.source, signal);
      reference = { kind: "local", name: path.basename(choice.source), sourceSnapshotId, sha256: digest(bytes) };
    } else if (choice.kind === "auto") {
      const snapshot = await readSourceSnapshotMetadata(root, sourceSnapshotId);
      if (snapshot.kind === "arxiv") {
        const canonicalId = pinnedId(snapshot);
        const stored = await storedDigest(root, canonicalId);
        const existing = stored ? { sha256: stored } : await pinnedOriginal(root, canonicalId, signal);
        if (existing) reference = { kind: "arxiv", canonicalId, sourceSnapshotId, ...existing };
        else {
          bytes = await download(canonicalId, signal, baseUrl);
          reference = { kind: "arxiv", canonicalId, sourceSnapshotId, sha256: digest(bytes) };
        }
      } else {
        const id = originalId(snapshot);
        const original = await readSourceSnapshotMetadata(root, id);
        if (original.kind !== "pdf" || !validDigest(original.sha256)) throw new Error("原始 PDF 来源登记无效。");
        reference = { kind: "original", originalId: id, sourceSnapshotId, sha256: original.sha256 };
      }
    } else throw new Error("请选择对照 PDF 来源。");
    let source: PdfSource;
    if (bytes && reference.kind !== "original") {
      await inspect(bytes);
      const content = bytes;
      const copy = reference;
      await withProjectWriteLock(root, async () => {
        signal.throwIfAborted();
        await readCurrentRevisionMetadata(root, baseRevision);
        await publish(root, copy, content, signal);
      });
      source = { bytes, sha256: reference.sha256 };
    } else source = await readVerified(root, reference, signal);
    if ((await readCurrentRevisionId(root)) !== baseRevision) throw new Error(changed);
    signal.throwIfAborted();
    return { reference, source };
  } catch (error) {
    if (signal.aborted) throw new Error("已取消 PDF 下载或打开操作。");
    if (error instanceof Error && "code" in error && error.code === "ENOENT") throw new Error(missing);
    throw error;
  }
}
