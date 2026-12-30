import { createHash } from "node:crypto";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { reviewItems, type CorrectionChange, type CorrectionReview } from "../shared/correction-review.js";
import type { SourceTaskIdentity } from "../shared/source-evidence.js";
import { unitLogicalText, type CorrectionPreview } from "../shared/document/correction.js";
import type { DocumentTree } from "../shared/document/tree.js";
import {
  atomicJson,
  ensureManagedDirectory,
  readPublishedRevision,
  readCurrentRevisionId,
  readCurrentRevisionMetadata,
  readManagedJson,
  readSourceSnapshotMetadata,
  readRevisionAsset,
  withProjectWriteLock,
} from "./project-core.js";
import { previewDocumentCorrections, verifyCorrectionImpact } from "./correction-preview.js";
import { publishDocumentCorrections } from "./document/correction.js";
import { correctionRecord, correctionReceipt } from "./correction-record.js";
import { verifyEvidenceFiles } from "./correction-evidence.js";
import type { StoredEdit } from "./correction-scope.js";

const folder = ".paper30min/corrections";
type Candidate = Omit<CorrectionReview, "status" | "reason"> & {
  identity: SourceTaskIdentity;
  baseline: string;
  snapshot: string;
  edit: StoredEdit;
};
type Decision = { status: "rejected" | "failed"; reason: string };
type RecordFile = { candidate: Candidate; decision?: Decision };
type Address = { root: string; candidateId: string };

export function correctionDigest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function describeUnit(tree: DocumentTree, id: string) {
  const index = tree.blocks.findIndex((block) => block.kind === "unit" && block.unitId === id);
  const label = index < 0 ? "" : `第 ${index + 1} 块 · `;
  return label + (tree.sections[tree.units[id].sectionId].title || "无标题章节") + "\n" + unitLogicalText(tree, id);
}

export function describeChange(tree: DocumentTree, preview: CorrectionPreview, edit: StoredEdit): CorrectionChange {
  const after = preview.document;
  switch (edit.type) {
    case "unit-text":
      return {
        title: "替换所选文字",
        before: describeUnit(tree, edit.unitId),
        after: describeUnit(after, edit.unitId),
      };
    case "unit-merge": {
      const merged = Object.keys(after.units).find((id) => !tree.units[id])!;
      return {
        title: "合并相邻段落",
        before: edit.unitIds.map((id) => describeUnit(tree, id)).join("\n\n"),
        after: describeUnit(after, merged),
      };
    }
    case "unit-move": {
      const ids = [edit.unitId, edit.beforeUnitId ?? edit.afterUnitId!];
      const order = (doc: DocumentTree) =>
        doc.blocks
          .flatMap((block) =>
            block.kind === "unit" && ids.includes(block.unitId) ? [describeUnit(doc, block.unitId)] : [],
          )
          .join("\n\n");
      return {
        title: edit.beforeUnitId ? "移动至参照段落前" : "移动至参照段落后",
        before: order(tree),
        after: order(after),
      };
    }
    case "figure-asset": {
      const figure = tree.blocks.find((block) => block.id === edit.blockId);
      if (figure?.kind !== "figure") throw new Error("找不到要替换的图片。");
      return {
        title: "替换所选图片",
        before: figure.asset?.sha256 ?? "缺少原图",
        after: preview.assets[0].sha256,
        images: { figure, replacement: edit.asset },
      };
    }
  }
}

export async function commandFor(root: string, baseRevision: string, edit: StoredEdit) {
  if (edit.type !== "figure-asset") return edit;
  const { bytes } = await readRevisionAsset(root, baseRevision, edit.asset.path);
  if (createHash("sha256").update(bytes).digest("hex") !== edit.asset.sha256) throw new Error("候选图片摘要不符。");
  return { type: edit.type, blockId: edit.blockId, bytes, mime: edit.asset.mime };
}

async function checkBaseline(root: string, { baseline, baseRevision, snapshot, evidence }: Candidate) {
  const current = await readCurrentRevisionMetadata(root, baseRevision);
  const source = await readSourceSnapshotMetadata(root, current.sourceSnapshotId);
  if (correctionDigest(source) !== snapshot) throw new Error("来源快照已变化。");
  await verifyEvidenceFiles(root, source, evidence);
  if (correctionDigest(current) !== baseline) throw new Error("修正基线已变化，请重新选取原文。");
}

async function save(root: string, record: RecordFile, check?: () => void | Promise<void>) {
  const directory = await ensureManagedDirectory(root, folder);
  const id = correctionDigest(record.candidate);
  await atomicJson(path.join(directory, id + ".json"), record, check);
  return id;
}

export function saveCandidate(root: string, candidate: Candidate, active: () => void) {
  return withProjectWriteLock(
    root,
    async () => {
      active();
      return save(root, { candidate }, async () => {
        await checkBaseline(root, candidate);
        active();
      });
    },
    "operation",
  );
}

async function load({ root, candidateId }: Address) {
  if (typeof candidateId !== "string" || !/^[a-f0-9]{64}$/.test(candidateId)) throw new Error("修正候选编号无效。");
  const { value } = await readManagedJson(root, `${folder}/${candidateId}.json`, "修正候选");
  if (!correctionRecord.Check(value)) throw new Error("修正候选记录已损坏。");
  const record: RecordFile = value;
  const { candidate } = record;
  const { edit, identity, change } = candidate;
  if (
    correctionDigest(candidate) !== candidateId ||
    identity.revisionId !== candidate.baseRevision ||
    candidate.revisionId === candidate.baseRevision ||
    candidate.evidence.some(
      ({ evidenceId: _id, contentSha256: _hash, coverage: _coverage, ...owner }) => !isDeepStrictEqual(owner, identity),
    ) ||
    (edit.type === "unit-merge" && edit.unitIds.length !== edit.expected.length) ||
    (edit.type === "figure-asset"
      ? change.images?.figure.id !== edit.blockId || !isDeepStrictEqual(change.images.replacement, edit.asset)
      : !!change.images)
  )
    throw new Error("修正候选记录已损坏。");
  const { projectId, paperId, sourceSnapshotId } = record.candidate.identity;
  const snapshot = await readSourceSnapshotMetadata(root, sourceSnapshotId);
  if (snapshot.projectId !== projectId || snapshot.paperId !== paperId) throw new Error("修正候选不属于当前工程。");
  return record;
}

async function preview(root: string, candidate: Candidate) {
  await checkBaseline(root, candidate);
  const { baseRevision, revisionId, edit } = candidate;
  const corrections = [await commandFor(root, baseRevision, edit)];
  const result = await previewDocumentCorrections({ root, baseRevision, revisionId, corrections });
  return result.impact;
}

export async function reviewCandidate(address: Address, refresh: boolean): Promise<CorrectionReview> {
  const { candidate, decision } = await load(address);
  const { root, candidateId } = address;
  const { baseRevision, revisionId, evidence, change, impact } = candidate;
  const review = { baseRevision, revisionId, evidence, change, impact };
  if (decision?.status === "rejected") return { ...review, ...decision };
  if ((await readCurrentRevisionId(root)) !== baseRevision) {
    const receipt = (await readPublishedRevision(root, revisionId))?.agentCorrection;
    if (receipt?.candidateId === candidateId) {
      if (!correctionReceipt.Check(receipt)) throw new Error("修正发布记录已损坏。");
      return { ...review, impact: receipt.impact, status: "published" };
    }
    return { ...review, status: "stale", reason: "正文版本已变化，请重新选取原文并发起修正。" };
  }
  if (refresh) {
    try {
      review.impact = await preview(root, candidate);
    } catch (error) {
      return { ...review, status: "stale", reason: (error as Error).message };
    }
  }
  return { ...review, ...(decision ?? { status: "pending" }) };
}

export async function decideCandidate(
  address: Address &
    ({ action: "reject" } | { action: "publish"; expectedImpact: CorrectionPreview["impact"]; confirmed: string[] }),
) {
  const { root, candidateId } = address;
  const assertPending = async () => {
    const record = await load(address);
    if (record.decision?.status === "rejected") throw new Error("已拒绝此候选。");
    await checkBaseline(root, record.candidate);
    return record.candidate;
  };
  if (address.action === "reject") {
    await withProjectWriteLock(
      root,
      async () => {
        const candidate = await assertPending();
        await save(root, { candidate, decision: { status: "rejected", reason: "读者选择保留当前正文。" } });
      },
      "operation",
    );
  } else {
    const candidate = await assertPending();
    const { baseRevision, revisionId } = candidate;
    const { expectedImpact, confirmed } = address;
    if (
      address.action !== "publish" ||
      !expectedImpact ||
      !isDeepStrictEqual(confirmed, reviewItems({ change: candidate.change, impact: expectedImpact }))
    )
      throw new Error("请逐项确认修正和关联影响。");
    try {
      const corrections = [await commandFor(root, baseRevision, candidate.edit)];
      await publishDocumentCorrections({
        root,
        baseRevision,
        revisionId,
        corrections,
        agentCorrection: { candidateId, impact: expectedImpact },
        hooks: {
          async verifyTransition(transition) {
            await assertPending();
            await verifyCorrectionImpact(expectedImpact)(transition);
          },
          async onCommitPoint(point) {
            if (point !== "before-current-replace" || !candidate.evidence.length) return;
            const source = await readSourceSnapshotMetadata(root, candidate.identity.sourceSnapshotId);
            if (source.kind === "pdf-parse") await verifyEvidenceFiles(root, source, candidate.evidence);
          },
        },
      });
    } catch (error) {
      await withProjectWriteLock(
        root,
        async () => {
          if ((await readCurrentRevisionId(root)) !== baseRevision) return;
          if ((await load(address)).decision?.status === "rejected") return;
          await save(root, { candidate, decision: { status: "failed", reason: (error as Error).message } });
        },
        "operation",
      );
    }
  }
  return reviewCandidate(address, true);
}
