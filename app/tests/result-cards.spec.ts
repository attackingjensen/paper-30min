import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { encodeAnchorLink, parseAnchorLinkPayload } from "../src/main/annotations/anchor-link";
import { dispatchCoreCommand } from "../src/main/core-commands";
import { publishDocumentCorrections } from "../src/main/document/correction";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { commitTranslationUnit, translationSentenceDigests } from "../src/main/translation/store";
import { createRangeAnchor, type DocumentAnchor } from "../src/shared/document/anchor";
import { unitEditText, unitLogicalText } from "../src/shared/document/correction";
import { buildReaderProjection } from "../src/shared/reader/projection";
import type { ResultScan } from "../src/shared/results";
import { readerProjectionUnits } from "../src/shared/reader/translation-view";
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

async function resultProject(
  parent: string,
  name: string,
  prepare?: (tree: ReturnType<typeof testSelectionTree>) => void,
) {
  const { root, manifest } = await createProject({ parent, name });
  const tree = testSelectionTree(manifest.paper.id);
  prepare?.(tree);
  const source = await publishSourceSnapshot({ root, files: { "document.html": Buffer.from("<html>paper</html>") } });
  const revision = await commitRevision({
    root,
    baseRevision: null,
    sourceSnapshotId: source.sourceSnapshotId,
    files: {
      "document.json": Buffer.from(JSON.stringify(tree)),
      "source-base.json": Buffer.from(JSON.stringify(tree)),
      "tombstones.json": Buffer.from("[]"),
      "changeset.json": Buffer.from('{"baseRevision":null}'),
    },
  });
  const resolve = (url: string) => dispatchCoreCommand({ type: "coreResolveAnchorLink", root, url });
  const scan = async (revisionId: string) =>
    (await dispatchCoreCommand({ type: "coreResultCards", root, revisionId, drafts: [] })) as ResultScan;
  const link = async (anchor: DocumentAnchor) =>
    (await dispatchCoreCommand({
      type: "coreCreateAnchorLink",
      root,
      selection: { originalAnchors: [anchor], baseRevision: revision.revisionId, view: { kind: "source" } },
    })) as string;
  return { root, tree, revisionId: revision.revisionId, resolve, scan, link };
}

test("同工程的成果扫描仅取消当前视图的旧查询", { tag: "@good" }, async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-result-views-"));
  try {
    const { root, revisionId, link } = await resultProject(parent, "并排阅读");
    const url = await link({ kind: "unit", unitId: ids.unit });
    await fs.writeFile(path.join(root, "proof.md"), `[核对](${url})`);
    const scan = (viewId: string) =>
      dispatchCoreCommand({ type: "coreResultCards", root, revisionId, drafts: [], viewId });
    const [old, right, left] = await Promise.allSettled([scan("left"), scan("right"), scan("left")]);
    expect(old).toMatchObject({ status: "rejected", reason: { name: "AbortError" } });
    for (const result of [right, left])
      expect(result).toMatchObject({ status: "fulfilled", value: { cards: [{ path: "proof.md" }], issues: [] } });
  } finally {
    await fs.rm(parent, { recursive: true, force: true });
  }
});

test("真实成果查询跨多次正文修订识别选区内每个已退役的句子和段落，保留摘录及有效链接", async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-result-revision-"));
  const movedUnit = randomUUID();
  const movedSentence = randomUUID();
  const movedBlock = randomUUID();
  try {
    const { root, tree, revisionId, resolve, scan, link } = await resultProject(parent, "成果修订", (tree) => {
      tree.sentences[ids.sentence].content[0] = { kind: "text", text: "Value " };
      tree.units[movedUnit] = {
        id: movedUnit,
        sectionId: ids.section,
        kind: "paragraph",
        sentenceIds: [movedSentence],
      };
      tree.sentences[movedSentence] = {
        id: movedSentence,
        unitId: movedUnit,
        content: [{ kind: "text", text: "Stable paragraph." }],
      };
      tree.blocks.push({ id: movedBlock, sectionId: ids.section, kind: "unit", unitId: movedUnit });
      tree.sections[ids.section].unitIds.push(movedUnit);
    });
    const firstLength = tree.sentences[ids.sentence].content.reduce(
      (sum, part) => sum + (part.kind === "text" ? part.text.length : 1),
      0,
    );
    const secondLength = "Second 😀 é sentence.".length;
    const sentenceSpan = createRangeAnchor(tree, [
      { unitId: ids.unit, sentenceId: ids.sentence, start: firstLength - 9, end: firstLength },
      { unitId: ids.unit, sentenceId: ids.secondSentence, start: 0, end: 6 },
    ]);
    const paragraphSpan = createRangeAnchor(tree, [
      { unitId: ids.unit, sentenceId: ids.secondSentence, start: secondLength - 9, end: secondLength },
      { unitId: ids.secondUnit, sentenceId: ids.thirdSentence, start: 0, end: 4 },
    ]);
    const changed = createRangeAnchor(tree, [{ unitId: ids.unit, sentenceId: ids.sentence, start: 0, end: 5 }]);
    const moved = createRangeAnchor(tree, [{ unitId: movedUnit, sentenceId: movedSentence, start: 0, end: 6 }]);
    const [sentenceUrl, paragraphUrl, changedUrl, movedUrl] = await Promise.all(
      [sentenceSpan, paragraphSpan, changed, moved].map(link),
    );
    const wrongPaper = encodeAnchorLink({ tree: testSelectionTree(randomUUID()) }, revisionId, {
      kind: "sentence",
      unitId: ids.unit,
      sentenceId: ids.secondSentence,
    });
    const malformed = "paper://anchor/v9/x";
    const payload = parseAnchorLinkPayload(changedUrl);
    const badRange =
      "paper://anchor/v1/" +
      Buffer.from(
        JSON.stringify({
          ...payload,
          anchor: { ...changed, ranges: [{ ...changed.ranges[0], end: 999 }] },
        }),
      ).toString("base64url");
    await expect(resolve(badRange)).rejects.toThrow("链接格式或版本无效");
    await fs.writeFile(
      path.join(root, "links.md"),
      [sentenceUrl, paragraphUrl, changedUrl, movedUrl, wrongPaper, malformed]
        .map((url, index) => `[证据 ${index + 1}](${url})`)
        .join("\n\n"),
    );
    expect((await scan(revisionId)).cards).toHaveLength(4);
    const next = await publishDocumentCorrections({
      root,
      baseRevision: revisionId,
      revisionId: randomUUID(),
      corrections: [
        { type: "unit-move", unitId: movedUnit, beforeUnitId: ids.unit },
        { type: "unit-delete", unitId: ids.secondUnit, expected: unitLogicalText(tree, ids.secondUnit) },
      ],
    });
    await expect(scan(revisionId)).rejects.toThrow("正文已更新，请刷新工程后查看关联成果。");
    await expect(resolve(movedUrl)).resolves.toMatchObject({ anchor: moved, revisionId: next.revisionId });
    await expect(resolve(sentenceUrl)).resolves.toMatchObject({ anchor: sentenceSpan });
    await expect(resolve(paragraphUrl)).rejects.toThrow("原文已删除");
    const expected = unitEditText(tree, ids.unit);
    expect(expected.slice(-secondLength)).toBe("Second 😀 é sentence.");
    const latest = await publishDocumentCorrections({
      root,
      baseRevision: next.revisionId,
      revisionId: randomUUID(),
      corrections: [
        {
          type: "unit-text",
          unitId: ids.unit,
          expected,
          text: expected.slice(0, -secondLength).replace("Value", "Proof"),
        },
      ],
    });
    const result = await scan(latest.revisionId);
    expect(result.cards).toMatchObject([{ anchor: moved, occurrences: [{ url: movedUrl }] }]);
    expect(result.cards).toHaveLength(1);
    expect(result.issues).toEqual([
      { path: "links.md", line: 1, reason: "removed", excerpt: sentenceSpan.quote.text },
      { path: "links.md", line: 3, reason: "removed", excerpt: paragraphSpan.quote.text },
      { path: "links.md", line: 5, reason: "source-changed", excerpt: "Value" },
      { path: "links.md", line: 9, reason: "wrong-paper", excerpt: "Second 😀 é sentence." },
      { path: "links.md", line: 11, reason: "invalid", excerpt: "证据 6" },
    ]);
    await expect(resolve(sentenceUrl)).rejects.toThrow(`原引用摘录：${sentenceSpan.quote.text}`);
    await expect(resolve(paragraphUrl)).rejects.toThrow(`原引用摘录：${paragraphSpan.quote.text}`);
    await expect(resolve(changedUrl)).rejects.toThrow("原文已变化。原引用摘录：Value");
    await expect(resolve(wrongPaper)).rejects.toThrow("链接属于另一篇论文");
    await expect(resolve(malformed)).rejects.toThrow("链接格式或版本无效");
    await expect(resolve(movedUrl)).resolves.toMatchObject({ anchor: moved, revisionId: latest.revisionId });
  } finally {
    await fs.rm(parent, { recursive: true, force: true });
  }
});

test("真实成果查询按引用选区核对重译，其他选区仍能跳转", async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-result-translation-"));
  try {
    const { root, tree, revisionId, resolve, scan } = await resultProject(parent, "成果重译");
    const unit = readerProjectionUnits(buildReaderProjection(tree)).find((item) => item.unitId === ids.unit)!;
    const translate = (first: string, second: string) => {
      const sentences = [
        {
          sentenceId: ids.sentence,
          content: [
            { kind: "text" as const, text: first },
            { kind: "atom" as const, atomId: ids.atom },
          ],
        },
        { sentenceId: ids.secondSentence, content: [{ kind: "text" as const, text: second }] },
      ];
      return commitTranslationUnit({
        root,
        baseRevision: revisionId,
        language: "zh",
        generator: { provider: "controlled", model: "controlled-translate", promptVersion: 1, schemaVersion: 1 },
        unit: { unitId: ids.unit, sentences },
        digests: translationSentenceDigests(tree, unit, sentences),
      });
    };
    const first = await translate("数值为", "第二句。");
    const translationLink = async (sentenceId: string, quote: { text: string; before: string; after: string }) =>
      (await dispatchCoreCommand({
        type: "coreCreateAnchorLink",
        root,
        selection: {
          baseRevision: revisionId,
          originalAnchors: [{ kind: "sentence", unitId: ids.unit, sentenceId }],
          view: {
            kind: "translation",
            language: "zh",
            translationRevision: first.translationRevision,
            ranges: [{ unitId: ids.unit, sentenceId, start: 0, end: 2 }],
            quote,
          },
        },
      })) as string;
    const stable = await translationLink(ids.sentence, { text: "数值", before: "", after: "为3.14" });
    const changed = await translationLink(ids.secondSentence, { text: "第二", before: "", after: "句。" });
    await fs.writeFile(path.join(root, "views.md"), `[保留](${stable})\n\n[重译](${changed})`);
    expect((await scan(revisionId)).cards).toHaveLength(2);
    const next = await translate("数值是", "改写的句子。");
    expect(next.translationRevision).not.toBe(first.translationRevision);
    const result = await scan(revisionId);
    expect(result.cards).toHaveLength(1);
    expect(result.cards[0]).toMatchObject({
      view: { quote: { text: "数值", before: "", after: "是3.14" } },
      occurrences: [{ url: stable }],
    });
    expect(result.issues).toEqual([{ path: "views.md", line: 3, reason: "translation-changed", excerpt: "第二" }]);
    await expect(resolve(stable)).resolves.toMatchObject({
      revisionId,
      view: { quote: { text: "数值", before: "", after: "是3.14" } },
    });
    await expect(resolve(changed)).rejects.toThrow("译文已变化或不可用。原引用摘录：第二");
  } finally {
    await fs.rm(parent, { recursive: true, force: true });
  }
});
