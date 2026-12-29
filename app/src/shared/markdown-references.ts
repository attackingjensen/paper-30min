import type { ResultOccurrence } from "./results.js";
import MarkdownIt from "markdown-it";
import katex from "@vscode/markdown-it-katex";

// Vite and NodeNext expose this CommonJS package through different interop shapes.
type MathPlugin = (md: InstanceType<typeof MarkdownIt>, options: { throwOnError: boolean; trust: boolean }) => void;
const mathPlugin = (
  typeof katex === "function" ? katex : (katex as unknown as { default: MathPlugin }).default
) as MathPlugin;
export const markdownRenderer = new MarkdownIt({ html: false, linkify: true }).use(mathPlugin, {
  throwOnError: false,
  trust: false,
});

export function parseMarkdownPreview(source: string) {
  const tokens = markdownRenderer.parse(source.replace(/^\uFEFF/, ""), {});
  for (const token of tokens) {
    if (token.type !== "inline" || !token.map) continue;
    const block = `${token.map[0] + 1}:${token.map[1]}`;
    for (const child of token.children ?? []) {
      if (child.type === "link_open" && String(child.attrGet("href")).startsWith("paper://anchor/")) {
        child.attrSet("data-paper-block", block);
      }
    }
  }
  return tokens;
}

export function matchingPaperLink(
  links: readonly { block: string | null; href: string | null }[],
  occurrence: ResultOccurrence,
) {
  let found = -1;
  let count = 0;
  for (const [index, link] of links.entries()) {
    if (link.block !== occurrence.block) continue;
    if (link.href !== occurrence.urls[occurrence.sequence[count]]) return -1;
    if (count === occurrence.index) found = index;
    count++;
  }
  return count === occurrence.sequence.length ? found : -1;
}

export function hasMarkdownOccurrence(source: string, occurrence: ResultOccurrence) {
  const links = parseMarkdownPreview(source).flatMap((token) =>
    (token.children ?? [])
      .filter((child) => child.attrGet("data-paper-block") !== null)
      .map((child) => ({
        block: String(child.attrGet("data-paper-block")),
        href: String(child.attrGet("href")),
      })),
  );
  return matchingPaperLink(links, occurrence) >= 0;
}
