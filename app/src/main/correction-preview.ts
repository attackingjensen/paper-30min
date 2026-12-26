import { createHash, randomUUID } from "node:crypto";
import { documentAnchorDependencies } from "../shared/document/anchor.js";
import type { CorrectionPreview } from "../shared/document/correction.js";
import type { DocumentTree } from "../shared/document/tree.js";
import { readAnnotationStore } from "./annotations/store.js";
import { applyDocumentCorrections } from "./document/correction-engine.js";
import { readVerificationRecords } from "./pdf/verification.js";
import { readCurrentContent, readManagedJson } from "./project-core.js";
import { parseTranslationIndex, sentenceSourceDigest } from "./translation/store.js";

async function correctionImpact(
  root: string,
  revision: string,
  base: DocumentTree,
  { document, changeset }: Pick<CorrectionPreview, "document" | "changeset">,
): Promise<CorrectionPreview["impact"]> {
  const affected = new Set(
    changeset.changes.filter(({ status }) => status === "changed" || status === "removed").map(({ nodeId }) => nodeId),
  );
  const sentences = new Set<string>();
  for (const sentence of Object.values(base.sentences)) {
    if (
      affected.has(sentence.id) ||
      sentence.content.some((part) => part.kind === "atom" && affected.has(part.atomId))
    ) {
      sentences.add(sentence.id);
    }
  }
  const annotations = readAnnotationStore(root, revision).then(
    ({ sidecar }) =>
      sidecar.records.filter(
        (record) =>
          !record.staleReason &&
          record.selection.originalAnchors.some((anchor) =>
            documentAnchorDependencies(base, anchor).some(
              ({ nodeId }) => affected.has(nodeId) || sentences.has(nodeId),
            ),
          ),
      ).length,
  );
  const verifications = readVerificationRecords(root, revision).then(
    (records) =>
      records.filter((record) =>
        record.coverage.some((entry) => entry.validity !== "removed" && affected.has(entry.nodeId)),
      ).length,
  );
  const translated = async (language: "zh" | "en") => {
    if (!sentences.size) return 0;
    const file = `.paper30min/revisions/${revision}/translations/${language}/index.json`;
    let index;
    try {
      const { value } = await readManagedJson(root, file, "译文索引", 64 * 1024 * 1024);
      index = parseTranslationIndex(value, revision, language);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
      throw error;
    }
    let count = 0;
    for (const unit of index.units) {
      for (const { sentenceId, sourceSha256 } of unit.sentences) {
        if (!sentences.has(sentenceId)) continue;
        if (
          !document.sentences[sentenceId] ||
          (sourceSha256 === sentenceSourceDigest(base, sentenceId) &&
            sourceSha256 !== sentenceSourceDigest(document, sentenceId))
        )
          count++;
      }
    }
    return count;
  };
  const [notes, verification, translations] = await Promise.all([
    annotations.catch(() => null),
    verifications.catch(() => null),
    Promise.all([translated("zh"), translated("en")])
      .then(([zh, en]) => zh + en)
      .catch(() => null),
  ]);
  return { anchors: affected.size, annotations: notes, verifications: verification, translatedSentences: translations };
}

export async function previewDocumentCorrections(input: {
  root: string;
  baseRevision: string;
  corrections: unknown[];
  revisionId?: string;
}): Promise<CorrectionPreview> {
  const revisionId = input.revisionId ?? randomUUID();
  const {
    root,
    documents: { document: base },
    tombstones: previousTombstones,
  } = await readCurrentContent(input.root, input.baseRevision);
  const result = applyDocumentCorrections({
    base,
    baseRevision: input.baseRevision,
    revisionId,
    previousTombstones,
    corrections: input.corrections,
  });
  const assets = Object.entries(result.assets).map(([relative, asset]) => ({
    path: relative,
    sha256: createHash("sha256").update(asset.bytes).digest("hex"),
    mime: asset.mime,
    size: asset.bytes.byteLength,
  }));
  return {
    baseRevision: input.baseRevision,
    revisionId,
    document: result.document,
    impact: await correctionImpact(root, input.baseRevision, base, result),
    changeset: result.changeset,
    tombstones: result.tombstones,
    assets,
  };
}
