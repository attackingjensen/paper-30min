import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { parseResultMarkdown, resolveMarkdownOccurrence } from "../src/main/results/markdown";
import { matchingPaperLink, parseMarkdownPreview } from "../src/shared/markdown-references";

test("成果扫描按 Markdown 引用位置和当前文本块提取候选", async () => {
  const source = (await readFile("tests/fixtures/results/reading-notes.markdown", "utf8")).replace(/\r?\n/g, "\r\n");
  const { title, kind, links } = parseResultMarkdown("notes/reading-notes.markdown", source);
  expect({ title, kind }).toEqual({ title: "Reading results", kind: "note" });
  const block = "Compare another passage with main.";
  const expected = [
    ["[the paper]", "first", "📝 Evidence from the paper supports x."],
    ["[another passage]", "second", block],
    ["[main][]", "first", block],
  ];
  expect(links).toEqual(
    expected.map(([label, id, excerpt]) => {
      const offset = source.indexOf(label);
      const preceding = source.slice(0, offset).split("\r\n");
      return {
        url: "paper://anchor/v1/" + id,
        excerpt,
        offset,
        line: preceding.length,
        column: preceding.at(-1)!.length + 1,
        block: `${preceding.length}:${preceding.length}`,
        evidence: expect.objectContaining({ matches: 1 }),
      };
    }),
  );
});

test("成果标题回退到文件名，类型只取工程根下的目录", () => {
  for (const [file, kind] of [
    ["explanations/topic/index.md", "explanation"],
    ["memories/index.md", "memory"],
    ["my/notes/index.md", "markdown"],
    ["index.md", "markdown"],
  ]) {
    expect(parseResultMarkdown(file, "## Heading")).toEqual({ title: "index.md", kind, links: [] });
  }
});

test("成果扫描在解析前按 UTF-8 字节拒绝超预算正文", () => {
  const source = "读".repeat(Math.ceil((8 * 1024 * 1024) / 3));
  expect(() => parseResultMarkdown("notes/large.md", source)).toThrow("8 MiB");
});

test("含 BOM 的稿件保留编辑器中的 UTF-16 偏移与首行列号", () => {
  const source = "\uFEFF[首行](paper://anchor/v1/a)\r\n\r\n📝 [后行](paper://anchor/v1/b)";
  const { links } = parseResultMarkdown("note.md", source);
  expect(links.map(({ offset, line, column }) => ({ offset, line, column }))).toEqual([
    { offset: 1, line: 1, column: 2 },
    { offset: source.indexOf("[后行]"), line: 3, column: 4 },
  ]);
});

test("重排后的指定引用按原段落和原始链接证据定位", () => {
  const url = "paper://anchor/v1/one";
  const other = "paper://anchor/v1/two";
  const first = `First [same](${url}).`;
  const second = `- Second [same][id] and [another](${other}) then [same][id].`;
  const definition = `[id]: ${url}`;
  const source = [first, second, definition].join("\n\n");
  const location = parseResultMarkdown("note.md", source).links[3];
  const current = [second, first, definition].join("\n\n");
  const occurrence = resolveMarkdownOccurrence(current, location);
  expect(occurrence).toEqual({ block: "1:1", index: 2, urls: [url, other], sequence: [0, 1, 0] });
  const rendered = parseMarkdownPreview(current).flatMap(
    (token) => token.children?.filter((child) => child.type === "link_open") ?? [],
  );
  const links = rendered.map((token) => ({
    block: String(token.attrGet("data-paper-block")),
    href: String(token.attrGet("href")),
  }));
  expect(links).toEqual([
    { block: "1:1", href: url },
    { block: "1:1", href: other },
    { block: "1:1", href: url },
    { block: "3:3", href: url },
  ]);
  expect(matchingPaperLink(links, occurrence)).toBe(2);
});

test("相同 URL 和偏移已被不同段落或链接替代时拒绝跳转", () => {
  const url = "paper://anchor/v1/one";
  const original = `Old [one](${url}).`;
  const location = parseResultMarkdown("note.md", original).links[0];
  for (const replacement of [`New [one](${url}).`, `Old [two](${url}).`]) {
    expect(parseResultMarkdown("note.md", replacement).links[0].offset).toBe(location.offset);
    expect(() => resolveMarkdownOccurrence(replacement, location)).toThrow("无法确认该处引用");
  }
});

test("重复相同段落在同一快照可定位，删减或新增重复项后拒绝歧义", () => {
  const url = "paper://anchor/v1/one";
  const block = `Repeated [same](${url}).`;
  const original = [block, block].join("\n\n");
  const locations = parseResultMarkdown("note.md", original).links;
  expect(resolveMarkdownOccurrence(original, locations[1]).block).toBe("3:3");
  for (const location of locations) {
    expect(() => resolveMarkdownOccurrence(block, location)).toThrow("无法确认该处引用");
    expect(() => resolveMarkdownOccurrence([block, block, block].join("\n\n"), location)).toThrow("无法确认该处引用");
  }
  const unique = parseResultMarkdown("note.md", block).links[0];
  expect(() => resolveMarkdownOccurrence(original, unique)).toThrow("无法确认该处引用");
});

test("引用定义改指另一链接失效，移动不变的定义仍可定位", () => {
  const url = "paper://anchor/v1/one";
  const original = `See [proof][id].\n\n[id]: ${url}`;
  const location = parseResultMarkdown("note.md", original).links[0];
  expect(resolveMarkdownOccurrence(`[id]: ${url}\n\nSee [proof][id].`, location).block).toBe("3:3");
  expect(() => resolveMarkdownOccurrence(original.replace(url, "paper://anchor/v1/two"), location)).toThrow(
    "无法确认该处引用",
  );
});

test("预览与源码解析不能对应时拒绝回链", () => {
  const url = "paper://anchor/v1/one";
  const source = `$[math](${url})$ [visible](${url})

[elsewhere](${url})

<div>
[raw](${url})
</div>`;
  const location = parseResultMarkdown("note.md", source).links[1];
  const occurrence = resolveMarkdownOccurrence(source, location);
  const links = parseMarkdownPreview(source).flatMap(
    (token) =>
      token.children
        ?.filter((child) => child.type === "link_open")
        .map((child) => ({
          block: String(child.attrGet("data-paper-block")),
          href: String(child.attrGet("href")),
        })) ?? [],
  );
  expect(links).toEqual([
    { block: "1:1", href: url },
    { block: "3:3", href: url },
    { block: "5:7", href: url },
  ]);
  expect(matchingPaperLink(links, occurrence)).toBe(-1);
});
