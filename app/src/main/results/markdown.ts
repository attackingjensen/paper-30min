import path from "node:path";
import { fromMarkdown } from "mdast-util-from-markdown";

export const resultFileByteLimit = 8 * 1024 * 1024;
type Node = ReturnType<typeof fromMarkdown>["children"][number];
interface LinkCandidate {
  url: string;
  excerpt: string;
  offset: number;
  line: number;
  column: number;
}

function* descendants(children: readonly Node[]): Generator<Node> {
  const stack = [...children].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    yield node;
    if ("children" in node) {
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    }
  }
}

/** 单文件语法投影；URL 保留原值供锚点解码器校验，位置指向引用处。 */
export function parseResultMarkdown(relativePath: string, source: string) {
  if (Buffer.byteLength(source, "utf8") > resultFileByteLimit) throw new Error("成果 Markdown 超出 8 MiB 扫描预算。");
  const root = fromMarkdown(source);
  // mdast 忽略开头的 BOM，工程编辑器保留它。
  const bomLength = source.startsWith("\uFEFF") ? 1 : 0;
  const definitions = new Map<string, string>();
  const blocks: Extract<Node, { type: "heading" | "paragraph" }>[] = [];
  for (const node of descendants(root.children)) {
    if (node.type === "definition" && !definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
    if (node.type === "heading" || node.type === "paragraph") blocks.push(node);
  }

  let title = "";
  const links: LinkCandidate[] = [];
  for (const block of blocks) {
    const words: string[] = [];
    const found: Omit<LinkCandidate, "excerpt">[] = [];
    for (const node of descendants(block.children)) {
      if (node.type === "text" || node.type === "inlineCode") words.push(node.value);
      else if (node.type === "break") words.push(" ");
      else if (node.type === "image" || node.type === "imageReference") words.push(node.alt ?? "");

      const url =
        node.type === "link" ? node.url : node.type === "linkReference" ? definitions.get(node.identifier) : null;
      const start = node.position?.start;
      if (
        (node.type === "link" || node.type === "linkReference") &&
        url?.startsWith("paper://anchor/") &&
        start?.offset !== undefined
      ) {
        found.push({
          url,
          offset: start.offset + bomLength,
          line: start.line,
          column: start.column + (start.line === 1 ? bomLength : 0),
        });
      }
    }
    const excerpt = words.join("").replace(/\s+/g, " ").trim();
    if (!title && block.type === "heading" && block.depth === 1) title = excerpt;
    for (const link of found) links.push({ ...link, excerpt });
  }
  // 工程内相对路径使用正斜杠；只按首级目录归类。
  const folder = relativePath.split("/")[0];
  const kind =
    folder === "notes"
      ? "note"
      : folder === "explanations"
        ? "explanation"
        : folder === "memories"
          ? "memory"
          : "markdown";
  return { title: title || path.posix.basename(relativePath), kind, links } as const;
}
