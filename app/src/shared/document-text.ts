import { projectSentenceText } from "./document/anchor.js";
import type { DocumentTree } from "./document/tree.js";
import { projectAtom } from "./reader/projection.js";

export function* sentenceText(tree: DocumentTree, id: string) {
  yield `原句 ${id}  ${projectSentenceText(tree, id)}\n`;
  for (const part of tree.sentences[id].content) {
    if (part.kind !== "atom") continue;
    const atom = projectAtom(tree.atoms[part.atomId]);
    if ("source" in atom) yield `${atom.kind} ${atom.id}（${atom.source.format}）${atom.source.value}\n`;
    if (atom.warning) yield `限制  ${atom.warning}\n`;
  }
}

export function* unitText(tree: DocumentTree, id: string) {
  const unit = tree.units[id];
  yield `单元 ${id}（${unit.kind}）\n`;
  for (const sentenceId of unit.sentenceIds) yield* sentenceText(tree, sentenceId);
}

export function* blockText(tree: DocumentTree, block: DocumentTree["blocks"][number]) {
  yield `块 ${block.id}（${block.kind}）\n`;
  switch (block.kind) {
    case "unit":
      yield* unitText(tree, block.unitId);
      break;
    case "formula":
      yield `公式（${block.source.format}）${block.source.value}\n${block.text}\n`;
      break;
    case "figure":
      yield `仅提供图注，未读取图像。${block.warning ?? ""}\n`;
      if (block.captionUnitId) yield* unitText(tree, block.captionUnitId);
      break;
    case "table":
      if (block.captionUnitId) yield* unitText(tree, block.captionUnitId);
      for (const [index, row] of block.rows.entries()) {
        yield `第 ${index + 1} 行\n`;
        for (const cell of row) {
          yield `跨 ${cell.rowSpan} 行 ${cell.columnSpan} 列  `;
          yield* unitText(tree, cell.unitId);
        }
      }
      break;
    case "raw":
      yield `降级文本  ${block.limitations.join(" ")}\n${block.text}\n`;
      break;
  }
}
