import type { DocumentAnchor } from "../document/anchor.js";

export interface TextAnnotation {
  id: string;
  kind: "highlight" | "note";
  selection: DocumentAnchor;
  comment: string;
  createdRevision: string;
  createdAt: string;
  updatedAt: string;
  staleReason?: "source-changed" | "translation-changed" | "removed";
}

interface EditComment {
  expectedUpdatedAt: string;
  comment: string;
  updatedAt: string;
}

/** 更新纯文本批注；保留锚点、创建事实及迁移状态，并拒绝覆盖并发修改。 */
export function editAnnotationComment(record: TextAnnotation, edit: EditComment): TextAnnotation {
  if (record.updatedAt !== edit.expectedUpdatedAt) throw new Error("批注基线冲突，请重新读取后再编辑。");
  if (record.kind === "note" && !edit.comment.trim()) throw new Error("批注不能为空。");
  if (edit.comment.length > 100_000) throw new Error("批注超出 100,000 字符上限。");
  if (!Number.isFinite(Date.parse(edit.updatedAt))) throw new Error("更新时间无效。");
  return { ...record, comment: edit.comment, updatedAt: edit.updatedAt };
}
