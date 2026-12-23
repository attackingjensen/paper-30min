import { migrateAnnotations } from "../../shared/annotations/migrate.js";
import type { RevisionTransition } from "../project-core.js";
import { readMigrationBase, writeMigratedAnnotationStore } from "./store.js";
import { buildReaderProjection } from "../../shared/reader/projection.js";
import { buildTranslationUnitViews, readerProjectionUnits } from "../../shared/reader/translation-view.js";
import { buildTranslationSelectionIndex } from "../../shared/reader/translation-selection.js";
import { readTranslationProjection } from "../translation/store.js";

export async function inheritAnnotations(input: RevisionTransition) {
  try {
    const previous = await readMigrationBase(input);
    if (previous.hash === null || previous.sidecar.records.length === 0) return;
    const translations: NonNullable<Parameters<typeof migrateAnnotations>[0]["translations"]> = {};
    const projection = buildReaderProjection(input.document);
    for (const record of previous.sidecar.records) {
      const view = record.selection.view;
      if (record.staleReason || view.kind !== "translation" || translations[view.language]) continue;
      const translated = await readTranslationProjection(input.root, input.revisionId, view.language);
      const views = buildTranslationUnitViews(readerProjectionUnits(projection), translated);
      translations[view.language] = {
        index: buildTranslationSelectionIndex(views, projection, translated),
        revision: translated.translationRevision,
      };
    }
    const sidecar = migrateAnnotations({
      sidecar: previous.sidecar,
      base: input.baseDocument,
      current: input.document,
      changeset: input.changeset,
      translations,
    });
    await writeMigratedAnnotationStore(input, sidecar, previous.hash);
  } catch (error) {
    console.warn("批注迁移失败；保留旧侧车并继续发布正文 revision。", error);
  }
}
