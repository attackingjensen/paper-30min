import Type from "typebox";
import Schema from "typebox/schema";
import { IdSchema } from "../document/anchor.js";
import { ReaderSelectionSchema, type ReaderSelection } from "../reader/reader-selection.js";

export interface TextAnnotation {
  id: string;
  kind: "highlight" | "note";
  selection: ReaderSelection;
  comment: string;
  createdRevision: string;
  createdAt: string;
  updatedAt: string;
  staleReason?: "source-changed" | "translation-changed" | "removed";
}

const timestamp = Type.String({ minLength: 1, maxLength: 40 });
const annotationSchema = Type.Object(
  {
    id: IdSchema,
    kind: Type.Union([Type.Literal("highlight"), Type.Literal("note")]),
    selection: ReaderSelectionSchema,
    comment: Type.String({ maxLength: 100_000 }),
    createdRevision: IdSchema,
    createdAt: timestamp,
    updatedAt: timestamp,
    staleReason: Type.Optional(
      Type.Union([Type.Literal("source-changed"), Type.Literal("translation-changed"), Type.Literal("removed")]),
    ),
  },
  { additionalProperties: false },
);
const sidecarSchema = Schema.Compile(
  Type.Object(
    { formatVersion: Type.Literal(1), revisionId: IdSchema, records: Type.Array(annotationSchema) },
    { additionalProperties: false },
  ),
);
export interface AnnotationSidecar {
  formatVersion: 1;
  revisionId: string;
  records: TextAnnotation[];
}

/** 校验磁盘侧车结构和所属 revision，损坏数据必须由调用方显式处理。 */
export function parseAnnotationSidecar(value: unknown, revisionId: string): AnnotationSidecar {
  if (!sidecarSchema.Check(value)) throw new Error("批注侧车结构无效。");
  if (value.revisionId !== revisionId) throw new Error("批注侧车 revision 不匹配。");
  const ids = new Set<string>();
  for (const record of value.records) {
    if (ids.has(record.id)) throw new Error("批注 ID 重复。");
    ids.add(record.id);
    if (record.kind === "note" && !record.comment.trim()) throw new Error("批注不能为空。");
    if (!Number.isFinite(Date.parse(record.createdAt)) || !Number.isFinite(Date.parse(record.updatedAt)))
      throw new Error("批注时间无效。");
  }
  return value;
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
