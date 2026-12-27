import { documentAnchorDependencies, projectSentenceText } from "./document/anchor.js";
import { blockText } from "./document-text.js";
import type { DocumentTree } from "./document/tree.js";
import type { ReaderSelection } from "./reader/reader-selection.js";
import type { TranslationProjection } from "./translation/contracts.js";

export interface ChatSelection {
  projectId: string;
  paperId: string;
  selection: ReaderSelection;
  excerpt: string;
  blockTranslation?: { language: "en" | "zh"; translationRevision: string };
}

export interface SelectionQuestion {
  text: string;
  reference: ChatSelection;
}

function sectionPath(tree: DocumentTree, id: string) {
  const titles: string[] = [];
  for (let cursor: string | null = id; cursor; cursor = tree.sections[cursor].parentSectionId) {
    const title = tree.sections[cursor].title;
    if (title) titles.unshift(title);
  }
  return `章节  ${titles.join(" › ") || "无标题"}（${id}）`;
}

function neighbor(tree: DocumentTree, sentenceId: string, direction: -1 | 1) {
  const unit = tree.units[tree.sentences[sentenceId].unitId];
  let id = unit.sentenceIds[unit.sentenceIds.indexOf(sentenceId) + direction];
  if (!id) {
    const order = tree.sections[unit.sectionId].unitIds;
    const adjacent = tree.units[order[order.indexOf(unit.id) + direction]];
    id = adjacent?.sentenceIds[direction === -1 ? adjacent.sentenceIds.length - 1 : 0];
  }
  if (!id) return;
  const text = projectSentenceText(tree, id);
  return text.length <= 200 ? text : direction === -1 ? "…" + text.slice(-200) : text.slice(0, 200) + "…";
}

export function selectionContext(
  tree: DocumentTree,
  { originalAnchors, view, baseRevision }: ReaderSelection,
  translated?: TranslationProjection,
) {
  const lines = [`正文版本  ${baseRevision}`];
  const first = originalAnchors[0];
  if (first.kind === "block") {
    lines.push("无法精确定位，按整块提供内容。");
    if (translated) lines.push(`译文版本  ${translated.translationRevision}`);
    const sentences = new Map(
      translated?.units.flatMap((unit) => unit.sentences.map((sentence) => [sentence.sentenceId, sentence] as const)),
    );
    for (const anchor of originalAnchors) {
      if (anchor.kind !== "block" || view.kind !== "source") throw new Error("块选区无效。");
      const block = tree.blocks.find((item) => item.id === anchor.blockId)!;
      lines.push(sectionPath(tree, block.sectionId), Array.from(blockText(tree, block)).join("").trimEnd());
      if (!translated) continue;
      if (block.kind === "raw") {
        const raw = translated.rawBlocks?.find((item) => item.blockId === block.id);
        if (raw?.status === "gap") continue;
        if (raw?.status !== "ready" || !raw.content) throw new Error("译文内容已过期。");
        lines.push(`整块译文  ${raw.content}`);
        continue;
      }
      for (const { nodeId, nodeType } of documentAnchorDependencies(tree, anchor)) {
        if (nodeType !== "sentence") continue;
        const sentence = sentences.get(nodeId);
        if (!sentence || sentence.status === "gap") continue;
        if (sentence.status !== "ready" || !sentence.content) throw new Error("译文内容已过期。");
        const text = sentence.content
          .map((part) => (part.kind === "text" ? part.text : tree.atoms[part.atomId].text))
          .join("");
        lines.push(`译句 ${nodeId}  ${text}`);
      }
    }
  } else {
    let ranges;
    if (view.kind === "translation") {
      if (
        originalAnchors.length !== view.ranges.length ||
        view.ranges.some(({ unitId, sentenceId }, i) => {
          const anchor = originalAnchors[i];
          return anchor.kind !== "sentence" || anchor.unitId !== unitId || anchor.sentenceId !== sentenceId;
        })
      )
        throw new Error("译文选区与原句不对应。");
      lines.push(`译文版本  ${view.translationRevision}`, `译文摘录  ${view.quote.text}`);
      ranges = view.ranges;
    } else if (first.kind === "range" && originalAnchors.length === 1) {
      lines.push(`原文摘录  ${first.quote.text}`);
      ranges = first.ranges;
    } else throw new Error("原文选区无效。");
    const before = neighbor(tree, ranges[0].sentenceId, -1);
    const after = neighbor(tree, ranges.at(-1)!.sentenceId, 1);
    if (before) lines.push(`前文  ${before}`);
    let unitId;
    for (const range of ranges) {
      if (range.unitId !== unitId) {
        unitId = range.unitId;
        const unit = tree.units[unitId];
        lines.push(sectionPath(tree, unit.sectionId), `单元  ${unitId}（${unit.kind}）`);
      }
      lines.push(`原句  ${projectSentenceText(tree, range.sentenceId)}`);
    }
    if (after) lines.push(`后文  ${after}`);
  }
  return lines.join("\n");
}
