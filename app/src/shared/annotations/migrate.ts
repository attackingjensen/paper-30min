import { documentAnchorDependencies, parseDocumentAnchor, type DocumentAnchor } from "../document/anchor.js";
import {
  documentNodeContentFingerprint,
  sentenceSourceDigestInput,
  type DocumentChangeset,
} from "../document/changeset.js";
import type { DocumentTree } from "../document/tree.js";
import { classifyTranslationSelection, type TranslationSelectionIndex } from "../reader/translation-selection.js";
import type { AnnotationSidecar, TextAnnotation } from "./records.js";

export function annotationAnchorMigration(base: DocumentTree, current: DocumentTree, changeset: DocumentChangeset) {
  const removed = new Set(
    changeset.changes.filter((change) => change.status === "removed").map((c) => `${c.nodeType}:${c.nodeId}`),
  );
  return (original: DocumentAnchor): DocumentAnchor | "removed" | "source-changed" => {
    let dependencies;
    try {
      dependencies = documentAnchorDependencies(base, original);
    } catch {
      return "source-changed";
    }
    if (dependencies.some(({ nodeType, nodeId }) => removed.has(`${nodeType}:${nodeId}`))) return "removed";
    let selection: DocumentAnchor = original;
    if (original.kind === "sentence" && current.sentences[original.sentenceId])
      selection = { ...original, unitId: current.sentences[original.sentenceId].unitId };
    else if (original.kind === "atom" && current.atoms[original.atomId])
      selection = { ...original, unitId: current.atoms[original.atomId].unitId };
    else if (original.kind === "range")
      selection = {
        ...original,
        ranges: original.ranges.map((range) => ({
          ...range,
          unitId: current.sentences[range.sentenceId]?.unitId ?? range.unitId,
        })),
      };
    try {
      const next = documentAnchorDependencies(current, selection);
      const keys = new Set(next.map((entry) => `${entry.nodeType}:${entry.nodeId}`));
      const same =
        keys.size === dependencies.length &&
        dependencies.every(({ nodeType, nodeId }) => {
          if (!keys.has(`${nodeType}:${nodeId}`)) return false;
          if (nodeType === "sentence")
            return sentenceSourceDigestInput(base, nodeId) === sentenceSourceDigestInput(current, nodeId);
          return (
            documentNodeContentFingerprint(base, nodeType, nodeId) ===
            documentNodeContentFingerprint(current, nodeType, nodeId)
          );
        });
      if (!same) return "source-changed";
      parseDocumentAnchor(current, selection);
      return selection;
    } catch {
      return "source-changed";
    }
  };
}

/** 只沿稳定节点身份迁移。已失效记录保留原选区和基线，等待用户处理。 */
export function migrateAnnotations(input: {
  sidecar: AnnotationSidecar;
  base: DocumentTree;
  current: DocumentTree;
  changeset: DocumentChangeset;
  translations?: Partial<Record<"zh" | "en", { index: TranslationSelectionIndex; revision: string | null }>>;
}): AnnotationSidecar {
  const { sidecar, base, current, changeset } = input;
  if (sidecar.revisionId !== changeset.baseRevision || base.paperId !== current.paperId)
    throw new Error("批注迁移基线不匹配。");
  const migrateAnchor = annotationAnchorMigration(base, current, changeset);
  const migrate = (record: TextAnnotation): TextAnnotation => {
    if (record.staleReason) return record;
    if (record.selection.baseRevision !== sidecar.revisionId) return { ...record, staleReason: "source-changed" };
    const anchors: DocumentAnchor[] = [];
    for (const anchor of record.selection.originalAnchors) {
      const next = migrateAnchor(anchor);
      if (typeof next === "string") return { ...record, staleReason: next };
      anchors.push(next);
    }
    const view = record.selection.view;
    if (view.kind === "translation") {
      const translation = input.translations?.[view.language];
      if (!translation) throw new Error("批注迁移缺少对应语言投影。");
      const ranges = view.ranges.map((range) => ({
        ...range,
        unitId: current.sentences[range.sentenceId]?.unitId ?? range.unitId,
      }));
      const status = classifyTranslationSelection(translation.index, translation.revision, {
        ranges,
        quote: view.quote,
        translationRevision: view.translationRevision,
      });
      if (status.status === "removed") return { ...record, staleReason: "removed" };
      if (status.status !== "active" || !status.translationRevision)
        return { ...record, staleReason: "translation-changed" };
      return {
        ...record,
        selection: {
          baseRevision: changeset.revisionId,
          originalAnchors: anchors,
          view: { ...view, ranges, translationRevision: status.translationRevision, quote: status.quote },
        },
      };
    }
    return {
      ...record,
      selection: { ...record.selection, originalAnchors: anchors, baseRevision: changeset.revisionId },
    };
  };
  return { formatVersion: 1, revisionId: changeset.revisionId, records: sidecar.records.map(migrate) };
}
