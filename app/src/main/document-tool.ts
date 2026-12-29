import { defineTool } from "@earendil-works/pi-coding-agent";
import Type from "typebox";
import { IdSchema } from "../shared/document/anchor.js";
import { sectionsInReadingOrder, type DocumentTree } from "../shared/document/tree.js";
import { blockText, sentenceText, unitText } from "../shared/document-text.js";
import { redact } from "./agent-tools.js";
import { readCurrentContent } from "./project-core.js";
import type { AgentProject, ProjectService } from "./project-service.js";

function* sectionScope(tree: DocumentTree, id: string): Generator<string> {
  yield id;
  for (const child of tree.sections[id].childSectionIds) yield* sectionScope(tree, child);
}

export function documentOutline(tree: DocumentTree) {
  const first = [];
  for (const { id, title, parentSectionId } of sectionsInReadingOrder(tree)) {
    first.push({ id, title: title.length > 80 ? title.slice(0, 80) + "…" : title, parentSectionId });
    if (first.length === 8) break;
  }
  return { sections: first, sectionCount: Object.keys(tree.sections).length };
}

function* documentText(tree: DocumentTree, id?: string) {
  if (!id) {
    for (const section of sectionsInReadingOrder(tree))
      yield `章节 ${section.id}（上级 ${section.parentSectionId ?? "无"}）${section.title}\n`;
  } else if (tree.sentences[id]) {
    const unitId = tree.sentences[id].unitId;
    yield `章节 ${tree.units[unitId].sectionId}  单元 ${unitId}\n`;
    yield* sentenceText(tree, id);
  } else if (tree.units[id]) {
    yield `章节 ${tree.units[id].sectionId}\n`;
    yield* unitText(tree, id);
  } else if (tree.sections[id]) {
    const scope = new Set(sectionScope(tree, id));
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
      "按发送时的 revisionId 读取当前工程正文。省略 targetId 可查章节目录，指定章节 ID 可读该节及子节，指定块、单元或句子 ID 可阅读局部内容。含公式表示、表格跨度和图注，不含图片。按返回的 nextOffset 继续。sourceAliases 仅是来源定位线索（page-N 为 PDF 页码），正文可能含本地修正，不能作为来源核验。",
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
      const { documents, revision } = await readCurrentContent(project.root, revisionId);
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
      const end = text.length > limit && /[\ud800-\udbff]/.test(text[limit - 1]) ? limit - 1 : limit;
      const nextOffset = text.length > end ? offset + end : null;
      const tree = documents.document;
      const node = targetId
        ? (tree.sentences[targetId] ??
          tree.units[targetId] ??
          tree.sections[targetId] ??
          tree.blocks.find((block) => block.id === targetId))
        : undefined;
      const sourceAliases =
        node?.sourceAliases ?? (node && "unitId" in node ? tree.units[node.unitId]?.sourceAliases : undefined) ?? [];
      const details = {
        revisionId,
        sourceSnapshotId: revision.sourceSnapshotId,
        targetId,
        offset,
        nextOffset,
        sourceAliases: sourceAliases.map((alias) => redact(alias, secrets)),
      };
      return {
        content: [{ type: "text", text: JSON.stringify({ ...details, text: text.slice(0, end) }) }],
        details,
      };
    },
  });
}
