import { randomUUID } from "node:crypto";
import Schema from "typebox/schema";
import { ReaderSelectionSchema } from "../../shared/reader/reader-selection.js";
import { documentAnchorDependencies } from "../../shared/document/anchor.js";
import { editAnnotationComment } from "../../shared/annotations/records.js";
import type { AnnotationMutation } from "../../shared/annotations/commands.js";
import { buildReaderProjection } from "../../shared/reader/projection.js";
import { buildTranslationUnitViews, readerProjectionUnits } from "../../shared/reader/translation-view.js";
import { buildTranslationSelectionIndex, translationQuote } from "../../shared/reader/translation-selection.js";
import { canonical } from "../../shared/canonical-json.js";
import { openProject, readCurrentContent } from "../project-core.js";
import { readTranslationProjection } from "../translation/store.js";
import { readAnnotationStore, writeAnnotationStore } from "./store.js";

const selectionSchema = Schema.Compile(ReaderSelectionSchema);

/** Validate renderer selections against the current document and translation. */
export async function validateSelection(
  root: string,
  value: unknown,
  current?: Awaited<ReturnType<typeof readCurrentContent>>,
) {
  if (!selectionSchema.Check(value)) throw new Error("批注选区结构无效。");
  const opened = current ?? (await readCurrentContent(root, value.baseRevision));
  if (opened.revision.revisionId !== value.baseRevision) throw new Error("批注选区 revision 已变化。");
  const tree = opened.documents.document;
  const sentences = new Set(
    value.originalAnchors.flatMap((anchor) =>
      documentAnchorDependencies(tree, anchor)
        .filter((dependency) => dependency.nodeType === "sentence")
        .map((dependency) => dependency.nodeId),
    ),
  );
  if (value.view.kind === "translation") {
    const view = value.view;
    const translated = await readTranslationProjection(opened.root, value.baseRevision, view.language);
    if (translated.translationRevision !== view.translationRevision) throw new Error("批注译文 revision 已变化。");
    if (view.ranges.some((range) => !sentences.has(range.sentenceId))) throw new Error("译文选区不属于原文锚点。");
    const projection = buildReaderProjection(tree);
    const index = buildTranslationSelectionIndex(
      buildTranslationUnitViews(readerProjectionUnits(projection), translated),
      projection,
      translated,
    );
    if (canonical(translationQuote(index, view.ranges)) !== canonical(view.quote))
      throw new Error("译文选区 quote 不匹配。");
    if (view.ranges.some((range) => index.sentences.get(range.sentenceId)?.status !== "ready"))
      throw new Error("译文选区已过期。");
    return { selection: value, tree, translation: { language: view.language, index } };
  }
  return { selection: value, tree };
}

/** The sidecar hash protects the complete read/modify/write against concurrent edits. */
export async function mutateAnnotation(
  root: string,
  revisionId: string,
  mutation: AnnotationMutation,
  guard?: { expectedHash: string | null; beforeCommit: () => Promise<void>; signal?: AbortSignal },
) {
  const opened = await openProject(root);
  if (opened.currentRevision?.revisionId !== revisionId) throw new Error("批注 revision 已变化。");
  const { sidecar, hash } = await readAnnotationStore(opened.root, revisionId);
  if (guard && guard.expectedHash !== hash) throw new Error("批注记录已变化，本次输入已保留，请重新确认。");
  const now = new Date().toISOString();
  if (mutation.action === "create") {
    if (mutation.kind !== "highlight" && mutation.kind !== "note") throw new Error("批注类型无效。");
    if (
      typeof mutation.comment !== "string" ||
      mutation.comment.length > 100_000 ||
      (mutation.kind === "note" && !mutation.comment.trim())
    )
      throw new Error("批注内容无效。");
    const { selection } = await validateSelection(opened.root, mutation.selection);
    sidecar.records.push({
      id: randomUUID(),
      kind: mutation.kind,
      selection,
      comment: mutation.comment,
      createdRevision: revisionId,
      createdAt: now,
      updatedAt: now,
    });
  } else if (mutation.action === "edit" || mutation.action === "delete") {
    const index = sidecar.records.findIndex((record) => record.id === mutation.id);
    const record = sidecar.records[index];
    if (!record || record.updatedAt !== mutation.expectedUpdatedAt) throw new Error("批注基线冲突，请重新读取。");
    if (mutation.action === "delete") sidecar.records.splice(index, 1);
    else {
      if (typeof mutation.comment !== "string") throw new Error("批注内容无效。");
      const updatedAt = new Date(Math.max(Date.now(), Date.parse(record.updatedAt) + 1)).toISOString();
      sidecar.records[index] = editAnnotationComment(record, {
        expectedUpdatedAt: mutation.expectedUpdatedAt,
        comment: mutation.comment,
        updatedAt,
      });
    }
  } else throw new Error("批注操作无效。");
  return writeAnnotationStore(opened.root, sidecar, hash, guard);
}
