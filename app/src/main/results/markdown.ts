import path from "node:path";
import { createHash } from "node:crypto";
import type { ResultLocation, ResultOccurrence } from "../../shared/results.js";
import { fromMarkdown } from "mdast-util-from-markdown";

export const resultFileByteLimit = 8 * 1024 * 1024;
type Node = ReturnType<typeof fromMarkdown>["children"][number];
interface LinkCandidate extends ResultLocation {
  excerpt: string;
}

const hash = (text: string) => createHash("sha256").update(text, "utf16le").digest("hex");

function occurrenceKey({ blockHash, linkHash, blockOffset }: ResultLocation["evidence"]) {
  return `${blockHash}:${linkHash}:${blockOffset}`;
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
  const sourceHash = hash(source);
  const matches = new Map<string, number>();
  for (const block of blocks) {
    if (!block.position) continue;
    const blockStart = block.position.start.offset! + bomLength;
    const blockEnd = block.position.end.offset! + bomLength;
    const blockHash = hash(source.slice(blockStart, blockEnd));
    const lastLine = block.children.at(-1)?.position?.end.line ?? block.position.end.line;
    const blockId = `${block.position.start.line}:${lastLine}`;
    const words: string[] = [];
    const found: Omit<LinkCandidate, "excerpt">[] = [];
    for (const node of descendants(block.children)) {
      if (node.type === "text" || node.type === "inlineCode") words.push(node.value);
      else if (node.type === "break") words.push(" ");
      else if (node.type === "image" || node.type === "imageReference") words.push(node.alt ?? "");

      const url =
        node.type === "link" ? node.url : node.type === "linkReference" ? definitions.get(node.identifier) : null;
      const start = node.position?.start;
      const end = node.position?.end;
      if (
        (node.type === "link" || node.type === "linkReference") &&
        url?.startsWith("paper://anchor/") &&
        start?.offset !== undefined &&
        end?.offset !== undefined
      ) {
        const offset = start.offset + bomLength;
        const evidence = {
          sourceHash,
          blockHash,
          linkHash: hash(source.slice(offset, end.offset + bomLength)),
          blockOffset: offset - blockStart,
          matches: 0,
        };
        const key = occurrenceKey(evidence);
        matches.set(key, (matches.get(key) ?? 0) + 1);
        found.push({
          url,
          offset,
          line: start.line,
          column: start.column + (start.line === 1 ? bomLength : 0),
          evidence,
          block: blockId,
        });
      }
    }
    const excerpt = words.join("").replace(/\s+/g, " ").trim();
    if (!title && block.type === "heading" && block.depth === 1) title = excerpt;
    for (const link of found) links.push({ ...link, excerpt });
  }
  for (const { evidence } of links) evidence.matches = matches.get(occurrenceKey(evidence))!;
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

export function resolveMarkdownOccurrence(source: string, location: ResultLocation): ResultOccurrence {
  const { links } = parseResultMarkdown("", source);
  const { evidence } = location;
  const key = occurrenceKey(evidence);
  const matched = links.filter((link) => {
    if (link.url !== location.url) return false;
    if (link.evidence.sourceHash === evidence.sourceHash) return link.offset === location.offset;
    return evidence.matches === 1 && link.evidence.matches === 1 && occurrenceKey(link.evidence) === key;
  });
  if (matched.length !== 1) throw new Error("成果内容已变化，无法确认该处引用。");
  const target = matched[0];
  const blockLinks = links.filter((link) => link.block === target.block);
  const urls: string[] = [];
  const indices = new Map<string, number>();
  const sequence = blockLinks.map(({ url }) => {
    let index = indices.get(url);
    if (index === undefined) {
      index = urls.length;
      urls.push(url);
      indices.set(url, index);
    }
    return index;
  });
  return { block: target.block, index: blockLinks.indexOf(target), urls, sequence };
}
