import { migrateAnnotations } from "../../shared/annotations/migrate.js";
import type { DocumentChangeset } from "../../shared/document/changeset.js";
import type { DocumentTree } from "../../shared/document/tree.js";
import { openProject, readRevisionDocument, type ProjectCommitHooks } from "../project-core.js";
import { readAnnotationStore, writeMigratedAnnotationStore } from "./store.js";
import { buildReaderProjection } from "../../shared/reader/projection.js";
import { buildTranslationUnitViews, readerProjectionUnits } from "../../shared/reader/translation-view.js";
import { buildTranslationSelectionIndex } from "../../shared/reader/translation-selection.js";
import { readTranslationProjection } from "../translation/store.js";

/**
 * Migrate native annotations before a new revision becomes current. A sidecar
 * failure is non-fatal to document publication: the old sidecar remains the
 * recoverable source of truth and the record is never attached by similarity.
 */
export function annotationInheritCommitHooks(input: {
  root: string;
  baseRevision: string | null;
  revisionId: string;
  document: DocumentTree;
  changeset: DocumentChangeset;
}): ProjectCommitHooks {
  return {
    onCommitPoint: async (point) => {
      if (point !== "before-current-replace" || input.baseRevision === null) return;
      try {
        const opened = await openProject(input.root);
        const base = await readRevisionDocument(opened.root, input.baseRevision, "document");
        const previous = await readAnnotationStore(opened.root, input.baseRevision);
        if (previous.sidecar.records.length === 0) return;
        const translations: NonNullable<Parameters<typeof migrateAnnotations>[0]["translations"]> = {};
        const projection = buildReaderProjection(input.document);
        for (const record of previous.sidecar.records) {
          const view = record.selection.view;
          if (record.staleReason || view.kind !== "translation" || translations[view.language]) continue;
          const translated = await readTranslationProjection(opened.root, input.revisionId, view.language);
          const views = buildTranslationUnitViews(readerProjectionUnits(projection), translated);
          translations[view.language] = {
            index: buildTranslationSelectionIndex(views, projection, translated),
            revision: translated.translationRevision,
          };
        }
        const sidecar = migrateAnnotations({
          sidecar: previous.sidecar,
          base,
          current: input.document,
          changeset: input.changeset,
          translations,
        });
        await writeMigratedAnnotationStore(opened.root, input.baseRevision, sidecar, previous.hash!);
      } catch (error) {
        console.warn("批注迁移失败；保留旧侧车并继续发布正文 revision。", error);
      }
    },
  };
}
