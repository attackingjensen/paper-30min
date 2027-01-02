// 译文精确选区（SPEC-translation §5.4/§10，paper-30min-crd.4）：
// 语言视图选区只覆盖 ready/stale 译文片段（译文逻辑偏移，atom 占一位）；
// gap 句保留在读取顺序中但不进入可选句子集——原文锚点不冒充译文 range，
// 跨 gap 的选区不产出伪连续 ranges。quote 口径与原文 createRangeAnchor 一致
// （UTF-16 逻辑位、atom 展开权威文本、32 位前后文），供重基校验复用。
import type { ReaderProjection } from "./projection.js";
import type { SelectionIndex, SentenceInfo } from "./selection.js";
import type { TranslationSentenceView, TranslationUnitView } from "./translation-view.js";

interface TranslationSentenceInfo extends SentenceInfo {
  status: "ready" | "stale";
  sentence: TranslationSentenceView;
}

export interface TranslationSelectionIndex {
  sentences: Map<string, TranslationSentenceInfo>;
  blocks: SelectionIndex["blocks"];
  order: Map<string, number>;
}

type SelectionRange = { unitId: string; sentenceId: string; start: number; end: number };

const quoteContextLength = 32;

/** 按语言视图构建译文选区索引。projection 提供块结构（公式/图片等无 unit
 * 块的降级判定与原文一致）；省略时只做句内与同视图跨句映射。
 */
export function buildTranslationSelectionIndex(
  views: readonly TranslationUnitView[],
  projection?: ReaderProjection,
): TranslationSelectionIndex {
  const index: TranslationSelectionIndex = {
    sentences: new Map(),
    blocks: new Map(),
    order: new Map(),
  };
  for (const view of views) {
    for (const sentence of view.sentences) {
      index.order.set(sentence.sentenceId, index.order.size);
      if (sentence.status === "gap") continue;
      let length = 0;
      const textParts: Array<{ start: number; end: number }> = [];
      for (const part of sentence.parts) {
        if (part.kind === "text") textParts.push({ start: part.start, end: part.end });
        length = part.end;
      }
      index.sentences.set(sentence.sentenceId, {
        unitId: view.unitId,
        length,
        textParts,
        status: sentence.status,
        sentence,
      });
    }
  }
  if (projection) {
    for (const item of projection.items) {
      const sentenceIds: string[] = [];
      const collect = (unit: { sentences: Array<{ sentenceId: string }> } | null) => {
        if (unit) sentenceIds.push(...unit.sentences.map((sentence) => sentence.sentenceId));
      };
      if (item.kind === "unit") collect(item);
      else if (item.kind === "figure") collect(item.caption);
      else if (item.kind === "table") {
        collect(item.caption);
        for (const row of item.rows) for (const cell of row) collect(item.cells[cell.unitId]);
      }
      index.blocks.set(item.blockId, { blockId: item.blockId, sentenceIds });
    }
  }
  return index;
}

function logicalSlice(sentence: TranslationSentenceView, start: number, end: number): string {
  let text = "";
  for (const part of sentence.parts) {
    if (part.start >= end) break;
    if (part.kind === "text") {
      if (start < part.end && end > part.start)
        text += part.text.slice(Math.max(0, start - part.start), Math.min(part.text.length, end - part.start));
    } else if (start <= part.start && part.start < end) {
      text += part.atom.text;
    }
  }
  return text;
}

function invalid(message: string): never {
  throw new Error(`译文选区无效：${message}`);
}

/** 译文 quote 快照：校验父子关系与逻辑边界后截取文本与前后文。
 * 越界/空 range/不在可选集显式拒绝，不静默截断或近似。 */
export function translationQuote(
  index: TranslationSelectionIndex,
  ranges: readonly SelectionRange[],
): { text: string; before: string; after: string } {
  if (ranges.length === 0) invalid("至少需要一个 range。");
  let previousOrder = -1;
  for (const range of ranges) {
    const info = index.sentences.get(range.sentenceId) ?? invalid(`句子不在译文选区集：${range.sentenceId}。`);
    if (info.unitId !== range.unitId) invalid("选区句子的父子关系不一致。");
    if (range.start >= range.end || range.end > info.length) invalid(`选区偏移超出句子逻辑边界：${range.sentenceId}。`);
    const order = index.order.get(range.sentenceId)!;
    if (order <= previousOrder) invalid("多个选区必须按阅读顺序排列，且每句至多一个范围。");
    previousOrder = order;
  }
  const first = ranges[0];
  const last = ranges[ranges.length - 1];
  const firstInfo = index.sentences.get(first.sentenceId)!;
  const lastInfo = index.sentences.get(last.sentenceId)!;
  return {
    text: ranges
      .map((range) => logicalSlice(index.sentences.get(range.sentenceId)!.sentence, range.start, range.end))
      .join("\n"),
    before: logicalSlice(firstInfo.sentence, Math.max(0, first.start - quoteContextLength), first.start),
    after: logicalSlice(lastInfo.sentence, last.end, Math.min(lastInfo.length, last.end + quoteContextLength)),
  };
}
