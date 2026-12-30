import { publishRevision } from "../revision-publication.js";
import { randomUUID } from "node:crypto";
import {
  readCurrentRevisionId,
  readCurrentContent,
  readRevisionAsset,
  readSourceSnapshot,
  readSourceSnapshotAsset,
  validateRevisionAssetBudget,
  type ProjectCommitHooks,
} from "../project-core.js";
import {
  assertDocumentMergePublishable,
  mergeDocumentTrees,
  replayMergeResolutions,
  resolveDocumentMergeConflict,
  type DocumentMergeResult,
  type MergeChoice,
} from "../../shared/document/merge.js";
import type { ProjectRevisionRecord } from "../../shared/contracts.js";
import type { DocumentTree } from "../../shared/document/tree.js";

type ManagedAsset = { bytes: Uint8Array; mime?: string };

export interface DocumentMergeCandidate extends DocumentMergeResult {
  root: string;
  sourceSnapshotId: string;
  assets: Record<string, ManagedAsset>;
  /** 来源模块附加的 revision 元数据（如 pdfParse 转换器版本与警告），随发布写入。 */
  metadata?: Record<string, unknown>;
}

function json(value: unknown) {
  return Buffer.from(JSON.stringify(value));
}

function assetPaths(trees: DocumentTree[]) {
  const paths = new Set<string>();
  for (const tree of trees) {
    for (const block of tree.blocks) {
      if ((block.kind === "figure" || block.kind === "formula") && block.asset) paths.add(block.asset.path);
    }
  }
  return [...paths].sort();
}

async function loadCandidateAssets(
  result: DocumentMergeResult,
  revision: ProjectRevisionRecord,
  root: string,
  sourceSnapshotId: string,
  derivedAssets: Record<string, ManagedAsset>,
) {
  const snapshot = await readSourceSnapshot(root, sourceSnapshotId);
  const selected: Array<{ relative: string; record: { path: string; size: number }; snapshot: boolean }> = [];
  for (const relative of assetPaths([result.base, result.current, result.sourceBase])) {
    const derived = derivedAssets[relative];
    if (derived) {
      // 派生裁剪资产不在快照或基线 revision 中：由来源模块随候选提供。
      selected.push({ relative, record: { path: relative, size: derived.bytes.byteLength }, snapshot: false });
      continue;
    }
    const snapshotRecord = snapshot.files.find((file) => file.path === relative);
    const revisionRecord = revision.files.find((file) => file.path === relative);
    if (snapshotRecord) selected.push({ relative, record: snapshotRecord, snapshot: true });
    else if (revisionRecord) selected.push({ relative, record: revisionRecord, snapshot: false });
    else throw new Error(`合并输入引用的资产不存在：${relative}。`);
  }
  validateRevisionAssetBudget(selected.map((entry) => entry.record));

  const assets: Record<string, ManagedAsset> = {};
  for (const entry of selected) {
    const derived = derivedAssets[entry.relative];
    if (derived) {
      assets[entry.relative] = derived;
      continue;
    }
    assets[entry.relative] = entry.snapshot
      ? await readSourceSnapshotAsset(root, sourceSnapshotId, entry.relative)
      : await readRevisionAsset(root, result.baseRevision, entry.relative);
  }
  return assets;
}

export async function createDocumentMergeCandidate(input: {
  root: string;
  baseRevision: string;
  sourceSnapshotId: string;
  candidate: DocumentTree;
  /** 调用方固定的候选身份（恢复沿用）；缺省新分配。 */
  revisionId?: string;
  /** 来源模块派生资产（如原页裁剪图）：不在快照或基线 revision 中，随候选发布。 */
  derivedAssets?: Record<string, ManagedAsset>;
}): Promise<DocumentMergeCandidate> {
  const {
    root,
    documents: { sourceBase: base, document: current },
    tombstones: previousTombstones,
    revision,
  } = await readCurrentContent(input.root, input.baseRevision);
  const result = mergeDocumentTrees({
    base,
    current,
    candidate: input.candidate,
    baseRevision: input.baseRevision,
    revisionId: input.revisionId ?? randomUUID(),
    previousTombstones,
  });
  const assets = await loadCandidateAssets(result, revision, root, input.sourceSnapshotId, input.derivedAssets ?? {});
  return {
    ...result,
    root,
    sourceSnapshotId: input.sourceSnapshotId,
    assets,
  };
}

export function resolveDocumentMergeCandidateConflict(
  candidate: DocumentMergeCandidate,
  conflictId: string,
  choice: "current" | "candidate",
): DocumentMergeCandidate {
  return {
    ...resolveDocumentMergeConflict(candidate, conflictId, choice),
    root: candidate.root,
    sourceSnapshotId: candidate.sourceSnapshotId,
    assets: candidate.assets,
    ...(candidate.metadata === undefined ? {} : { metadata: candidate.metadata }),
  };
}

export async function publishWithViewResolutions(
  candidate: DocumentMergeCandidate,
  viewResolutions: { conflictId: string; choice: MergeChoice }[] = [],
) {
  if (!Array.isArray(viewResolutions)) throw new Error("请逐项确认冲突选择。");
  if (!viewResolutions.length && !Object.keys(candidate.resolutions).length)
    return publishDocumentMergeCandidate(candidate);

  const selected = new Map<string, MergeChoice>();
  for (const entry of viewResolutions) {
    if (
      typeof entry?.conflictId !== "string" ||
      (entry.choice !== "current" && entry.choice !== "candidate") ||
      selected.has(entry.conflictId)
    )
      throw new Error("冲突选择无效或同一项重复，请重新预览。");
    selected.set(entry.conflictId, entry.choice);
  }
  const result = replayMergeResolutions(candidate, Object.fromEntries(selected));
  return publishDocumentMergeCandidate({ ...candidate, ...result });
}

export async function publishDocumentMergeCandidate(candidate: DocumentMergeCandidate, hooks: ProjectCommitHooks = {}) {
  const currentRevision = await readCurrentRevisionId(candidate.root);
  if (!currentRevision) throw new Error("首次正文尚未提交，不能发布来源合并候选。");
  assertDocumentMergePublishable(candidate, currentRevision);

  const assets: Record<string, ManagedAsset> = {};
  for (const relative of assetPaths([candidate.document, candidate.sourceBase])) {
    const asset = candidate.assets[relative];
    if (!asset) throw new Error(`合并候选缺少已引用资产：${relative}。`);
    assets[relative] = asset;
  }
  return publishRevision(
    {
      root: candidate.root,
      baseRevision: candidate.baseRevision,
      sourceSnapshotId: candidate.sourceSnapshotId,
      revisionId: candidate.revisionId,
      files: {
        "document.json": json(candidate.document),
        "source-base.json": json(candidate.sourceBase),
        "tombstones.json": json(candidate.tombstones),
        "changeset.json": json(candidate.changeset),
        ...assets,
      },
      metadata: { normalizationVersion: 1, operation: "source-merge", ...candidate.metadata },
    },
    hooks,
  );
}
