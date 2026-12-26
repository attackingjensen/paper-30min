import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { encodeAnchorLink } from "../src/main/annotations/anchor-link";
import { scanResultCards } from "../src/main/results/cards";
import { buildTranslationSelectionIndex, translationQuote } from "../src/shared/reader/translation-selection";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";

test("成果卡片逐文件核对正文，保留重复引用位置并隔离无效链接", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-cards-"));
  const tree = testSelectionTree(randomUUID());
  const anchor = { kind: "unit", unitId: ids.unit } as const;
  const link = () => encodeAnchorLink({ tree }, randomUUID(), anchor);
  const first = link();
  const otherPaper = encodeAnchorLink({ tree: testSelectionTree(randomUUID()) }, randomUUID(), anchor);
  const staleTree = structuredClone(tree);
  staleTree.sentences[ids.secondSentence].content = [{ kind: "text", text: "Earlier text." }];
  const stale = encodeAnchorLink({ tree: staleTree }, randomUUID(), anchor);
  try {
    await fs.mkdir(path.join(root, "notes"));
    await fs.writeFile(
      path.join(root, "notes/a.md"),
      [
        "# Evidence",
        "",
        `[broken](paper://anchor/v9/x) [foreign](${otherPaper}) [old](${stale})`,
        "",
        `First [proof](${first}).`,
        "",
        `Another [label](${link()}).`,
      ].join("\n"),
    );
    await fs.writeFile(path.join(root, "other.md"), `[copy](${first})`);
    const rows = [];
    for await (const row of scanResultCards(root, { tree })) rows.push(row);
    expect(rows.map((row) => row.path)).toEqual(["notes/a.md", "other.md"]);
    const [note, copy] = rows;
    if (note.status !== "checked" || copy.status !== "checked") throw new Error("未扫描成果文件");
    expect(note.cards).toHaveLength(1);
    expect(note.cards[0]).toMatchObject({
      title: "Evidence",
      kind: "note",
      excerpt: "First proof.",
      anchor,
      occurrences: [
        { ordinal: 1, line: 5, column: 7 },
        { ordinal: 2, line: 7, column: 9 },
      ],
    });
    expect(note.diagnostics.map((diagnostic) => diagnostic.reason)).toEqual([
      "invalid",
      "wrong-paper",
      "source-changed",
    ]);
    expect(copy.cards[0]).toMatchObject({ title: "other.md", kind: "markdown", excerpt: "copy" });
    const drafts = new Map([
      ["notes/a.md", "Draft [result](" + first + ")"],
      ["other.md", "No links"],
    ]);
    const updated = [];
    for await (const row of scanResultCards(root, { tree }, undefined, drafts)) updated.push(row);
    expect(updated).toMatchObject([
      { path: "notes/a.md", cards: [{ excerpt: "Draft result", occurrences: [{ line: 1 }] }], diagnostics: [] },
      { path: "other.md", cards: [] },
    ]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("成果卡片只计有效引用，超出上限后跳过整份文件并继续", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-card-limit-"));
  const tree = testSelectionTree(randomUUID());
  const url = encodeAnchorLink({ tree }, randomUUID(), { kind: "unit", unitId: ids.unit });
  try {
    for (const [name, count] of [
      ["a.md", 2001],
      ["b.md", 2000],
    ] as const) {
      await fs.writeFile(
        path.join(root, name),
        "[bad](paper://anchor/v1/?)\n\n" + "[ok][id]\n\n".repeat(count) + `[id]: ${url}\n`,
      );
    }
    const scan = scanResultCards(root, { tree });
    expect((await scan.next()).value).toMatchObject({ path: "a.md", status: "skipped", reason: "occurrence-budget" });
    const second = (await scan.next()).value;
    if (!second || second.status !== "checked") throw new Error("预算边界文件被跳过");
    expect(second.cards[0].occurrences).toHaveLength(2000);
    expect(second.diagnostics).toHaveLength(1);
    expect((await scan.next()).done).toBe(true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("译文卡片按语言和精确选区分组，跨译文版本仍须核对摘录", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-card-view-"));
  const tree = testSelectionTree(randomUUID());
  const unitId = ids.unit;
  const sentenceId = ids.secondSentence;
  const anchor = { kind: "sentence", unitId, sentenceId } as const;
  const index = buildTranslationSelectionIndex([
    {
      unitId,
      unitKind: "paragraph",
      sentences: [
        {
          unitId,
          sentenceId,
          status: "ready",
          parts: [{ kind: "text", text: "甲乙", start: 0, end: 2 }],
        },
      ],
    },
  ]);
  const link = (language: "en" | "zh", start: number) => {
    const ranges = [{ unitId, sentenceId, start, end: start + 1 }];
    return encodeAnchorLink({ tree, translation: { language, index } }, randomUUID(), anchor, {
      language,
      ranges,
      translationRevision: randomUUID(),
      quote: translationQuote(index, ranges),
    });
  };
  try {
    const urls = [
      link("zh", 0),
      link("zh", 0),
      link("zh", 1),
      link("en", 0),
      encodeAnchorLink({ tree }, randomUUID(), anchor),
    ];
    await fs.writeFile(path.join(root, "views.md"), urls.map((url) => `[ref](${url})`).join("\n\n"));
    index.baseRevision = randomUUID();
    const scan = scanResultCards(root, { tree, translations: { zh: index } });
    const file = (await scan.next()).value;
    if (!file || file.status !== "checked") throw new Error("未读取译文卡片");
    expect(file.cards.map((card) => [card.view?.quote.text, card.occurrences.length])).toEqual([
      ["甲", 2],
      ["乙", 1],
      [undefined, 1],
    ]);
    expect(file.diagnostics).toMatchObject([{ reason: "translation-changed", url: urls[3] }]);
    expect((await scan.next()).done).toBe(true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
