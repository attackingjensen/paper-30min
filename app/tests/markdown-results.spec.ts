import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { parseResultMarkdown } from "../src/main/results/markdown";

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
