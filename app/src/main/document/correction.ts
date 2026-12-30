import type { ProjectRevisionRecord } from "../../shared/contracts.js";
import { publishRevision } from "../revision-publication.js";
import {
  readCurrentContent,
  readRevisionAsset,
  validateRevisionAssetBudget,
  type ProjectCommitHooks,
} from "../project-core.js";
import { applyDocumentCorrections } from "./correction-engine.js";

function json(value: unknown) {
  return Buffer.from(JSON.stringify(value));
}

interface CorrectionRequest {
  root: string;
  baseRevision: string;
  revisionId: string;
  corrections: unknown[];
}

export async function prepareDocumentCorrections(input: CorrectionRequest) {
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
  const paths = new Set<string>();
  for (const tree of [result.document, sourceBase]) {
    for (const block of tree.blocks) {
      if ((block.kind === "figure" || block.kind === "formula") && block.asset) paths.add(block.asset.path);
    }
  }
  const sizes = new Map(revision.files.map(({ path, size }) => [path, size]));
  const assets = [...paths].map((path) => {
    const size = result.assets[path]?.bytes.byteLength ?? sizes.get(path);
    if (size === undefined) throw new Error(`修正引用了未登记的图片 ${path}。`);
    return { path, size };
  });
  validateRevisionAssetBudget(assets);
  return { root, revision, base, sourceBase, result, assets };
}

export async function publishDocumentCorrections(
  input: CorrectionRequest & { hooks?: ProjectCommitHooks; agentCorrection?: ProjectRevisionRecord["agentCorrection"] },
) {
  const { root, revision, sourceBase, result, assets } = await prepareDocumentCorrections(input);
  const files: Record<string, Uint8Array | { bytes: Uint8Array; mime?: string }> = {
    "document.json": json(result.document),
    "source-base.json": json(sourceBase),
    "tombstones.json": json(result.tombstones),
    "changeset.json": json(result.changeset),
  };
  for (const { path } of assets) {
    files[path] = result.assets[path] ?? (await readRevisionAsset(root, input.baseRevision, path));
  }
  return publishRevision(
    {
      root,
      baseRevision: input.baseRevision,
      sourceSnapshotId: revision.sourceSnapshotId,
      revisionId: input.revisionId,
      files,
      metadata: {
        normalizationVersion: 1,
        operation: "local-correction",
        ...(input.agentCorrection && { agentCorrection: input.agentCorrection }),
      },
    },
    input.hooks,
  );
}
