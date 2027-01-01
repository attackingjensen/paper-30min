import path from "node:path";
import { defineTool, generateUnifiedPatch, type AgentToolResult } from "@earendil-works/pi-coding-agent";
import Type from "typebox";
import Schema from "typebox/schema";
import { hasMarkdownOccurrence } from "../shared/markdown-references.js";
import { checkedSelections, checkResultPath } from "./chat-materials.js";
import { actionFailure, requireTurn, type AgentTurn, type CurrentAgentTurn } from "./agent-turn.js";
import { redactData } from "./agent-tools.js";
import { readCurrentContent } from "./project-core.js";
import type { AgentProject, ProjectService } from "./project-service.js";
import { createAnchorLink, resolveAnchorLink } from "./results/queries.js";
import { parseResultMarkdown } from "./results/markdown.js";

const parameters = Type.Object(
  {
    path: Type.String({ minLength: 1 }),
    content: Type.String({ minLength: 1 }),
    replaceText: Type.Optional(Type.String({ minLength: 1 })),
  },
  { additionalProperties: false },
);
export const resultSchema = Schema.Compile(parameters);

export async function confirmSelections(
  root: string,
  turn: AgentTurn,
  current: CurrentAgentTurn,
  signal?: AbortSignal,
) {
  const first = turn.selections[0];
  if (!first || turn.selections.some((item) => item.blockTranslation)) throw new Error("请重新选取精确范围。");
  const document = await readCurrentContent(root, first.selection.baseRevision);
  await checkedSelections(document, turn.selections);
  if (turn.intent?.kind === "result") await checkResultPath(root, turn.intent.path);
  signal?.throwIfAborted();
  if (current() !== turn) throw new Error("本轮操作已结束。");
}

async function resultLinks(root: string, turn: AgentTurn) {
  const links = [];
  for (const { selection } of turn.selections) {
    const areas =
      selection.view.kind === "translation"
        ? [selection]
        : selection.originalAnchors.map((anchor) => ({ ...selection, originalAnchors: [anchor] }));
    for (const area of areas) {
      if (links.length === 2000) throw new Error("成果链接超过扫描预算。");
      const url = await createAnchorLink({ type: "coreCreateAnchorLink", root, selection: area });
      const view = area.view.kind === "translation" ? "译文" : "原文";
      links.push({ url, markdown: `[查看${view} ${links.length + 1}](${url})` });
    }
  }
  return links;
}

async function proposal(root: string, turn: AgentTurn, input: Type.Static<typeof parameters>, base: string | null) {
  const { content, replaceText, path: target } = input;
  if (!content.isWellFormed() || !content.trim() || /paper:\/\//i.test(content))
    throw new Error("请提交非空 Markdown，回链由阅读器生成。");
  const original = base ?? "";
  const offset = replaceText === undefined ? original.length : original.indexOf(replaceText);
  if (
    replaceText !== undefined &&
    (!replaceText.isWellFormed() || !replaceText.trim() || offset < 0 || offset !== original.lastIndexOf(replaceText))
  )
    throw new Error("待替换的片段必须包含完整字符，并在已读文件中唯一匹配。");
  const newline = original.match(/\r\n|\n|\r/)?.[0] ?? "\n";
  const start = original.slice(0, offset);
  const end = original.slice(offset + (replaceText?.length ?? 0));
  const links = await resultLinks(root, turn);
  const prefix = start + (start && !replaceText ? newline.repeat(2) : "") + content + newline.repeat(2);
  const inserted = links.map((item) => item.markdown).join(" ");
  const text = prefix + inserted + newline + end;
  if (Buffer.byteLength(text) > 2 * 1024 * 1024) throw new Error("正文和回链超过 2 MiB 编辑预算。");
  const parsed = parseResultMarkdown(target, text);
  if (parsed.links.length > 2000) throw new Error("成果链接超过扫描预算。");
  const expected = new Map<number, string>();
  let position = prefix.length;
  for (const link of links) {
    expected.set(position, link.url);
    position += link.markdown.length + 1;
  }
  const existing = new Map(parseResultMarkdown(target, original).links.map((link) => [link.offset, link.url]));
  for (const location of parsed.links) {
    if (expected.get(location.offset) === location.url) {
      const result = await resolveAnchorLink({
        type: "coreResolveAnchorLink",
        root,
        url: location.url,
        occurrence: { text, location },
      });
      if (!("occurrence" in result) || !result.occurrence || !hasMarkdownOccurrence(text, result.occurrence))
        throw new Error("阅读视图无法定位新增回链。");
      expected.delete(location.offset);
    } else {
      const from = location.offset < offset ? location.offset : location.offset + original.length - text.length;
      if (existing.get(from) !== location.url) throw new Error("不能添加选区以外的回链。");
    }
  }
  if (expected.size) throw new Error("回链无法显示，请检查代码块和 Markdown 格式。");
  return text;
}

export function createResultTool(
  project: AgentProject,
  service: ProjectService,
  current: CurrentAgentTurn,
  secrets: string[],
) {
  const { root, sessionId } = project;
  return defineTool({
    name: "save_result",
    executionMode: "sequential",
    label: "保存成果",
    description:
      "本轮仅限指定路径。content 为新增的 Markdown，不写 paper:// 链接，系统自动添加所有选区回链。已有文件须先 read，默认追加。仅需修改原段时用 replaceText 指定唯一的原文片段。提交一次后等待读者确认。",
    parameters,
    async execute(_id, input, signal): Promise<AgentToolResult<unknown>> {
      let conflict;
      try {
        const turn = requireTurn(current);
        const intent = turn.intent;
        if (
          turn.closed ||
          intent?.kind !== "result" ||
          turn.baseline === undefined ||
          !resultSchema.Check(input) ||
          input.path !== intent.path
        )
          throw new Error("本轮未授权此路径或参数无效。");
        turn.closed = true;
        const file = path.join(root, intent.path);
        const read = turn.reads?.get(file.toLowerCase());
        if (turn.baseline !== null && !read) throw new Error("更新已有文件前必须在本轮先 read 文件。");
        const base = read?.bytes.toString("utf8") ?? null;
        await confirmSelections(root, turn, current, signal);
        const text = await proposal(root, turn, input, base);
        const disk = await service.inspectAgentWrite(project, file, text);
        conflict = { path: intent.path, base, current: disk?.text ?? null, proposed: text };
        if ((disk?.version ?? null) !== turn.baseline || (read?.version ?? null) !== turn.baseline)
          throw new Error("目标文件已变化，请重新读取后再试。");
        const patch = generateUnifiedPatch(intent.path, base ?? "", text);
        const operation = base === null ? "新建" : input.replaceText === undefined ? "追加" : "替换";
        const scope = turn.selections.map((item) => item.excerpt).join("\n\n");
        const temporary = /^tmp\//i.test(intent.path) ? "（临时文件，不生成成果卡）" : "";
        await turn.approve(
          { kind: "result", target: intent.path, preview: [operation + temporary, scope, patch].join("\n\n") },
          signal,
        );
        const saved = await service.writeAgentFile(
          root,
          file,
          text,
          turn.baseline,
          signal ?? new AbortController().signal,
          sessionId,
          () => confirmSelections(root, turn, current, signal),
        );
        if (!saved.saved) {
          conflict.current = saved.file?.text ?? null;
          throw new Error("文件在确认期间发生变化，磁盘内容已保留。");
        }
        const receipt = [
          `已${operation} ${intent.path}${temporary}`,
          `读取版本  ${turn.baseline ?? "新文件"}`,
          `保存版本  ${saved.file.version}`,
        ].join("\n");
        return redactData(
          {
            terminate: true,
            content: [{ type: "text", text: receipt }],
            details: { change: { path: intent.path, patch }, version: saved.file.version },
          },
          secrets,
        );
      } catch (error) {
        const { reason, aborted } = actionFailure(error, signal);
        return redactData(
          {
            terminate: true,
            content: [{ type: "text", text: "未保存成果。" + reason }],
            details: { failed: true, aborted, conflict },
          },
          secrets,
        );
      }
    },
  });
}
