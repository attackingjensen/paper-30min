import Type from "typebox";
import Schema from "typebox/schema";
import { IdSchema } from "../../shared/document/anchor";
import { replayMergeResolutions, type DocumentMergeResult } from "../../shared/document/merge";
import type { DocumentTree } from "../../shared/document/tree";
import type { SourcePreview } from "./ConflictHost";

const sourceSchema = Type.Object({
  version: Type.Literal(1),
  view: Type.String(),
  source: Type.Union([
    Type.Object({ kind: Type.Literal("arxiv"), canonicalId: Type.String() }),
    Type.Object({ kind: Type.Literal("pdf"), parseBatchId: Type.String(), label: Type.String() }),
  ]),
  baseRevision: IdSchema,
  revisionId: IdSchema,
  sourceSnapshotId: IdSchema,
  conflicts: Type.Array(
    Type.Object({ id: Type.String(), current: Type.String(), candidate: Type.String(), unitIds: Type.Array(IdSchema) }),
  ),
  resolutions: Type.Record(Type.String(), Type.Union([Type.Literal("current"), Type.Literal("candidate")])),
});

export const sourceValidator = Schema.Compile(sourceSchema);
export type SourceDraft = Type.Static<typeof sourceSchema> & { id: string };

export function snapshotText(value: unknown, tree: DocumentTree | null): string {
  if (value === null || value === undefined) return "（该方不存在此内容）";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((entry) => snapshotText(entry, tree)).join("\n");
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.sentences)) {
      return (record.sentences as Array<Record<string, unknown>>)
        .map((sentence) => {
          const content = sentence.content;
          if (!Array.isArray(content)) return "";
          return (content as Array<Record<string, unknown>>)
            .map((part) =>
              part.kind === "text"
                ? String(part.text ?? "")
                : part.kind === "atom" && part.content && typeof part.content === "object"
                  ? String((part.content as Record<string, unknown>).text ?? "")
                  : "",
            )
            .join("");
        })
        .join(" ");
    }
    if (record.kind === "figure") {
      const asset = record.asset as Record<string, unknown> | null;
      return asset ? `图片资产 ${String(asset.path)}（${String(asset.mime)}）` : "（无资产）";
    }
    if (record.kind === "unit" && typeof record.unitId === "string" && tree) {
      const unit = tree.units[record.unitId];
      if (unit)
        return unit.sentenceIds
          .map((sentenceId) => {
            const sentence = tree.sentences[sentenceId];
            return sentence.content
              .map((part) => (part.kind === "text" ? part.text : tree.atoms[part.atomId].text))
              .join("");
          })
          .join(" ");
    }
    if (typeof record.title === "string") return `章节「${record.title}」`;
    if (typeof record.text === "string") return record.text;
    if (typeof record.path === "string") return String(record.path);
    return JSON.stringify(value, null, 1).slice(0, 600);
  }
  return String(value);
}

function summary(candidate: DocumentMergeResult) {
  return candidate.conflicts.map((conflict) => ({
    id: conflict.id,
    current: snapshotText(conflict.current, candidate.current),
    candidate: snapshotText(conflict.candidate, candidate.sourceBase),
    unitIds: conflict.anchors.flatMap((anchor) => ("unitId" in anchor ? [anchor.unitId] : [])),
  }));
}

export function sourceDraft(view: string, { source, candidate }: SourcePreview, previous?: SourceDraft): SourceDraft {
  const { baseRevision, revisionId, sourceSnapshotId, conflicts, resolutions } = candidate;
  return {
    id: previous?.id ?? crypto.randomUUID(),
    version: 1,
    view,
    source,
    baseRevision,
    revisionId,
    sourceSnapshotId,
    conflicts: summary(candidate),
    resolutions: Object.fromEntries(conflicts.flatMap(({ id }) => (resolutions[id] ? [[id, resolutions[id]]] : []))),
  };
}

export function restoreSource(draft: SourceDraft, preview: SourcePreview, revision: string): SourcePreview {
  const { candidate } = preview;
  if (
    revision !== draft.baseRevision ||
    candidate.baseRevision !== draft.baseRevision ||
    candidate.revisionId !== draft.revisionId ||
    candidate.sourceSnapshotId !== draft.sourceSnapshotId
  )
    throw new Error("正文或来源候选已变化。请对照草稿重新选择。");
  const merged = replayMergeResolutions(candidate, draft.resolutions);
  if (JSON.stringify(summary(merged)) !== JSON.stringify(draft.conflicts))
    throw new Error("合并结果已变化，请重新核对。");
  return { ...preview, candidate: { ...candidate, ...merged } };
}
