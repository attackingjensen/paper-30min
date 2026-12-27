import { defineTool } from "@earendil-works/pi-coding-agent";
import Type from "typebox";
import { IdSchema, projectSentenceText } from "../shared/document/anchor.js";
import type { DocumentTree } from "../shared/document/tree.js";
import { projectAtom } from "../shared/reader/projection.js";
import { redact } from "./agent-tools.js";
import { readCurrentContent } from "./project-core.js";
import type { AgentProject, ProjectService } from "./project-service.js";

function* sections(tree: DocumentTree, id?: string): Generator<DocumentTree["sections"][string]> {
  if (id) {
    const section = tree.sections[id];
    yield section;
    for (const child of section.childSectionIds) yield* sections(tree, child);
  } else {
    for (const section of Object.values(tree.sections)) if (!section.parentSectionId) yield* sections(tree, section.id);
  }
}

export function documentOutline(tree: DocumentTree) {
  const first = [];
  for (const { id, title, parentSectionId } of sections(tree)) {
    first.push({ id, title: title.length > 80 ? title.slice(0, 80) + "…" : title, parentSectionId });
    if (first.length === 8) break;
  }
  return { sections: first, sectionCount: Object.keys(tree.sections).length };
}

function* sentenceText(tree: DocumentTree, id: string) {
  yield `原句 ${id}  ${projectSentenceText(tree, id)}\n`;
  for (const part of tree.sentences[id].content) {
    if (part.kind !== "atom") continue;
    const atom = projectAtom(tree.atoms[part.atomId]);
    if ("source" in atom) yield `${atom.kind} ${atom.id}（${atom.source.format}）${atom.source.value}\n`;
    if (atom.warning) yield `限制  ${atom.warning}\n`;
  }
}

function* unitText(tree: DocumentTree, id: string) {
  const unit = tree.units[id];
  yield `单元 ${id}（${unit.kind}）\n`;
  for (const sentenceId of unit.sentenceIds) yield* sentenceText(tree, sentenceId);
}

function* blockText(tree: DocumentTree, block: DocumentTree["blocks"][number]) {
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

function* documentText(tree: DocumentTree, id?: string) {
  if (!id) {
    for (const section of sections(tree))
      yield `章节 ${section.id}（上级 ${section.parentSectionId ?? "无"}）${section.title}\n`;
  } else if (tree.sentences[id]) {
    const unitId = tree.sentences[id].unitId;
    yield `章节 ${tree.units[unitId].sectionId}  单元 ${unitId}\n`;
    yield* sentenceText(tree, id);
  } else if (tree.units[id]) {
    yield `章节 ${tree.units[id].sectionId}\n`;
    yield* unitText(tree, id);
  } else if (tree.sections[id]) {
    const scope = new Set(Array.from(sections(tree, id), (section) => section.id));
    let last;
    for (const block of tree.blocks) {
      if (!scope.has(block.sectionId)) continue;
      if (last !== block.sectionId) yield `章节 ${block.sectionId}  ${tree.sections[block.sectionId].title}\n`;
      last = block.sectionId;
      yield* blockText(tree, block);
    }
  } else {
    const block = tree.blocks.find((item) => item.id === id);
    if (!block) throw new Error("当前正文中没有此章节、块、单元或句子。");
    yield `章节 ${block.sectionId}\n`;
    yield* blockText(tree, block);
  }
}

export function createDocumentTool(
  project: AgentProject,
  projects: ProjectService,
  active: () => boolean,
  secrets: string[],
) {
  return defineTool({
    name: "read_document",
    label: "读取当前正文",
    description:
      "按发送时的 revisionId 读取当前工程正文。省略 targetId 可查章节目录，指定章节 ID 可读该节及子节，指定块、单元或句子 ID 可阅读局部内容。含公式表示、表格跨度和图注，不含图片。按返回的 nextOffset 继续。正文可能含本地修正，不能作为来源核验。",
    parameters: Type.Object(
      {
        revisionId: IdSchema,
        targetId: Type.Optional(IdSchema),
        offset: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })),
      },
      { additionalProperties: false },
    ),
    async execute(_id, { revisionId, targetId, offset = 0 }, signal) {
      const check = () => {
        signal?.throwIfAborted();
        if (!active()) throw new Error("任务已停止。");
      };
      check();
      await projects.agentProject(project.root, project.sessionId);
      const { documents } = await readCurrentContent(project.root, revisionId);
      check();
      let skip = offset;
      let text = "";
      const limit = 12000;
      for (const raw of documentText(documents.document, targetId)) {
        const part = redact(raw, secrets);
        if (skip >= part.length) {
          skip -= part.length;
          continue;
        }
        text += part.slice(skip, skip + limit + 1 - text.length);
        skip = 0;
        if (text.length > limit) break;
      }
      if (skip) throw new Error("读取位置超出正文范围。");
      const nextOffset = text.length > limit ? offset + limit : null;
      const details = { revisionId, targetId, offset, nextOffset };
      return {
        content: [{ type: "text", text: JSON.stringify({ ...details, text: text.slice(0, limit) }) }],
        details,
      };
    },
  });
}
