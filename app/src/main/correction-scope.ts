import Type, { type Static } from "typebox";
import { blockUnits, IdSchema } from "../shared/document/anchor.js";
import { atomPlaceholderToken, unitEditText, type DocumentCorrection } from "../shared/document/correction.js";
import type { DocumentTree } from "../shared/document/tree.js";
import type { ChatSelection } from "../shared/chat-selection.js";

const strict = { additionalProperties: false };
const digest = Type.String({ pattern: "^[a-f0-9]{64}$" });
export const proposalParameters = Type.Object(
  {
    edit: Type.Union([
      Type.Object(
        {
          type: Type.Literal("unit-text"),
          unitId: IdSchema,
          start: Type.Integer({ minimum: 0 }),
          expected: Type.String({ minLength: 1 }),
          text: Type.String(),
        },
        strict,
      ),
      Type.Object(
        { type: Type.Literal("unit-merge"), unitIds: Type.Array(IdSchema, { minItems: 2, uniqueItems: true }) },
        strict,
      ),
      Type.Object(
        {
          type: Type.Literal("unit-move"),
          unitId: IdSchema,
          position: Type.Union([Type.Literal("before"), Type.Literal("after")]),
          anchorId: IdSchema,
        },
        strict,
      ),
      Type.Object({ type: Type.Literal("figure-asset"), blockId: IdSchema, sha256: digest }, strict),
    ]),
    evidenceIds: Type.Optional(Type.Array(IdSchema, { minItems: 1, maxItems: 1000, uniqueItems: true })),
  },
  strict,
);

type Edit = Static<typeof proposalParameters>["edit"];
type Figure = Extract<DocumentTree["blocks"][number], { kind: "figure" }>;
type Asset = NonNullable<Figure["asset"]>;
export type StoredEdit =
  | Extract<DocumentCorrection, { type: "unit-text" | "unit-move" | "unit-merge" }>
  | {
      type: "figure-asset";
      blockId: string;
      asset: Asset;
    };

function editOffset(tree: DocumentTree, unitId: string, sentenceId: string, offset: number) {
  let position = 0;
  for (const id of tree.units[unitId].sentenceIds) {
    for (const part of tree.sentences[id].content) {
      const length = part.kind === "text" ? part.text.length : 1;
      if (id === sentenceId) {
        if (offset === 0) return position;
        if (offset < length) return position + offset;
        offset -= length;
      }
      position += part.kind === "text" ? length : atomPlaceholderToken(part.atomId).length;
    }
    if (id === sentenceId) return position;
  }
  throw new Error("句子已不在原单元。");
}

export function correctionScope(
  { document: tree, sourceBase }: { document: DocumentTree; sourceBase: DocumentTree },
  selections: readonly ChatSelection[],
) {
  const units: { unitId: string; start: number; expected: string; whole: boolean; sourceAliases?: string[] }[] = [];
  const figures: { blockId: string; current: Asset | null; original?: Asset | null }[] = [];
  function unit(unitId: string, start = 0, end?: number) {
    const text = unitEditText(tree, unitId);
    const expected = text.slice(start, end);
    units.push({
      unitId,
      start,
      expected,
      whole: expected === text,
      sourceAliases: sourceBase.units[unitId]?.sourceAliases,
    });
  }
  for (const item of selections) {
    for (const anchor of item.selection.originalAnchors) {
      if (anchor.kind === "block") {
        const block = tree.blocks.find((entry) => entry.id === anchor.blockId)!;
        for (const id of blockUnits(block)) unit(id);
        if (block.kind === "figure") {
          const original = sourceBase.blocks.find((entry) => entry.id === block.id);
          figures.push({
            blockId: block.id,
            current: block.asset,
            original: original?.kind === "figure" ? original.asset : null,
          });
        }
      }
      if (anchor.kind === "range") {
        for (const [unitId, ranges] of Map.groupBy(anchor.ranges, (range) => range.unitId)) {
          const first = ranges[0],
            last = ranges.at(-1)!;
          unit(
            unitId,
            editOffset(tree, unitId, first.sentenceId, first.start),
            editOffset(tree, unitId, last.sentenceId, last.end),
          );
        }
      }
    }
  }
  return { units, figures };
}

export function scopedEdit(tree: DocumentTree, scope: ReturnType<typeof correctionScope>, edit: Edit): StoredEdit {
  const whole = (id: string) => {
    const unit = scope.units.find((item) => item.unitId === id && item.whole);
    if (!unit) throw new Error("结构修正须完整选中所有参与段落，包括移动落点。");
    return unit.expected;
  };
  switch (edit.type) {
    case "unit-text": {
      const { unitId, start, expected, text } = edit;
      if (!scope.units.some((item) => item.unitId === unitId && item.start === start && item.expected === expected))
        throw new Error("只能替换本轮选中的原文，位置与摘录必须相符。");
      if (expected === text) throw new Error("文字没有变化。");
      const before = unitEditText(tree, unitId);
      return {
        type: edit.type,
        unitId,
        expected: before,
        text: before.slice(0, start) + text + before.slice(start + expected.length),
      };
    }
    case "unit-merge":
      return { ...edit, expected: edit.unitIds.map(whole) };
    case "unit-move": {
      whole(edit.unitId);
      whole(edit.anchorId);
      return {
        type: edit.type,
        unitId: edit.unitId,
        ...(edit.position === "before" ? { beforeUnitId: edit.anchorId } : { afterUnitId: edit.anchorId }),
      };
    }
    case "figure-asset": {
      const target = scope.figures.find((item) => item.blockId === edit.blockId);
      const asset = [target?.original, ...scope.figures.map((item) => item.current)].find(
        (item) => item?.sha256 === edit.sha256,
      );
      if (!target || !asset) throw new Error("只能为所选图片恢复原图或换用本轮选中的图片。");
      return { type: edit.type, blockId: edit.blockId, asset };
    }
  }
}
