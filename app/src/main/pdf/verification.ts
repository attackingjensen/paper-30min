import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import { renameManaged } from "../managed-rename.js";
import {
  canonicalRoot,
  openProject,
  readCurrentContent,
  readSourceSnapshot,
  readSourceSnapshotMetadata,
  withProjectWriteLock,
  type RevisionTransition,
} from "../project-core.js";
import {
  createRangeAnchor,
  documentAnchorDependencies,
  parseDocumentAnchor,
  type DocumentAnchor,
} from "../../shared/document/anchor.js";
import { documentNodeContentFingerprint, documentNodeExcerpt } from "../../shared/document/changeset.js";
import type { DocumentTree } from "../../shared/document/tree.js";
import {
  inheritVerificationRecords,
  parsePdfSourceEvidence,
  parseVerificationSidecar,
  type PdfSourceEvidenceRecord,
  type VerificationActor,
  type VerificationActorInput,
  type VerificationCoverageEntry,
  type VerificationNodeType,
  type VerificationPreview,
  type VerificationRecord,
} from "../../shared/verification.js";

const SIDECAR_BUDGET = 64 * 1024 * 1024;
const EVIDENCE_BUDGET = 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256 = /^[a-f0-9]{64}$/;

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function excerpt(text: string): string {
  return Array.from(text).slice(0, 500).join("");
}

async function managedDirectory(root: string, relative: string, create: boolean) {
  let target = root;
  for (const part of relative.split("/")) {
    target = path.join(target, part);
    let entry;
    try {
      entry = await fs.lstat(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      if (!create) return undefined;
      await fs.mkdir(target);
      entry = await fs.lstat(target);
    }
    if (entry.isSymbolicLink() || !entry.isDirectory()) throw new Error("核验受管目录不能通过链接或普通文件访问。");
  }
  return target;
}

async function readManagedJsonFile(file: string, budget: number, description: string) {
  const entry = await fs.lstat(file);
  if (entry.isSymbolicLink() || !entry.isFile() || entry.size > budget)
    throw new Error(`${description}无效或超过读取预算。`);
  const bytes = await fs.readFile(file);
  if (bytes.byteLength > budget) throw new Error(`${description}超过读取预算。`);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch {
    throw new Error(`${description}损坏；请保留现场检查。`);
  }
}

async function atomicWriteJson(
  destination: string,
  value: unknown,
  budget: number,
  description: string,
  beforeReplace?: () => Promise<void>,
) {
  const bytes = Buffer.from(JSON.stringify(value, null, 2) + "\n");
  if (bytes.byteLength > budget) throw new Error(`${description}超过写入预算。`);
  const temporary = path.join(path.dirname(destination), `.paper30min-${randomUUID()}.tmp`);
  try {
    const handle = await fs.open(temporary, "wx");
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameManaged(temporary, destination, { beforeReplace });
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

function nodeAliases(tree: DocumentTree, nodeType: VerificationNodeType, nodeId: string): string[] | undefined {
  switch (nodeType) {
    case "section":
      return tree.sections[nodeId]?.sourceAliases;
    case "unit":
      return tree.units[nodeId]?.sourceAliases;
    case "sentence":
    case "atom": {
      const node = nodeType === "sentence" ? tree.sentences[nodeId] : tree.atoms[nodeId];
      return node.sourceAliases ?? tree.units[node.unitId].sourceAliases;
    }
    case "block":
      return tree.blocks.find((block) => block.id === nodeId)?.sourceAliases;
  }
}

/** 创建时固定 coverage（SPEC-pdf-import §9）：展开锚点当时实际包含的节点，
 * 记录内容摘要与 quote；section 不覆盖未来新增节点。 */
function resolveVerificationCoverage(tree: DocumentTree, anchor: DocumentAnchor): VerificationCoverageEntry[] {
  const ranges = anchor.kind === "range" ? anchor.ranges : [];
  const rangeBySentence = new Map(ranges.map((range) => [range.sentenceId, range]));
  return documentAnchorDependencies(tree, anchor).map((dependency) => {
    const entry: VerificationCoverageEntry = {
      nodeType: dependency.nodeType,
      nodeId: dependency.nodeId,
      contentSha256: sha256(documentNodeContentFingerprint(tree, dependency.nodeType, dependency.nodeId)),
      quote: documentNodeExcerpt(tree, dependency.nodeType, dependency.nodeId),
      validity: "verified",
    };
    const range = dependency.nodeType === "sentence" ? rangeBySentence.get(dependency.nodeId) : undefined;
    if (range) {
      entry.range = { sentenceId: range.sentenceId, start: range.start, end: range.end };
      entry.quote = excerpt(createRangeAnchor(tree, [range]).quote.text);
    }
    return entry;
  });
}

function requiredPages(tree: DocumentTree, coverage: VerificationCoverageEntry[], pageCount: number): number[] {
  const pages = new Set<number>();
  for (const entry of coverage) {
    for (const alias of nodeAliases(tree, entry.nodeType, entry.nodeId) ?? []) {
      if (!alias.startsWith("page-")) continue;
      const match = /^page-([1-9]\d*)(?:\/b\d+)?$/.exec(alias);
      if (!match || Number(match[1]) > pageCount) throw new Error("核验范围包含无效页码，请核对 PDF 来源。");
      pages.add(Number(match[1]));
    }
  }
  return [...pages].sort((a, b) => a - b);
}

export function originalPdfSnapshotId(snapshot: RevisionTransition["source"]) {
  if (snapshot.kind === "pdf") return snapshot.sourceSnapshotId;
  if (snapshot.kind !== "pdf-parse") return null;
  const id = snapshot.parentSourceSnapshotId;
  if (typeof id !== "string" || !UUID.test(id)) throw new Error("解析快照缺少有效的父级 PDF 来源快照。");
  return id;
}

async function pdfLineage(root: string, snapshot: RevisionTransition["source"]) {
  const id = originalPdfSnapshotId(snapshot);
  if (!id) return { pdf: null, parseSnapshotId: null };
  if (snapshot.kind === "pdf") return { pdf: snapshot, parseSnapshotId: null };
  const parent = await readSourceSnapshot(root, id);
  if (parent.kind !== "pdf") throw new Error("解析快照的父级不是 PDF 来源快照。");
  return { pdf: parent, parseSnapshotId: snapshot.sourceSnapshotId };
}

export async function readVerificationRecords(root: string, revisionId: string): Promise<VerificationRecord[]> {
  if (!UUID.test(revisionId)) throw new Error("revisionId 无效。");
  return readRecords((await openProject(root)).root, revisionId);
}

async function readRecords(root: string, revisionId: string): Promise<VerificationRecord[]> {
  const directory = await managedDirectory(root, `.paper30min/revisions/${revisionId}`, false);
  if (!directory) return [];
  const file = path.join(directory, "verification.json");
  try {
    await fs.lstat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const value = await readManagedJsonFile(file, SIDECAR_BUDGET, "核验侧车");
  return parseVerificationSidecar(value, revisionId).records;
}

async function writeVerificationSidecar(root: string, revisionId: string, records: VerificationRecord[]) {
  const directory = await managedDirectory(root, `.paper30min/revisions/${revisionId}`, true);
  if (!directory) throw new Error("核验侧车目录不可用。");
  await atomicWriteJson(
    path.join(directory, "verification.json"),
    { formatVersion: 1, revisionId, records },
    SIDECAR_BUDGET,
    "核验侧车",
  );
}

async function loadEvidence(
  root: string,
  evidenceId: string,
  projectId: string,
  paperId: string,
): Promise<PdfSourceEvidenceRecord> {
  if (!UUID.test(evidenceId)) throw new Error(`来源读取证据不存在：${evidenceId}。`);
  const directory = await managedDirectory(root, ".paper30min/pdf-evidence", false);
  if (!directory) throw new Error(`来源读取证据不存在：${evidenceId}。`);
  let value: unknown;
  try {
    value = await readManagedJsonFile(path.join(directory, `${evidenceId}.json`), EVIDENCE_BUDGET, "来源读取证据");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error(`来源读取证据不存在：${evidenceId}。`);
    throw error;
  }
  return parsePdfSourceEvidence(value, { projectId, paperId });
}

export async function recordReadPdfEvidence(input: {
  root: string;
  pdfSnapshotId: string;
  pdfSha256: string;
  page: number;
  png: Uint8Array;
  sessionId: string;
  taskId: string;
  fixedRead?: PdfSourceEvidenceRecord["fixedRead"];
  check?: () => Promise<void>;
}): Promise<PdfSourceEvidenceRecord | null> {
  if (!SHA256.test(input.pdfSha256)) return null;
  const opened = await openProject(input.root);
  const root = opened.root;
  const snapshot = await readSourceSnapshot(root, input.pdfSnapshotId);
  if (snapshot.kind !== "pdf") throw new Error("只有 PDF 来源快照可以登记来源读取证据。");
  const original = snapshot.files.find((file) => file.path === "paper.pdf");
  if (!original || original.sha256 !== snapshot.sha256) throw new Error("原始 PDF 与来源快照摘要不符。");
  if (input.pdfSha256 !== original.sha256) return null;
  const pageCount = snapshot.pageCount;
  if (typeof pageCount !== "number" || !Number.isSafeInteger(pageCount) || pageCount < 1)
    throw new Error("PDF 来源快照页数事实无效。");
  if (!Number.isSafeInteger(input.page) || input.page < 1 || input.page > pageCount)
    throw new Error(`来源读取证据页码必须在 1 到 ${pageCount} 之间。`);
  if (!input.sessionId || !input.taskId || input.sessionId.length > 200 || input.taskId.length > 200)
    throw new Error("来源读取证据必须绑定有效的 session 与 task。");
  if (input.fixedRead) {
    const { revisionId, sourceSnapshotId, coverage } = input.fixedRead;
    const current = opened.currentRevision;
    if (current?.revisionId !== revisionId || current.sourceSnapshotId !== sourceSnapshotId)
      throw new Error("来源或正文版本已变化，请重新发起查证。");
    const expected = originalPdfSnapshotId(await readSourceSnapshotMetadata(root, sourceSnapshotId));
    if (
      expected !== snapshot.sourceSnapshotId ||
      coverage.pdfSnapshotId !== snapshot.sourceSnapshotId ||
      coverage.fileSha256 !== snapshot.sha256 ||
      coverage.path !== `${snapshot.path}/paper.pdf` ||
      coverage.pageCount !== pageCount ||
      input.page !== coverage.page
    )
      throw new Error("实际读取的 PDF 与固定来源或页范围不符。");
  }
  const evidence: PdfSourceEvidenceRecord = {
    formatVersion: 1,
    evidenceId: randomUUID(),
    projectId: opened.manifest.id,
    paperId: opened.manifest.paper.id,
    pdfSnapshotId: snapshot.sourceSnapshotId,
    pages: [input.page],
    sessionId: input.sessionId,
    taskId: input.taskId,
    contentSha256: sha256(input.png),
    ...(input.fixedRead && { fixedRead: input.fixedRead }),
    consumeNonce: sha256(randomUUID()),
    createdAt: new Date().toISOString(),
  };
  const directory = await managedDirectory(root, ".paper30min/pdf-evidence", true);
  if (!directory) throw new Error("来源读取证据目录不可用。");
  const file = path.join(directory, `${evidence.evidenceId}.json`);
  await atomicWriteJson(file, evidence, EVIDENCE_BUDGET, "来源读取证据", input.check);
  try {
    await input.check?.();
  } catch (error) {
    await fs.unlink(file);
    throw error;
  }
  return evidence;
}

interface VerificationTarget {
  root: string;
  expectedRevisionId: string;
  anchor: unknown;
}

async function resolveVerification(input: VerificationTarget) {
  const { root, revision, documents } = await readCurrentContent(input.root, input.expectedRevisionId);
  const tree = documents.document;
  const anchor = parseDocumentAnchor(tree, input.anchor);
  const { pdf, parseSnapshotId } = await pdfLineage(root, await readSourceSnapshot(root, revision.sourceSnapshotId));
  if (!pdf) throw new Error("当前正文没有 PDF 来源，不能建立 PDF 核验。");
  const coverage = resolveVerificationCoverage(tree, anchor);
  const scope: VerificationPreview = {
    verifiedRevisionId: revision.revisionId,
    anchor,
    coverage,
    pdfSnapshotId: pdf.sourceSnapshotId,
    parseSnapshotId,
    pages: requiredPages(tree, coverage, typeof pdf.pageCount === "number" ? pdf.pageCount : 0),
  };
  return { scope, revision };
}

export async function previewVerification(input: VerificationTarget) {
  return (await resolveVerification(input)).scope;
}

export async function createVerification(
  input: VerificationTarget & { actor: VerificationActorInput },
): Promise<VerificationRecord> {
  const root = await canonicalRoot(input.root);
  return withProjectWriteLock(root, async () => {
    if (input.actor.kind === "user" && input.actor.confirmed !== true)
      throw new Error("用户核验必须显式确认已对照此 PDF 范围。");
    const { scope, revision } = await resolveVerification({ ...input, root });
    const existing = await readRecords(root, revision.revisionId);
    let actor: VerificationActor;
    if (input.actor.kind === "user") {
      actor = { kind: "user", confirmed: true };
    } else {
      const { sessionId, taskId } = input.actor;
      const evidenceIds = [...new Set(input.actor.evidenceIds ?? [])];
      if (!sessionId || !taskId || sessionId.length > 200 || taskId.length > 200)
        throw new Error("Agent 核验必须绑定有效的 session 与 task。");
      if (evidenceIds.length === 0) throw new Error("Agent 核验必须提供主进程来源读取证据。");
      if (!scope.pages.length) throw new Error("核验范围没有页级来源事实，Agent 不能建立核验。");
      const covered = new Set<number>();
      const loaded: { evidence: PdfSourceEvidenceRecord; file: string }[] = [];
      for (const evidenceId of evidenceIds) {
        const evidence = await loadEvidence(root, evidenceId, revision.projectId, revision.paperId);
        if (evidence.sessionId !== sessionId || evidence.taskId !== taskId)
          throw new Error("来源读取证据与核验任务的 session/task 不一致。");
        if (evidence.pdfSnapshotId !== scope.pdfSnapshotId) throw new Error("来源读取证据不属于当前 PDF 快照。");
        if (
          evidence.fixedRead &&
          (evidence.fixedRead.revisionId !== revision.revisionId ||
            evidence.fixedRead.sourceSnapshotId !== revision.sourceSnapshotId)
        )
          throw new Error("来源读取证据的正文或来源版本已变化。");
        // 一次性：已消费的证据不得重放建立新核验（renderer 可读 evidenceId）。
        if (evidence.consumedAt !== undefined) throw new Error(`来源读取证据已消费，不能重复用于核验：${evidenceId}。`);
        for (const page of evidence.pages) covered.add(page);
        loaded.push({
          evidence,
          file: path.join(root, ".paper30min", "pdf-evidence", `${evidenceId}.json`),
        });
      }
      const missing = scope.pages.filter((page) => !covered.has(page));
      if (missing.length > 0) throw new Error(`来源读取证据未覆盖请求范围：缺少页 ${missing.join("、")}。`);
      // 校验全部通过后才烧掉 nonce：任何失败都不消费证据，可修正后重试。
      const consumedAt = new Date().toISOString();
      for (const { evidence, file } of loaded)
        await atomicWriteJson(file, { ...evidence, consumedAt }, EVIDENCE_BUDGET, "来源读取证据");
      actor = { kind: "agent", sessionId, taskId, evidenceIds };
    }
    const record: VerificationRecord = {
      ...scope,
      verificationId: randomUUID(),
      actor,
      createdAt: new Date().toISOString(),
    };
    await writeVerificationSidecar(root, revision.revisionId, [...existing, record]);
    return record;
  });
}

export async function inheritVerification(input: RevisionTransition) {
  const records = await readRecords(input.root, input.baseRevision);
  if (!records.length) return;
  const lineage = await pdfLineage(input.root, input.source);
  const inherited = inheritVerificationRecords({
    records,
    changeset: input.changeset,
    currentPdfSnapshotId: lineage.pdf?.sourceSnapshotId ?? null,
  });
  await writeVerificationSidecar(input.root, input.revisionId, inherited);
}
