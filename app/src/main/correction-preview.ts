import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { annotationAnchorMigration } from "../shared/annotations/migrate.js";
import type { CorrectionPreview } from "../shared/document/correction.js";
import { readAnnotationStore } from "./annotations/store.js";
import { prepareDocumentCorrections } from "./document/correction.js";
import { readVerificationRecords } from "./pdf/verification.js";
import { readManagedJson, type RevisionTransition } from "./project-core.js";
import { parseTranslationIndex, sentenceSourceDigest } from "./translation/store.js";

async function correctionImpact({
  root,
  baseRevision: revision,
  baseDocument: base,
  document,
  changeset,
}: Pick<RevisionTransition, "root" | "baseRevision" | "baseDocument" | "document" | "changeset">): Promise<
  CorrectionPreview["impact"]
> {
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
  const migrateAnchor = annotationAnchorMigration(base, document, changeset);
  const annotations = readAnnotationStore(root, revision).then(
    ({ sidecar }) =>
      sidecar.records.filter(
        (record) =>
          !record.staleReason &&
          record.selection.originalAnchors.some((anchor) => typeof migrateAnchor(anchor) === "string"),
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

export function verifyCorrectionImpact(expected: CorrectionPreview["impact"]) {
  if (!expected) throw new Error("缺少修正影响。请重新预览后确认。");
  return async (transition: RevisionTransition) => {
    const current = await correctionImpact(transition);
    if (Object.values(current).includes(null) || !isDeepStrictEqual(current, expected))
      throw new Error("受影响的关联已变化或无法核对。请重新预览后确认。");
  };
}

export async function previewDocumentCorrections(input: {
  root: string;
  baseRevision: string;
  corrections: unknown[];
  revisionId?: string;
}): Promise<CorrectionPreview> {
  const revisionId = input.revisionId ?? randomUUID();
  const { root, base, result, assets } = await prepareDocumentCorrections({ ...input, revisionId });
  return {
    baseRevision: input.baseRevision,
    revisionId,
    document: result.document,
    impact: await correctionImpact({ root, baseRevision: input.baseRevision, baseDocument: base, ...result }),
    changeset: result.changeset,
    tombstones: result.tombstones,
    assets: assets
      .filter(({ path }) => result.assets[path])
      .map(({ path, size }) => ({
        path,
        size,
        sha256: createHash("sha256").update(result.assets[path].bytes).digest("hex"),
        mime: result.assets[path].mime,
      })),
  };
}
