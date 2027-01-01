import type { SourceDraft } from "./source-draft";
import { blockUnits } from "../../shared/document/anchor";
import {
  unitEditText,
  unitLogicalText,
  type AtomEdit,
  type CorrectionPreview,
  type DocumentCorrection,
} from "../../shared/document/correction";
import type { DocumentTree } from "../../shared/document/tree";

export interface CorrectionTarget {
  id: string;
  blockIndex: number;
  label: string;
  text: string;
  kind: "unit" | "figure";
}

function excerpt(tree: DocumentTree, id: string) {
  const text = unitLogicalText(tree, id);
  return text.length > 140 ? text.slice(0, 140) + "…" : text;
}

export function correctionTargets(tree: DocumentTree) {
  const targets: CorrectionTarget[] = [];
  let figure = 0;
  let unit = 0;
  for (const [blockIndex, block] of tree.blocks.entries()) {
    if (block.kind === "figure") {
      targets.push({
        id: block.id,
        blockIndex,
        kind: "figure",
        label: `图片 ${++figure}`,
        text: block.captionUnitId ? excerpt(tree, block.captionUnitId) : (block.warning ?? "无图注"),
      });
    }
    for (const id of blockUnits(block)) {
      targets.push({ id, blockIndex, kind: "unit", label: `第 ${++unit} 段`, text: excerpt(tree, id) || "空段落" });
    }
  }
  return targets;
}

export type CorrectionOperation =
  | { type: "unit-split"; parts: string[] }
  | { type: "unit-delete" }
  | { type: "unit-merge"; target: CorrectionTarget; previous: boolean }
  | { type: "unit-move"; target: CorrectionTarget; position: "before" | "after" | null }
  | { type: "figure-asset"; file: File };

type DraftPreview = Omit<CorrectionPreview, "document"> & {
  edits: DocumentCorrection[];
  revisedText: string | null;
  order: { label: string; text: string; current: boolean }[] | null;
  image?: Blob;
};

export interface CorrectionAtomEditorDraft {
  atomId: string;
  text: string;
  value: string;
  format: "latex" | "mathml" | "text";
}

export interface CorrectionDraft {
  baseRevision: string;
  text: string;
  atoms: AtomEdit[];
  operation: CorrectionOperation | null;
  atomEditor: CorrectionAtomEditorDraft | null;
  preview: DraftPreview | null;
}

export async function draftCorrections(
  tree: DocumentTree,
  targetId: string,
  draft: CorrectionDraft,
): Promise<DocumentCorrection[]> {
  const { operation, text, atoms } = draft;
  if (operation?.type === "figure-asset") {
    const { file } = operation;
    if (!file.size || file.size > 32 * 1024 * 1024) throw new Error("请选用不超过 32 MiB 的非空图片。");
    if (!["image/png", "image/jpeg"].includes(file.type)) throw new Error("请选择 PNG 或 JPEG 图片。");
    const bytes = new Uint8Array(await file.arrayBuffer());
    return [{ type: operation.type, blockId: targetId, bytes, mime: file.type }];
  }
  const unitId = targetId;
  const original = unitEditText(tree, unitId);
  const expected = operation?.type === "unit-split" ? operation.parts.join(" ") : text;
  const edits: DocumentCorrection[] = [];
  if (expected !== original) edits.push({ type: "unit-text", unitId, expected: original, text: expected });
  edits.push(...atoms);
  if (!operation) return edits;
  const { type } = operation;
  switch (type) {
    case "unit-split":
    case "unit-delete":
      edits.push({ ...operation, unitId, expected });
      break;
    case "unit-merge": {
      const other = operation.target.id;
      const unitIds = operation.previous ? [other, unitId] : [unitId, other];
      edits.push({ type, unitIds, expected: unitIds.map((id) => (id === unitId ? expected : unitEditText(tree, id))) });
      break;
    }
    case "unit-move":
      if (!operation.position) throw new Error("请选择移到目标段落之前或之后。");
      edits.push(
        operation.position === "before"
          ? { type, unitId, beforeUnitId: operation.target.id }
          : { type, unitId, afterUnitId: operation.target.id },
      );
  }
  return edits;
}

export function draftPreview(
  { document, ...summary }: CorrectionPreview,
  edits: DocumentCorrection[],
  targetId: string,
): DraftPreview {
  const operation = edits.at(-1);
  const unitId =
    operation?.type === "unit-merge"
      ? summary.changeset.changes.find((entry) => entry.nodeType === "unit" && entry.status === "added")!.nodeId
      : targetId;
  const revisedText = document.units[unitId]
    ? unitLogicalText(document, unitId)
    : operation?.type === "unit-split"
      ? operation.parts.join("\n\n")
      : null;
  let order: DraftPreview["order"] = null;
  if (operation?.type === "unit-move" || operation?.type === "unit-merge") {
    const position = document.blocks.findIndex((block) => block.kind === "unit" && block.unitId === unitId);
    const start = Math.max(0, position - 1);
    order = document.blocks.slice(start, position + 2).map((block, offset) => {
      const relative = start + offset - position;
      const content =
        block.kind === "unit"
          ? relative === 0
            ? revisedText
            : excerpt(document, block.unitId)
          : { figure: "图片", formula: "公式", raw: "原始片段", table: "表格" }[block.kind];
      const section = document.sections[block.sectionId].title;
      return {
        label: relative === 0 ? "本段" : relative < 0 ? "上一项" : "下一项",
        text: `${section ? section + " · " : ""}${content}`,
        current: relative === 0,
      };
    });
  }
  return { ...summary, edits, revisedText, order };
}

export class CorrectionDrafts {
  constructor(readonly view: string) {}
  readonly sources = new Map<string, SourceDraft>();
  readonly ids = new Map<string, string>();
  private readonly drafts = new Map<string, CorrectionDraft>();
  private readonly listeners = new Set<() => void>();
  private active: string | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  selectedTarget = () => this.active;
  get(id: string) {
    return this.drafts.get(id);
  }
  get size() {
    return this.drafts.size;
  }
  targets() {
    return this.drafts.keys();
  }
  changeSource(revision: string, draft?: SourceDraft) {
    if (draft) this.sources.set(revision, draft);
    else this.sources.delete(revision);
    for (const listener of this.listeners) listener();
  }
  select(id: string | null) {
    this.active = id;
    for (const listener of this.listeners) listener();
  }
  save(id: string, draft: CorrectionDraft) {
    if (!this.ids.has(id)) this.ids.set(id, crypto.randomUUID());
    this.drafts.set(id, draft);
    for (const listener of this.listeners) listener();
  }
  discard(id: string) {
    this.drafts.delete(id);
    this.ids.delete(id);
    this.select(this.active === id ? null : this.active);
  }
}
