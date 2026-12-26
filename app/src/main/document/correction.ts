import { publishRevision } from "../revision-publication.js";
import { readCurrentContent, readRevisionAsset, type ProjectCommitHooks } from "../project-core.js";
import { applyDocumentCorrections } from "./correction-engine.js";
import type { DocumentTree } from "../../shared/document/tree.js";

const MAX_ASSET_BYTES = 32 * 1024 * 1024;

function json(value: unknown) {
  return Buffer.from(JSON.stringify(value));
}

function referencedAssetPaths(tree: DocumentTree): string[] {
  const paths = new Set<string>();
  for (const block of tree.blocks)
    if ((block.kind === "figure" || block.kind === "formula") && block.asset) paths.add(block.asset.path);
  return [...paths].sort();
}

/** 发布修正：重放同一命令序列生成完整新 revision；current 基线由 commitRevision
 * 在串行临界区内复核，基线变化时拒绝且不触碰已发布内容。 */
export async function publishDocumentCorrections(input: {
  root: string;
  baseRevision: string;
  revisionId: string;
  corrections: unknown[];
  hooks?: ProjectCommitHooks;
}) {
  const {
    root,
    documents: { document: base, sourceBase },
    tombstones: previousTombstones,
    revision,
  } = await readCurrentContent(input.root, input.baseRevision);
  const result = applyDocumentCorrections({
    base,
    baseRevision: input.baseRevision,
    revisionId: input.revisionId,
    previousTombstones,
    corrections: input.corrections,
  });
  const files: Record<string, Uint8Array | { bytes: Uint8Array; mime?: string }> = {
    "document.json": json(result.document),
    "source-base.json": json(sourceBase),
    "tombstones.json": json(result.tombstones),
    "changeset.json": json(result.changeset),
  };
  for (const [relative, asset] of Object.entries(result.assets)) {
    if (asset.bytes.byteLength > MAX_ASSET_BYTES) throw new Error(`修正资产超过 32 MiB 预算：${relative}。`);
    files[relative] = { bytes: asset.bytes, mime: asset.mime };
  }
  // 两棵树引用资产的并集随 revision 发布；既有资产按基线登记读取，缺失即拒绝。
  for (const relative of [...referencedAssetPaths(result.document), ...referencedAssetPaths(sourceBase)]) {
    if (files[relative]) continue;
    const asset = await readRevisionAsset(root, input.baseRevision, relative);
    files[relative] = { bytes: new Uint8Array(asset.bytes), ...(asset.mime === undefined ? {} : { mime: asset.mime }) };
  }
  return publishRevision(
    {
      root,
      baseRevision: input.baseRevision,
      sourceSnapshotId: revision.sourceSnapshotId,
      revisionId: input.revisionId,
      files,
      metadata: { normalizationVersion: 1, operation: "local-correction" },
    },
    input.hooks ?? {},
  );
}
