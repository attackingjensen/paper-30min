import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { annotationAnchorMigration } from "../shared/annotations/migrate.js";
import type { CorrectionPreview } from "../shared/document/correction.js";
import { readAnnotationStore } from "./annotations/store.js";
import { prepareDocumentCorrections } from "./document/correction.js";
import { readVerificationRecords } from "./pdf/verification.js";
import { readManagedJson, type RevisionTransition } from "./project-core.js";
import { indexBudget } from "./translation/files.js";
import { maximumUnitBytes } from "./translation/model-io.js";
import { parseTranslationIndex, parseTranslationSectionFile, sentenceSourceDigest } from "./translation/store.js";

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
  const redirectedReferences = Object.values(document.atoms).flatMap((atom) =>
    "targetUnitId" in atom && atom.targetUnitId && !base.units[atom.targetUnitId]
      ? [{ id: atom.id, kind: atom.kind, text: atom.text, targetUnitId: atom.targetUnitId }]
      : [],
  );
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
  const removedSections = new Set(
    Object.values(base.sections)
      .filter(({ id, title }) => !document.sections[id] && title.trim())
      .map(({ id }) => id),
  );
  const translated = async (language: "zh" | "en") => {
    const titles: NonNullable<CorrectionPreview["impact"]["removedTitleTranslations"]> = [];
    let count = 0;
    if (!sentences.size && !removedSections.size) return { count, titles };
    const directory = `.paper30min/revisions/${revision}/translations/${language}`;
    let index;
    try {
      const { value } = await readManagedJson(root, `${directory}/index.json`, "译文索引", indexBudget);
      index = parseTranslationIndex(value, revision, language);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { count, titles };
      throw error;
    }
    for (const entry of index.sections ?? []) {
      if (!removedSections.has(entry.sectionId)) continue;
      const { value } = await readManagedJson(root, `${directory}/${entry.file}`, "章节译文", maximumUnitBytes);
      const { title } = parseTranslationSectionFile(value, entry);
      if (!title) continue;
      if (createHash("sha256").update(title.content).digest("hex") !== title.translationSha256)
        throw new Error("章节标题译文摘要不符。");
      titles.push({ sectionId: entry.sectionId, language, title: title.content });
    }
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
    return { count, titles };
  };
  const [notes, verification, translations] = await Promise.all([
    annotations.catch(() => null),
    verifications.catch(() => null),
    Promise.all([translated("zh"), translated("en")]).catch(() => null),
  ]);
  return {
    anchors: affected.size,
    annotations: notes,
    ...(redirectedReferences.length ? { redirectedReferences } : {}),
    verifications: verification,
    translatedSentences: translations ? translations[0].count + translations[1].count : sentences.size ? null : 0,
    ...(removedSections.size
      ? { removedTitleTranslations: translations?.flatMap(({ titles }) => titles) ?? null }
      : {}),
  };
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
