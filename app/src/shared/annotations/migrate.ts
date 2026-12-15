import { documentAnchorDependencies, parseDocumentAnchor, type DocumentAnchor } from "../document/anchor.js";
import {
  documentNodeContentFingerprint,
  sentenceSourceDigestInput,
  type DocumentChangeset,
} from "../document/changeset.js";
import type { DocumentTree } from "../document/tree.js";
import type { AnnotationSidecar, TextAnnotation } from "./records.js";

/** 只沿稳定节点身份迁移。已失效记录保留原选区和基线，等待用户处理。 */
export function migrateAnnotations(input: {
  sidecar: AnnotationSidecar;
  base: DocumentTree;
  current: DocumentTree;
  changeset: DocumentChangeset;
}): AnnotationSidecar {
  const { sidecar, base, current, changeset } = input;
  if (sidecar.revisionId !== changeset.baseRevision || base.paperId !== current.paperId)
    throw new Error("批注迁移基线不匹配。");
  const removed = new Set(
    changeset.changes.filter((change) => change.status === "removed").map((c) => `${c.nodeType}:${c.nodeId}`),
  );
  const migrate = (record: TextAnnotation): TextAnnotation => {
    if (record.staleReason) return record;
    let dependencies;
    try {
      dependencies = documentAnchorDependencies(base, record.selection);
    } catch {
      return { ...record, staleReason: "source-changed" };
    }
    if (dependencies.some(({ nodeType, nodeId }) => removed.has(`${nodeType}:${nodeId}`)))
      return { ...record, staleReason: "removed" };
    const original = record.selection;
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
      if (!same) return { ...record, staleReason: "source-changed" };
      parseDocumentAnchor(current, selection);
      return { ...record, selection, baseRevision: changeset.revisionId };
    } catch {
      return { ...record, staleReason: "source-changed" };
    }
  };
  return { formatVersion: 1, revisionId: changeset.revisionId, records: sidecar.records.map(migrate) };
}
