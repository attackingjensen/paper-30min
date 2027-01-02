import { canonical } from "../canonical-json.js";
import { projectSentenceText } from "./anchor.js";
import type { DocumentTree } from "./tree.js";
type NodeType = "section" | "unit" | "sentence" | "atom" | "block";
type DocumentNode = { id: string } & Record<string, unknown>;
function contentFingerprint(node: DocumentNode, nodeType: NodeType) {
  const excluded = new Set(["id"]);
  if (nodeType === "section") {
    excluded.add("parentSectionId");
    excluded.add("childSectionIds");
    excluded.add("unitIds");
  } else if (nodeType === "unit") {
    excluded.add("sectionId");
    excluded.add("sentenceIds");
  } else if (nodeType === "sentence" || nodeType === "atom") excluded.add("unitId");
  else excluded.add("sectionId");
  return canonical(Object.fromEntries(Object.entries(node).filter(([key]) => !excluded.has(key))));
}

function unitExcerpt(tree: DocumentTree, unitId: string) {
  const unit = tree.units[unitId];
  return unit ? unit.sentenceIds.map((id) => projectSentenceText(tree, id)).join("\n") : "";
}

function nodeExcerpt(tree: DocumentTree, nodeType: NodeType, nodeId: string) {
  if (nodeType === "section") return tree.sections[nodeId]?.title ?? "";
  if (nodeType === "unit") return unitExcerpt(tree, nodeId);
  if (nodeType === "sentence") return projectSentenceText(tree, nodeId);
  if (nodeType === "atom") return tree.atoms[nodeId]?.text ?? "";
  const block = tree.blocks.find((candidate) => candidate.id === nodeId);
  if (!block) return "";
  if (block.kind === "unit") return unitExcerpt(tree, block.unitId);
  if (block.kind === "figure")
    return block.captionUnitId ? unitExcerpt(tree, block.captionUnitId) : (block.warning ?? block.asset?.path ?? "");
  if (block.kind === "table") {
    const unitIds = [
      ...(block.captionUnitId ? [block.captionUnitId] : []),
      ...block.rows.flat().map((cell) => cell.unitId),
    ];
    return unitIds.map((id) => unitExcerpt(tree, id)).join("\n");
  }
  return block.text;
}

function excerpt(text: string) {
  return Array.from(text).slice(0, 500).join("");
}

export function documentNodeContentFingerprint(tree: DocumentTree, nodeType: NodeType, nodeId: string): string {
  const node =
    nodeType === "section"
      ? tree.sections[nodeId]
      : nodeType === "unit"
        ? tree.units[nodeId]
        : nodeType === "sentence"
          ? tree.sentences[nodeId]
          : nodeType === "atom"
            ? tree.atoms[nodeId]
            : tree.blocks.find((candidate) => candidate.id === nodeId);
  if (!node) throw new Error(`节点不存在：${nodeType}/${nodeId}。`);
  return contentFingerprint(node, nodeType);
}

export function documentNodeExcerpt(tree: DocumentTree, nodeType: NodeType, nodeId: string): string {
  return excerpt(nodeExcerpt(tree, nodeType, nodeId));
}
