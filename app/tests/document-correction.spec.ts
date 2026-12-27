// document-core 结构化修正回归（SPEC-document-core §6，SPEC-reader §8，
// paper-30min-qa3.4）：单元/atom 修正、拆分/合并/删除/移动、资产替换与 raw 文本投影；
// 预览与发布同一命令序列，发布前重放并复核 baseRevision；草稿失败不触碰 current。
import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { PNG } from "pngjs";
import {
  commitRevision,
  createProject,
  openProject,
  publishSourceSnapshot,
  readRevisionDocument,
  readRevisionTombstones,
} from "../src/main/project-core";
import { mutateAnnotation } from "../src/main/annotations/commands";
import { dispatchCoreCommand } from "../src/main/core-commands";
import { createRangeAnchor, projectSentenceText } from "../src/shared/document/anchor";
import { readAnnotationStore } from "../src/main/annotations/store";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import { createVerification, readVerificationRecords } from "../src/main/pdf/verification";
import {
  commitTranslationUnit,
  readTranslationProjection,
  translationSentenceDigests,
} from "../src/main/translation/store";
import { buildReaderProjection } from "../src/shared/reader/projection";
import { readerProjectionUnits } from "../src/shared/reader/translation-view";
import { applyDocumentCorrections } from "../src/main/document/correction-engine";
import { previewDocumentCorrections } from "../src/main/correction-preview";
import { publishDocumentCorrections } from "../src/main/document/correction";
import { unitEditText, unitLogicalText } from "../src/shared/document/correction";
import type { DocumentTree } from "../src/shared/document/tree";
import { selectionIds, testSelectionTree } from "./fixtures/document-selection";

let sandbox: string;

test.beforeEach(async () => {
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-correction-"));
});

test.afterEach(async () => {
  await fs.rm(sandbox, { recursive: true, force: true });
});

function json(value: unknown) {
  return Buffer.from(JSON.stringify(value));
}

function revisions() {
  return { baseRevision: randomUUID(), revisionId: randomUUID() };
}

function apply(base: DocumentTree, corrections: unknown[]) {
  return applyDocumentCorrections({ base, ...revisions(), corrections });
}

test("document-core 单元文字修正保留 unit/sentence/atom ID，changeset 标记 changed", () => {
  const base = testSelectionTree(randomUUID());
  const expected = unitEditText(base, selectionIds.unit);
  const result = apply(base, [
    {
      type: "unit-text",
      unitId: selectionIds.unit,
      expected,
      text: expected.replace("remains one sentence.", "is now corrected."),
    },
  ]);
  expect(result.document.atoms[selectionIds.atom]).toEqual(base.atoms[selectionIds.atom]);
  // 普通文字修正不退役句子锚点：句数不变时逐句保留原 ID。
  expect(result.document.units[selectionIds.unit].sentenceIds).toEqual(base.units[selectionIds.unit].sentenceIds);
  const sentenceChange = result.changeset.changes.find((entry) => entry.nodeId === selectionIds.sentence);
  expect(sentenceChange?.status).toBe("changed");
  expect(result.tombstones.some((entry) => entry.nodeType === "sentence")).toBe(false);
  expect(unitLogicalText(result.document, selectionIds.unit)).toContain("is now corrected.");
  // unit 节点内容指纹排除 sentenceIds：句内改写由句子 changed 表达，unit 本身 retained。
  const unitChange = result.changeset.changes.find((entry) => entry.nodeId === selectionIds.unit);
  expect(unitChange?.status).toBe("retained");
  // 输入树不被修改（staging 副本）。
  expect(unitEditText(base, selectionIds.unit)).toBe(expected);
});

test("document-core 修正文本丢失或乱序 atom 占位时拒绝，不产生半修正", () => {
  const base = testSelectionTree(randomUUID());
  const expected = unitEditText(base, selectionIds.unit);
  expect(() =>
    apply(base, [
      {
        type: "unit-text",
        unitId: selectionIds.unit,
        expected,
        text: "no atom placeholder here.",
      },
    ]),
  ).toThrow(/占位/);
});

test("document-core 预期原内容不符时拒绝修正（基线保护）", () => {
  const base = testSelectionTree(randomUUID());
  expect(() =>
    apply(base, [
      {
        type: "unit-text",
        unitId: selectionIds.unit,
        expected: "stale content",
        text: "whatever 3.14",
      },
    ]),
  ).toThrow(/预期不符/);
});

test("document-core 同类型 atom 内容修正保留 ID；类型变化拒绝", () => {
  const base = testSelectionTree(randomUUID());
  const atom = base.atoms[selectionIds.atom];
  const result = apply(base, [
    {
      type: "atom",
      atomId: selectionIds.atom,
      expected: atom,
      kind: "math",
      text: "2.71",
      source: { format: "latex", value: "2.71" },
    },
  ]);
  expect(result.document.atoms[selectionIds.atom]).toMatchObject({
    kind: "math",
    text: "2.71",
    source: { format: "latex", value: "2.71" },
  });
  expect(result.changeset.changes.find((entry) => entry.nodeId === selectionIds.atom)?.status).toBe("changed");
  expect(() =>
    apply(base, [
      {
        type: "atom",
        atomId: selectionIds.atom,
        expected: atom,
        kind: "link",
        text: "x",
        href: "https://example.org/",
      },
    ]),
  ).toThrow(/类型/);
});

test("document-core 拆分单元退役旧 ID 并建立 split tombstone，新单元按顺序进入阅读流", () => {
  const base = testSelectionTree(randomUUID());
  const expected = unitLogicalText(base, selectionIds.secondUnit);
  const result = apply(base, [
    {
      type: "unit-split",
      unitId: selectionIds.secondUnit,
      expected,
      parts: ["First half.", "Second half."],
    },
  ]);
  expect(result.document.units[selectionIds.secondUnit]).toBeUndefined();
  expect(result.tombstones.some((entry) => entry.nodeId === selectionIds.secondUnit && entry.reason === "split")).toBe(
    true,
  );
  const section = result.document.sections[selectionIds.section];
  expect(section.unitIds).toHaveLength(3);
  const texts = section.unitIds.map((id) => unitLogicalText(result.document, id));
  expect(texts).toEqual([unitLogicalText(base, selectionIds.unit), "First half.", "Second half."]);
});

test("document-core 合并相邻单元退役旧 ID（merged），阅读流只留一个合并块", () => {
  const base = testSelectionTree(randomUUID());
  const thirdUnit = randomUUID();
  const thirdSentence = randomUUID();
  const thirdBlock = randomUUID();
  base.units[thirdUnit] = {
    id: thirdUnit,
    sectionId: selectionIds.section,
    kind: "paragraph",
    sentenceIds: [thirdSentence],
  };
  base.sentences[thirdSentence] = {
    id: thirdSentence,
    unitId: thirdUnit,
    content: [{ kind: "text", text: "Third unit." }],
  };
  base.sections[selectionIds.section].unitIds.push(thirdUnit);
  base.blocks.push({ id: thirdBlock, sectionId: selectionIds.section, kind: "unit", unitId: thirdUnit });
  const unitId = selectionIds.unit;
  const references: DocumentTree["atoms"][string][] = [
    {
      id: randomUUID(),
      unitId,
      kind: "cross-reference",
      text: "see below",
      sourceTarget: "next",
      targetUnitId: selectionIds.secondUnit,
    },
    { id: randomUUID(), unitId, kind: "citation", text: "[1]", targetUnitId: thirdUnit },
    { id: randomUUID(), unitId, kind: "footnote-reference", text: "2", targetUnitId: thirdUnit },
    { id: randomUUID(), unitId, kind: "cross-reference", text: "see below", sourceTarget: "next", targetUnitId: null },
    { id: randomUUID(), unitId, kind: "link", text: "external", href: "https://example.org/#next" },
  ];
  for (const atom of references) {
    base.atoms[atom.id] = atom;
    base.sentences[selectionIds.secondSentence].content.push({ kind: "atom", atomId: atom.id });
  }
  const result = apply(base, [
    {
      type: "unit-merge",
      unitIds: [selectionIds.secondUnit, thirdUnit],
      expected: ["Next unit.", "Third unit."],
    },
  ]);
  expect(result.document.units[selectionIds.secondUnit]).toBeUndefined();
  expect(result.document.units[thirdUnit]).toBeUndefined();
  expect(result.tombstones.filter((entry) => entry.reason === "merged").length).toBeGreaterThanOrEqual(2);
  const section = result.document.sections[selectionIds.section];
  expect(section.unitIds).toHaveLength(2);
  expect(unitLogicalText(result.document, section.unitIds[1])).toBe("Next unit. Third unit.");
  expect(result.document.units[unitId]).toEqual(base.units[unitId]);
  expect(references.map(({ id }) => result.document.atoms[id])).toEqual([
    ...references.slice(0, 3).map((atom) => ({ ...atom, targetUnitId: section.unitIds[1] })),
    ...references.slice(3),
  ]);
  expect(
    result.changeset.changes
      .filter((change) => change.status === "changed")
      .map((change) => change.nodeId)
      .sort(),
  ).toEqual([selectionIds.section, ...references.slice(0, 3).map(({ id }) => id)].sort());
});

test("document-core 合并后的句间空白与阅读、编辑和选区一致，保留中日文和已有空白", { tag: "@good" }, () => {
  for (const [left, right, joined] of [
    ["Last.", "Next.", "Last. Next."],
    ["Last. ", "Next.", "Last. Next."],
    ["Last.", " Next.", "Last. Next."],
    ["第一句。", "第二句。", "第一句。第二句。"],
    ["結果は", "次の通り。", "結果は次の通り。"],
  ]) {
    const base = testSelectionTree(randomUUID());
    base.sentences[selectionIds.secondSentence].content = [{ kind: "text", text: left }];
    base.sentences[selectionIds.thirdSentence].content = [{ kind: "text", text: right }];
    const unitIds = [selectionIds.unit, selectionIds.secondUnit];
    const expected = unitIds.map((id) => unitEditText(base, id));
    const { document } = apply(base, [{ type: "unit-merge", unitIds, expected }]);
    const unitId = document.sections[selectionIds.section].unitIds[0];
    const [, from, to] = document.units[unitId].sentenceIds;
    const read = (id: string) =>
      document.sentences[id].content.map((part) => (part.kind === "text" ? part.text : "")).join("");
    expect(read(from) + read(to)).toBe(joined);
    expect(unitLogicalText(document, unitId)).toContain(joined);
    expect(unitEditText(document, unitId)).toContain(joined);
    expect(
      createRangeAnchor(document, [
        { unitId, sentenceId: from, start: 0, end: read(from).length },
        { unitId, sentenceId: to, start: 0, end: right.length },
      ]).quote.text,
    ).toBe(read(from) + "\n" + right);
  }
});

test("document-core 合并多句段落后改字，阅读、编辑和句内公式选区仍一致", { tag: "@good" }, () => {
  for (const [left, right, joined, edit] of [
    ["Last.", "Next.", "Last. Next.", "Last. Edited."],
    ["Last.", "中文。", "Last.中文。", "Last.B."],
    ["Last. ", "Next.", "Last. Next.", "Last. 中文。"],
    ["Last.  ", "Next.", "Last.  Next.", "Last.  Edited."],
    ["Last.", " Next.", "Last. Next.", "Last. Edited."],
    ["第一句。", "第二句。", "第一句。第二句。", "第一句。下一句。"],
    ["結果は", "次の通り。", "結果は次の通り。", "結果は以下の通り。"],
  ]) {
    const base = testSelectionTree(randomUUID());
    const { unit, secondUnit, sentence, secondSentence, thirdSentence, section } = selectionIds;
    base.sentences[secondSentence].content = [{ kind: "text", text: left }];
    base.sentences[thirdSentence].content = [{ kind: "text", text: right }];
    const unitIds = [unit, secondUnit];
    const expected = unitIds.map((id) => unitEditText(base, id));
    const { document } = apply(base, [{ type: "unit-merge", unitIds, expected }]);
    const [unitId] = document.sections[section].unitIds;
    const ids = document.units[unitId].sentenceIds;
    const first = projectSentenceText(base, sentence) + (left.startsWith("Last") ? " " : "");
    const read = (tree: DocumentTree) =>
      tree.units[unitId].sentenceIds.map((id) => projectSentenceText(tree, id)).join("");
    expect(read(document)).toBe(first + joined);
    const original = unitEditText(document, unitId);
    const text = original.replace(joined, edit);
    const result = apply(document, [{ type: "unit-text", unitId, expected: original, text }]);
    expect(read(result.document)).toBe(first + edit);
    expect(unitLogicalText(result.document, unitId)).toBe(first + edit);
    expect(unitEditText(result.document, unitId)).toBe(text);
    expect(result.document.units[unitId].sentenceIds).toEqual(ids);
    expect(result.changeset.changes.filter((item) => item.status === "changed").map((item) => item.nodeId)).toEqual([
      ids[2],
    ]);
    expect(createRangeAnchor(result.document, [{ unitId, sentenceId: ids[0], start: 4, end: 5 }]).quote.text).toBe(
      "3.14",
    );
  }
});

test("document-core 合并后一次改两句不拆开前句的缩写和公式", () => {
  const tree = testSelectionTree(randomUUID());
  const unitIds = [selectionIds.unit, selectionIds.secondUnit];
  const expected = unitIds.map((id) => unitEditText(tree, id));
  const { document } = apply(tree, [{ type: "unit-merge", unitIds, expected }]);
  const [unitId] = document.sections[selectionIds.section].unitIds;
  const ids = document.units[unitId].sentenceIds;
  const original = unitEditText(document, unitId);
  const text = original.replace("Second", "New second").replace("Next", "New next");
  const result = apply(document, [{ type: "unit-text", unitId, expected: original, text }]);
  expect(result.document.units[unitId].sentenceIds).toEqual(ids);
  expect(result.document.sentences[ids[0]]).toEqual(document.sentences[ids[0]]);
  expect(unitEditText(result.document, unitId)).toBe(text);
});

test("document-core 新增句子后按输入保留句间空白", () => {
  const tree = testSelectionTree(randomUUID());
  const unitId = selectionIds.secondUnit;
  const text = "Added.  Next unit.\t第二句。 最后。";
  const result = apply(tree, [{ type: "unit-text", unitId, expected: "Next unit.", text }]);
  const sentences = result.document.units[unitId].sentenceIds.map((id) => projectSentenceText(result.document, id));
  expect(sentences).toEqual(["Added.  ", "Next unit.\t", "第二句。 ", "最后。"]);
  expect(unitEditText(result.document, unitId)).toBe(text);
});

test("document-core 删除单元建立 removed tombstone；引用原子解除目标不猜测", () => {
  const base = testSelectionTree(randomUUID());
  // 给 secondUnit 加一个指向它的 citation。
  const citationId = randomUUID();
  const hostSentence = base.sentences[selectionIds.sentence];
  hostSentence.content.push({ kind: "atom", atomId: citationId });
  base.atoms[citationId] = {
    id: citationId,
    unitId: selectionIds.unit,
    kind: "citation",
    text: "[9]",
    targetUnitId: selectionIds.secondUnit,
  };
  const result = apply(base, [
    {
      type: "unit-delete",
      unitId: selectionIds.secondUnit,
      expected: unitLogicalText(base, selectionIds.secondUnit),
    },
  ]);
  expect(result.document.units[selectionIds.secondUnit]).toBeUndefined();
  expect(
    result.tombstones.some((entry) => entry.nodeId === selectionIds.secondUnit && entry.reason === "removed"),
  ).toBe(true);
  expect(result.document.atoms[citationId]).toMatchObject({ targetUnitId: null });
  expect(result.document.blocks.some((block) => block.id === selectionIds.secondBlock)).toBe(false);
});

test("document-core 移动单元跨章节保留 ID，changeset 记录 moved/changed 而非 removed", () => {
  const base = testSelectionTree(randomUUID());
  const otherSection = randomUUID();
  const otherUnit = randomUUID();
  const otherSentence = randomUUID();
  const otherBlock = randomUUID();
  base.sections[otherSection] = {
    id: otherSection,
    parentSectionId: selectionIds.section,
    title: "子节",
    childSectionIds: [],
    unitIds: [otherUnit],
  };
  base.sections[selectionIds.section].childSectionIds = [otherSection];
  base.units[otherUnit] = {
    id: otherUnit,
    sectionId: otherSection,
    kind: "paragraph",
    sentenceIds: [otherSentence],
  };
  base.sentences[otherSentence] = {
    id: otherSentence,
    unitId: otherUnit,
    content: [{ kind: "text", text: "Anchor unit." }],
  };
  base.blocks.push({ id: otherBlock, sectionId: otherSection, kind: "unit", unitId: otherUnit });
  const result = apply(base, [
    {
      type: "unit-move",
      unitId: selectionIds.secondUnit,
      afterUnitId: otherUnit,
    },
  ]);
  expect(result.document.units[selectionIds.secondUnit].sectionId).toBe(otherSection);
  expect(result.tombstones.some((entry) => entry.nodeId === selectionIds.secondUnit)).toBe(false);
  const order = result.document.sections[otherSection].unitIds;
  expect(order).toEqual([otherUnit, selectionIds.secondUnit]);
});

test("document-core raw block 只接受受控文本投影，HTML 注入被转义", () => {
  const base = testSelectionTree(randomUUID());
  const rawId = randomUUID();
  base.blocks.push({
    id: rawId,
    sectionId: selectionIds.section,
    kind: "raw",
    html: "<p>original</p>",
    text: "original",
    limitations: ["受控投影"],
  });
  const result = apply(base, [
    {
      type: "raw-text",
      blockId: rawId,
      expected: "original",
      text: "<script>alert(1)</script> & more",
    },
  ]);
  const block = result.document.blocks.find((entry) => entry.id === rawId)!;
  expect(block.kind).toBe("raw");
  if (block.kind === "raw") {
    expect(block.text).toBe("<script>alert(1)</script> & more");
    expect(block.html).not.toContain("<script>");
    expect(block.html).toContain("&lt;script&gt;");
  }
});

test("document-core 同一 revisionId 重放修正产生逐字节一致的树（预览即发布内容）", () => {
  const base = testSelectionTree(randomUUID());
  const ids = revisions();
  const corrections = [
    {
      type: "unit-split",
      unitId: selectionIds.secondUnit,
      expected: unitLogicalText(base, selectionIds.secondUnit),
      parts: ["Alpha.", "Beta."],
    },
  ];
  const first = applyDocumentCorrections({ base, ...ids, corrections });
  const second = applyDocumentCorrections({ base, ...ids, corrections });
  expect(JSON.stringify(second.document)).toBe(JSON.stringify(first.document));
  expect(JSON.stringify(second.tombstones)).toBe(JSON.stringify(first.tombstones));
});

async function initialProject(name: string) {
  const created = await createProject({ parent: sandbox, name });
  const tree = testSelectionTree(created.manifest.paper.id);
  const source = await publishSourceSnapshot({
    root: created.root,
    files: { "document.html": Buffer.from("<html>paper</html>") },
  });
  const revision = await commitRevision({
    root: created.root,
    baseRevision: null,
    sourceSnapshotId: source.sourceSnapshotId,
    files: {
      "document.json": json(tree),
      "source-base.json": json(tree),
      "tombstones.json": json([]),
      "changeset.json": json({ baseRevision: null }),
    },
  });
  return { created, tree, source, revision };
}

test("document-core 修正预览不推进 current；发布重放同一命令并复核基线", async () => {
  const { created, tree, revision } = await initialProject("修正预览");
  const corrections = [
    {
      type: "unit-text",
      unitId: selectionIds.unit,
      expected: unitEditText(tree, selectionIds.unit),
      text: unitEditText(tree, selectionIds.unit).replace("remains one sentence.", "is corrected."),
    },
  ];
  const preview = await previewDocumentCorrections({
    root: created.root,
    baseRevision: revision.revisionId,
    corrections,
  });
  expect(preview.baseRevision).toBe(revision.revisionId);
  expect(unitLogicalText(preview.document, selectionIds.unit)).toContain("is corrected.");
  expect((await openProject(created.root)).manifest.paper.currentRevision).toBe(revision.revisionId);

  const published = await publishDocumentCorrections({
    root: created.root,
    baseRevision: revision.revisionId,
    revisionId: preview.revisionId,
    corrections,
  });
  expect(published.revisionId).toBe(preview.revisionId);
  const stored = await readRevisionDocument(created.root, published.revisionId, "document");
  expect(JSON.stringify(stored)).toBe(JSON.stringify(preview.document));
  // source-base 不含本地修正。
  const sourceBase = await readRevisionDocument(created.root, published.revisionId, "source-base");
  expect(unitLogicalText(sourceBase, selectionIds.unit)).not.toContain("is corrected.");
  expect((await openProject(created.root)).manifest.paper.currentRevision).toBe(published.revisionId);
});

test("document-core 预览行内公式修正只统计受影响的原句、批注和已存译文，关联读取失败不报零", async () => {
  const {
    created: { root },
    tree,
    revision: { revisionId: baseRevision },
  } = await initialProject("关联预览");
  const { unit: unitId, sentence, secondSentence, atom: atomId } = selectionIds;
  const unit = readerProjectionUnits(buildReaderProjection(tree)).find((item) => item.unitId === unitId)!;
  const sentences = [
    {
      sentenceId: sentence,
      content: [
        { kind: "text" as const, text: "数值为" },
        { kind: "atom" as const, atomId },
      ],
    },
    { sentenceId: secondSentence, content: [{ kind: "text" as const, text: "第二句。" }] },
  ];
  await commitTranslationUnit({
    root,
    baseRevision,
    language: "zh",
    generator: { provider: "controlled", model: "controlled-translate", promptVersion: 1, schemaVersion: 1 },
    unit: { unitId, sentences },
    digests: translationSentenceDigests(tree, unit, sentences),
  });
  for (const sentenceId of [sentence, secondSentence]) {
    await mutateAnnotation(root, baseRevision, {
      action: "create",
      kind: "highlight",
      comment: "",
      selection: {
        baseRevision,
        originalAnchors: [{ kind: "sentence", unitId, sentenceId }],
        view: { kind: "source" },
      },
    });
  }
  const corrections = [
    {
      type: "atom",
      atomId,
      expected: tree.atoms[atomId],
      kind: "math",
      text: "3.14",
      source: { format: "latex", value: "3.1415" },
    },
  ];
  const preview = () => previewDocumentCorrections({ root, baseRevision, corrections });
  const { impact } = await preview();
  expect(impact).toEqual({ anchors: 1, annotations: 1, translatedSentences: 1, verifications: 0 });
  const baseDir = path.join(root, ".paper30min", "revisions", baseRevision);
  await fs.writeFile(path.join(baseDir, "translations", "zh", "index.json"), "{");
  await fs.writeFile(path.join(baseDir, "annotations.json"), "{");
  expect((await preview()).impact).toEqual({
    anchors: 1,
    annotations: null,
    translatedSentences: null,
    verifications: 0,
  });
  expect((await openProject(root)).currentRevision?.revisionId).toBe(baseRevision);
});

test("document-core 发布前 current 被推进时拒绝修正发布，旧 current 与预览保持", async () => {
  const { created, tree, source, revision } = await initialProject("修正基线竞争");
  const corrections = [
    {
      type: "unit-text",
      unitId: selectionIds.unit,
      expected: unitEditText(tree, selectionIds.unit),
      text: unitEditText(tree, selectionIds.unit) + " tail",
    },
  ];
  const preview = await previewDocumentCorrections({
    root: created.root,
    baseRevision: revision.revisionId,
    corrections,
  });
  // 另一操作推进 current。
  const advanced = await commitRevision({
    root: created.root,
    baseRevision: revision.revisionId,
    sourceSnapshotId: source.sourceSnapshotId,
    files: {
      "document.json": json(tree),
      "source-base.json": json(tree),
      "tombstones.json": json([]),
      "changeset.json": json({ baseRevision: revision.revisionId }),
    },
  });
  await expect(
    publishDocumentCorrections({
      root: created.root,
      baseRevision: revision.revisionId,
      revisionId: preview.revisionId,
      corrections,
    }),
  ).rejects.toThrow(/baseRevision/);
  expect((await openProject(created.root)).manifest.paper.currentRevision).toBe(advanced.revisionId);
});

test("document-core 合并不可跨过无图注的图片，移动不可指向自己或原位置", { tag: "@good" }, () => {
  const base = testSelectionTree(randomUUID());
  const { unit, secondUnit, sentence, atom, section } = selectionIds;
  const move = { type: "unit-move", unitId: unit };
  expect(() => apply(base, [{ ...move, beforeUnitId: unit }])).toThrow(/自身/);
  expect(() => apply(base, [{ ...move, beforeUnitId: secondUnit }])).toThrow(/原位置/);
  expect(() => apply(base, [{ ...move, afterUnitId: randomUUID() }])).toThrow(/不存在/);
  base.sentences[sentence].content = [{ kind: "text", text: "First." }];
  delete base.atoms[atom];
  base.blocks.splice(1, 0, {
    kind: "figure",
    id: randomUUID(),
    sectionId: section,
    asset: null,
    captionUnitId: null,
    warning: "图片缺失",
  });
  const unitIds = [unit, secondUnit];
  const expected = unitIds.map((id) => unitEditText(base, id));
  expect(() => apply(base, [{ type: "unit-merge", unitIds, expected }])).toThrow(/相邻/);
});

test("document-core 换图拒绝脚本、伪装格式、截断数据和超像素声明", { tag: "@good" }, () => {
  const base = testSelectionTree(randomUUID());
  const blockId = randomUUID();
  base.blocks.push({
    id: blockId,
    sectionId: selectionIds.section,
    kind: "figure",
    asset: null,
    captionUnitId: null,
    warning: "原图缺失",
  });
  const replace = (bytes: Uint8Array, mime: string) => apply(base, [{ type: "figure-asset", blockId, bytes, mime }]);
  const svg = Buffer.from("<svg><script>alert(1)</script></svg>");
  const png = PNG.sync.write(new PNG({ width: 1, height: 1 }));
  expect(() => replace(svg, "image/svg+xml")).toThrow(/PNG|JPEG/);
  expect(() => replace(svg, "image/png")).toThrow(/PNG|JPEG/);
  expect(() => replace(png, "image/jpeg")).toThrow(/格式/);
  expect(() => replace(png.subarray(0, 24), "image/png")).toThrow(/PNG|JPEG/);
  png.writeUInt32BE(16_000_001, 16);
  expect(() => replace(png, "image/png")).toThrow(/像素/);
});

test("document-core 移动打断跨段选区时须重新预览后来新增的批注", { tag: "@good" }, async () => {
  const {
    created: { root },
    tree,
    revision: { revisionId: baseRevision },
  } = await initialProject("移动与选区");
  const { unit, secondUnit, secondSentence, thirdSentence } = selectionIds;
  const command = { root, baseRevision, corrections: [{ type: "unit-move", unitId: secondUnit, beforeUnitId: unit }] };
  const first = await previewDocumentCorrections(command);
  expect(first.impact.annotations).toBe(0);
  const incomplete = {
    type: "coreCorrectionPublish" as const,
    ...command,
    revisionId: first.revisionId,
    expectedImpact: first.impact,
  };
  Reflect.deleteProperty(incomplete, "expectedImpact");
  await expect(dispatchCoreCommand(incomplete)).rejects.toThrow(/缺少.*预览/);
  expect((await openProject(root)).currentRevision?.revisionId).toBe(baseRevision);
  const sentence = tree.sentences[secondSentence].content[0];
  if (sentence.kind !== "text") throw new Error("样例句应为纯文本");
  const range = createRangeAnchor(tree, [
    { unitId: unit, sentenceId: secondSentence, start: 0, end: sentence.text.length },
    { unitId: secondUnit, sentenceId: thirdSentence, start: 0, end: 4 },
  ]);
  await mutateAnnotation(root, baseRevision, {
    action: "create",
    kind: "highlight",
    comment: "",
    selection: { baseRevision, originalAnchors: [range], view: { kind: "source" } },
  });
  const confirm = (preview: typeof first) =>
    dispatchCoreCommand({
      ...command,
      type: "coreCorrectionPublish",
      revisionId: preview.revisionId,
      expectedImpact: preview.impact,
    });
  await expect(confirm(first)).rejects.toThrow(/重新预览/);
  expect((await openProject(root)).currentRevision?.revisionId).toBe(baseRevision);
  await expect(fs.stat(path.join(root, "paper/revisions", first.revisionId))).rejects.toMatchObject({ code: "ENOENT" });
  const second = await previewDocumentCorrections(command);
  expect(second.impact.annotations).toBe(1);
  await confirm(second);
  expect((await readAnnotationStore(root, second.revisionId)).sidecar.records).toMatchObject([
    { staleReason: "source-changed", selection: { originalAnchors: [range] } },
  ]);
});

test("document-core 移动保留关联，合并保留公式而退役旧锚点，换图只影响图片核验", async () => {
  const { root, manifest } = await createProject({ parent: sandbox, name: "结构修正" });
  const pdf = await snapshotLocalPdf({ root, source: path.resolve("tests/fixtures/sample_paper.pdf") });
  if (!pdf.ok) throw new Error("样例 PDF 导入失败");
  const tree = testSelectionTree(manifest.paper.id);
  const { unit, secondUnit: unitId, thirdSentence: sentenceId, section, atom } = selectionIds;
  const blockId = randomUUID();
  tree.blocks.push({
    kind: "figure",
    id: blockId,
    sectionId: section,
    asset: null,
    captionUnitId: null,
    warning: "缺图",
  });
  const { revisionId: baseRevision } = await commitRevision({
    root,
    baseRevision: null,
    sourceSnapshotId: pdf.snapshot.sourceSnapshotId,
    files: {
      "document.json": json(tree),
      "source-base.json": json(tree),
      "tombstones.json": json([]),
      "changeset.json": json({ baseRevision: null }),
    },
  });
  const anchor = { kind: "sentence" as const, unitId, sentenceId };
  await mutateAnnotation(root, baseRevision, {
    action: "create",
    kind: "highlight",
    comment: "",
    selection: { baseRevision, originalAnchors: [anchor], view: { kind: "source" } },
  });
  const source = readerProjectionUnits(buildReaderProjection(tree)).find((entry) => entry.unitId === unitId)!;
  const sentences = [{ sentenceId, content: [{ kind: "text" as const, text: "下一段。" }] }];
  await commitTranslationUnit({
    root,
    baseRevision,
    language: "zh",
    generator: { provider: "controlled", model: "controlled-translate", promptVersion: 1, schemaVersion: 1 },
    unit: { unitId, sentences },
    digests: translationSentenceDigests(tree, source, sentences),
  });
  for (const target of [anchor, { kind: "block", blockId }]) {
    await createVerification({
      root,
      expectedRevisionId: baseRevision,
      anchor: target,
      actor: { kind: "user", confirmed: true },
    });
  }
  const move = { root, baseRevision, corrections: [{ type: "unit-move", unitId, beforeUnitId: unit }] };
  const moved = await previewDocumentCorrections(move);
  expect(moved.impact).toEqual({ anchors: 0, annotations: 0, translatedSentences: 0, verifications: 0 });
  await publishDocumentCorrections({ ...move, revisionId: moved.revisionId });
  const movedRecord = (await readAnnotationStore(root, moved.revisionId)).sidecar.records[0];
  expect(movedRecord.staleReason).toBeUndefined();
  expect(movedRecord.selection).toMatchObject({ baseRevision: moved.revisionId, originalAnchors: [anchor] });
  expect((await readTranslationProjection(root, moved.revisionId, "zh")).units).toMatchObject([
    { unitId, sentences: [{ sentenceId, status: "ready" }] },
  ]);
  expect((await readVerificationRecords(root, moved.revisionId))[0].coverage[0].validity).toBe("verified");

  const unitIds = [unitId, unit];
  const merge = {
    root,
    baseRevision: moved.revisionId,
    corrections: [{ type: "unit-merge", unitIds, expected: unitIds.map((id) => unitEditText(tree, id)) }],
  };
  const merged = await previewDocumentCorrections(merge);
  expect(merged.impact).toMatchObject({ annotations: 1, translatedSentences: 1, verifications: 1 });
  await publishDocumentCorrections({ ...merge, revisionId: merged.revisionId });
  const stored = await readRevisionDocument(root, merged.revisionId, "document");
  expect(stored).toEqual(merged.document);
  expect(Object.values(stored.atoms)).toMatchObject([
    { kind: "math", text: "3.14", unitId: stored.sections[section].unitIds[0] },
  ]);
  expect(stored.atoms[atom]).toBeUndefined();
  const retired = (await readRevisionTombstones(root, merged.revisionId)).filter((entry) => entry.reason === "merged");
  expect(retired.map(({ nodeId }) => nodeId)).toEqual(expect.arrayContaining([...unitIds, sentenceId, atom]));
  expect((await readAnnotationStore(root, merged.revisionId)).sidecar.records).toMatchObject([
    { staleReason: "removed", selection: { originalAnchors: [anchor] } },
  ]);
  const translation = await readTranslationProjection(root, merged.revisionId, "zh");
  expect(translation.units).toEqual([]);
  expect(translation.retired).toMatchObject([{ sentenceId, reason: "merged" }]);
  const replace = {
    root,
    baseRevision: merged.revisionId,
    corrections: [
      { type: "figure-asset", blockId, bytes: PNG.sync.write(new PNG({ width: 1, height: 1 })), mime: "image/png" },
    ],
  };
  const replaced = await previewDocumentCorrections(replace);
  expect(replaced.impact).toEqual({ anchors: 1, annotations: 0, translatedSentences: 0, verifications: 1 });
  await publishDocumentCorrections({ ...replace, revisionId: replaced.revisionId });
  expect(await readVerificationRecords(root, replaced.revisionId)).toMatchObject([
    { coverage: [{ nodeId: sentenceId, validity: "removed" }] },
    { coverage: [{ nodeId: blockId, validity: "modified-unreviewed" }] },
  ]);
  expect(await readRevisionDocument(root, replaced.revisionId, "source-base")).toEqual(tree);
});

test("document-core 资产替换经内容寻址进入新 revision，图块摘要与登记一致", async () => {
  const { created, tree, source, revision } = await initialProject("资产替换");
  const figureId = randomUUID();
  const png = PNG.sync.write(new PNG({ width: 1, height: 1 }));
  const hash = createHash("sha256").update(png).digest("hex");
  tree.blocks.push({
    id: figureId,
    sectionId: selectionIds.section,
    kind: "figure",
    asset: null,
    captionUnitId: null,
    warning: "来源图片缺失。",
  });
  const withFigure = await commitRevision({
    root: created.root,
    baseRevision: revision.revisionId,
    sourceSnapshotId: source.sourceSnapshotId,
    files: {
      "document.json": json(tree),
      "source-base.json": json(tree),
      "tombstones.json": json([]),
      "changeset.json": json({ baseRevision: revision.revisionId }),
    },
  });
  const corrections = [{ type: "figure-asset", blockId: figureId, bytes: new Uint8Array(png), mime: "image/png" }];
  const preview = await previewDocumentCorrections({
    root: created.root,
    baseRevision: withFigure.revisionId,
    corrections,
  });
  expect(preview.assets.some((asset) => asset.sha256 === hash && asset.path === `assets/${hash}.png`)).toBe(true);
  const published = await publishDocumentCorrections({
    root: created.root,
    baseRevision: withFigure.revisionId,
    revisionId: preview.revisionId,
    corrections,
  });
  const stored = await readRevisionDocument(created.root, published.revisionId, "document");
  const figure = stored.blocks.find((block) => block.id === figureId)!;
  expect(figure.kind).toBe("figure");
  if (figure.kind === "figure") {
    expect(figure.asset).toMatchObject({ sha256: hash, mime: "image/png" });
    expect(figure.warning).toBeUndefined();
  }
  const tombstones = await readRevisionTombstones(created.root, published.revisionId);
  expect(tombstones).toEqual([]);
});

test("document-core 普通文字修正含字面占位文本时不误绑 atom（令牌唯一）", () => {
  const base = testSelectionTree(randomUUID());
  // 在 atom 前插入与 atom 显示文本相同的字面文字：裸显示文本匹配会误绑。
  const sentence = base.sentences[selectionIds.sentence];
  sentence.content.unshift({ kind: "text", text: "3.14 " });
  const expected = unitEditText(base, selectionIds.unit);
  const result = apply(base, [
    {
      type: "unit-text",
      unitId: selectionIds.unit,
      expected,
      text: expected.replace("remains one sentence.", "is corrected."),
    },
  ]);
  // atom 未被字面 3.14 吞并：仍作为独立 atom 存在，且位于字面文本之后。
  const content = result.document.sentences[selectionIds.sentence].content;
  const atomIndex = content.findIndex((part) => part.kind === "atom" && part.atomId === selectionIds.atom);
  expect(atomIndex).toBeGreaterThan(0);
  expect(
    content
      .slice(0, atomIndex)
      .map((part) => (part.kind === "text" ? part.text : ""))
      .join(""),
  ).toContain("3.14");
  expect(unitLogicalText(result.document, selectionIds.unit)).toContain("is corrected.");
});

test("document-core 重复 atom 占位令牌被拒绝，不猜测唯一位置", () => {
  const base = testSelectionTree(randomUUID());
  const expected = unitEditText(base, selectionIds.unit);
  const token = expected.match(/⟦atom:[0-9a-f-]+⟧/)![0];
  expect(() =>
    apply(base, [
      {
        type: "unit-text",
        unitId: selectionIds.unit,
        expected,
        text: `${token} duplicate ${token}`,
      },
    ]),
  ).toThrow(/重复/);
});

test("document-core 超过 32 MiB 的资产替换在预览边界即拒绝，current 不变", async () => {
  const { created, tree, source, revision } = await initialProject("资产预算");
  const figureId = randomUUID();
  tree.blocks.push({
    id: figureId,
    sectionId: selectionIds.section,
    kind: "figure",
    asset: null,
    captionUnitId: null,
    warning: "来源图片缺失。",
  });
  const withFigure = await commitRevision({
    root: created.root,
    baseRevision: revision.revisionId,
    sourceSnapshotId: source.sourceSnapshotId,
    files: {
      "document.json": json(tree),
      "source-base.json": json(tree),
      "tombstones.json": json([]),
      "changeset.json": json({ baseRevision: revision.revisionId }),
    },
  });
  const oversized = new Uint8Array(32 * 1024 * 1024 + 1);
  await expect(
    previewDocumentCorrections({
      root: created.root,
      baseRevision: withFigure.revisionId,
      corrections: [{ type: "figure-asset", blockId: figureId, bytes: oversized, mime: "image/png" }],
    }),
  ).rejects.toThrow(/32 MiB/);
  expect((await openProject(created.root)).manifest.paper.currentRevision).toBe(withFigure.revisionId);
});
