import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readPdfMapping } from "../src/main/pdf/mapping";
import { pdfTermLimit } from "../src/main/pdf/mapping-text";
import { preparePdfReference } from "../src/main/pdf/reference";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import { ProjectChanges } from "../src/main/project-watcher";
import type { DocumentTree } from "../src/shared/document/tree";
import { followPermission } from "../src/shared/pdf-mapping";
import { referencePath, type PdfReference, type PdfReferenceChoice } from "../src/shared/pdf-reference";
import { mappingPdf, mappingTree } from "./fixtures/pdf-mapping";

let sandbox: string;
let root: string;
let paperId: string;

test.beforeEach(async () => {
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-mapping-"));
  const project = await createProject({ parent: sandbox, name: "定位" });
  root = project.root;
  paperId = project.manifest.paper.id;
});

test.afterEach(async () => {
  await releaseProjectWriter(root);
  await fs.rm(sandbox, { force: true, recursive: true });
});

function publish(tree: DocumentTree, sourceSnapshotId: string, baseRevision: string | null = null, source = tree) {
  return commitRevision({
    root,
    sourceSnapshotId,
    baseRevision,
    files: {
      "document.json": Buffer.from(JSON.stringify(tree)),
      "source-base.json": Buffer.from(JSON.stringify(source)),
      "changeset.json": Buffer.from(JSON.stringify({ baseRevision })),
      "tombstones.json": Buffer.from("[]"),
    },
  });
}

async function pair(tree: DocumentTree, pdf: Buffer, facts?: unknown) {
  const source = path.join(sandbox, "原件.pdf");
  await fs.writeFile(source, pdf);
  const original = await snapshotLocalPdf({ root, source });
  if (!original.ok) throw new Error(original.diagnostic.code);
  const { sourceSnapshotId } = await publishSourceSnapshot({
    root,
    metadata: { kind: "pdf-parse", parentSourceSnapshotId: original.snapshot.sourceSnapshotId },
    files: facts ? { "facts.json": Buffer.from(JSON.stringify(facts)) } : { "document.md": Buffer.from("Paper") },
  });
  const { revisionId } = await publish(tree, sourceSnapshotId);
  async function prepare(choice: PdfReferenceChoice) {
    const result = await preparePdfReference(
      {
        type: "corePdfReference",
        root,
        operationId: randomUUID(),
        baseRevision: revisionId,
        choice,
      },
      new AbortController().signal,
    );
    return result.reference;
  }
  const reference = await prepare({ kind: "auto" });
  function query(ref: PdfReference = reference, baseRevision = revisionId) {
    return readPdfMapping({ type: "corePdfMapping", root, reference: ref, path: referencePath(ref), baseRevision });
  }
  return { query, reference, revisionId, sourceSnapshotId, source, prepare };
}

test("同源图表与分组区域按真实校准优先，旋转、预处理和无效区域降级；自选同字节也不借用页码", async () => {
  const lines = ["First paragraph.", "Second paragraph.", "Unreadable.", "Rotated.", "Preprocessed."];
  const tree = mappingTree(paperId, lines);
  const [first, second, missing, rotated, processed] = Object.values(tree.units);
  first.sourceAliases = ["page-1/b0", "page-1/b2"];
  second.sourceAliases = ["page-1/b3"];
  missing.sourceAliases = ["page-1/b9"];
  rotated.sourceAliases = ["page-2/b0"];
  processed.sourceAliases = ["page-3/b0"];
  const table = tree.blocks[2].id;
  missing.kind = "table-cell";
  tree.blocks[2] = {
    kind: "table",
    id: table,
    sectionId: first.sectionId,
    captionUnitId: null,
    rows: [[{ unitId: missing.id, rowSpan: 1, columnSpan: 1 }]],
    sourceAliases: ["page-1/b9"],
  };
  const figure = randomUUID();
  tree.blocks.splice(1, 0, {
    kind: "figure",
    id: figure,
    sectionId: first.sectionId,
    asset: null,
    warning: "未提供图像",
    captionUnitId: null,
    sourceAliases: ["page-1/b1"],
  });
  const pages = [1, 2, 3].map((page) => ({
    page,
    width: 1200,
    height: 1600,
    modelSettings: { use_doc_preprocessor: page === 3 },
    assets: [],
    blocks: [0, 1, 2, 3].map((blockId) => ({
      blockId,
      label: blockId === 1 ? "image" : "text",
      order: blockId,
      groupId: null,
      bbox: [80, 60 + blockId * 20, blockId === 3 ? 1500 : 400, 80 + blockId * 20],
    })),
  }));
  const pdf = mappingPdf([{ lines: lines.slice(0, 2) }, { lines: [lines[3]], rotation: 90 }, { lines: [] }]);
  const { query, prepare, source } = await pair(tree, pdf, { formatVersion: 1, pageCount: 3, pages });
  const main = await query();
  expect(main).toMatchObject({ matched: 2, total: 5 });
  expect(main.entries[first.id].location).toMatchObject({
    kind: "parsed",
    textRegions: expect.arrayContaining([expect.objectContaining({ page: 1 })]),
  });
  await expect(query()).resolves.toMatchObject({ cache: "reused", matched: 2, total: 5 });
  expect(main.entries[first.id].location).toMatchObject({
    kind: "parsed",
    regions: [
      { page: 1, x: 40, y: 30, width: 160, height: 10 },
      { page: 1, x: 40, y: 50, width: 160, height: 10 },
    ],
  });
  expect(main.entries[figure]).toMatchObject({
    subject: "block",
    location: { kind: "parsed", regions: [{ page: 1, y: 40 }] },
  });
  const exact = main.entries[second.id].location;
  if (exact.kind !== "text") throw new Error("未获得文本区域");
  expect(exact.regions[0].page).toBe(1);
  expect(exact.regions[0].x).toBeCloseTo(40, -1);
  expect(exact.regions[0].y).toBeGreaterThan(50);
  expect(exact.regions[0].y).toBeLessThan(70);
  expect(exact.regions[0].width).toBeGreaterThan(0);
  expect(exact.regions[0].height).toBeGreaterThan(0);
  expect(main.entries[table]).toMatchObject({ subject: "block", location: { kind: "page", page: 1 } });
  expect(main.entries[missing.id].location).toMatchObject({ kind: "page", page: 1 });
  expect(main.entries[rotated.id].location).toMatchObject({
    kind: "page",
    page: 2,
    reason: expect.stringContaining("旋转"),
  });
  expect(main.entries[processed.id].location).toMatchObject({ kind: "page", page: 3 });
  const copy = await query(await prepare({ kind: "local", source }));
  expect(copy.key).not.toBe(main.key);
  expect(copy.matched).toBe(2);
  expect(copy.entries[first.id].location.kind).toBe("text");
  for (const id of [missing.id, figure, table, processed.id]) expect(copy.entries[id].location.kind).toBe("missing");
});

test("唯一且顺序一致才给坐标，重复、重叠、倒序和相似文本不增加覆盖", async () => {
  const tree = mappingTree(paperId, [
    "Opening line.",
    "Echo.",
    "Mirror.",
    "Copy.",
    "Copy.",
    "Later.",
    "Earlier.",
    "Same meaning?",
    "Entire phrase.",
    "phrase.",
    "End.",
  ]);
  const pdf = mappingPdf([
    { lines: ["Opening line.", "Echo.", "Echo.", "Mirror.", "Copy.", "Earlier.", "Later."] },
    { lines: ["Mirror.", "Same meaning.", "Entire phrase.", "End."] },
  ]);
  const { query } = await pair(tree, pdf);
  const result = await query();
  expect(result.matched).toBe(2);
  const locations = Object.values(result.entries).map((entry) => entry.location);
  expect(locations.map((location) => location.kind)).toEqual([
    "text",
    "ambiguous",
    "ambiguous",
    "missing",
    "missing",
    "missing",
    "missing",
    "missing",
    "missing",
    "missing",
    "text",
  ]);
  expect(locations[1]).toMatchObject({ count: 2, pages: [1] });
  expect(locations[2]).toMatchObject({ count: 2, pages: [1, 2] });
});

test("修订后不沿用别名旧区域，来源更换或摘要不符时即使缓存存在也拒绝定位", async () => {
  const tree = mappingTree(paperId, ["Before."]);
  const [unit] = Object.values(tree.units);
  unit.sourceAliases = ["page-1/b1"];
  const { query, reference, revisionId, sourceSnapshotId } = await pair(tree, mappingPdf([{ lines: ["Before."] }]));
  const before = await query();
  expect(before.entries[unit.id].location.kind).toBe("text");
  const corrected = structuredClone(tree);
  corrected.sentences[unit.sentenceIds[0]].content = [{ kind: "text", text: "After." }];
  const next = await publish(corrected, sourceSnapshotId, revisionId, tree);
  await expect(query()).rejects.toThrow(/baseRevision/);
  const after = await query(reference, next.revisionId);
  expect(after.key).not.toBe(before.key);
  expect(after.entries[unit.id].location).toMatchObject({ kind: "missing", reason: expect.stringContaining("修订") });
  await fs.writeFile(path.join(root, referencePath(reference)), mappingPdf([{ lines: ["After."] }]));
  await expect(query(reference, next.revisionId)).rejects.toThrow(/摘要不符/);
  const other = await publishSourceSnapshot({
    root,
    files: { "paper.html": Buffer.from("After.") },
    metadata: { kind: "arxiv" },
  });
  const current = await publish(corrected, other.sourceSnapshotId, next.revisionId);
  await expect(query(reference, current.revisionId)).rejects.toThrow(/来源已变化/);
});

test("损坏、截断、超限、保存中断后依据不变，缓存无法写入也能读取", async () => {
  const { query } = await pair(
    mappingTree(paperId, ["Real location.", "Missing."]),
    mappingPdf([{ lines: ["Real location."] }]),
  );
  const first = await query();
  expect(first).toMatchObject({ cache: "created", matched: 1 });
  const directory = path.join(root, ".paper30min/cache/pdf-mapping");
  const file = path.join(directory, first.key + ".json");
  const valid = await fs.readFile(file, "utf8");
  await fs.writeFile(file + ".tmp", valid.slice(0, -20));
  await expect(query()).resolves.toMatchObject({ cache: "reused", entries: first.entries });
  await fs.writeFile(file, valid.replace('"page":1', '"page":7'));
  await expect(query()).resolves.toMatchObject({ cache: "rebuilt", entries: first.entries });
  await fs.truncate(file, 5);
  await expect(query()).resolves.toMatchObject({ cache: "rebuilt", entries: first.entries });
  await fs.truncate(file, 256 * 1024 * 1024 + 1);
  await expect(query()).resolves.toMatchObject({ cache: "rebuilt", entries: first.entries });
  await fs.unlink(file);
  await fs.mkdir(file);
  await expect(query()).resolves.toMatchObject({ cache: "unsaved", entries: first.entries });
  await fs.rmdir(file);
  await expect(query()).resolves.toMatchObject({ cache: "created", entries: first.entries });
});

test("单页或全篇超限时不能用截断索引声称唯一，仍保留可证明的来源页", async () => {
  expect(pdfTermLimit(100, 50_000, 4_950_000)).toBeUndefined();
  expect(pdfTermLimit(101, 1, 5_000_000)).toContain("500 万");
  expect(pdfTermLimit(1, 50_001, 0)).toContain("5 万");
  const tree = mappingTree(paperId, ["Visible.", "Absent."]);
  const [first, second] = Object.values(tree.units);
  second.sourceAliases = ["page-1"];
  const densePage = Array<string>(250).fill("!".repeat(201));
  const { query } = await pair(tree, mappingPdf([{ lines: ["Visible."] }, { lines: densePage }]));
  const result = await query();
  expect(result).toMatchObject({ matched: 0, limitation: expect.stringContaining("5 万"), cache: "unsaved" });
  expect(result.entries[first.id].location.kind).toBe("missing");
  expect(result.entries[second.id].location).toMatchObject({ kind: "page", page: 1 });
});

test("低于阈值不能四舍五入放行，主来源不受错版门槛影响", () => {
  expect(followPermission(true, { matched: 0, total: 10 })).toBe("manual");
  expect(followPermission(true, { matched: 2999, total: 10000 })).toBe("confirm");
  expect(followPermission(true, { matched: 3, total: 10 })).toBe("allowed");
  expect(followPermission(true, { matched: 4, total: 10 })).toBe("allowed");
  expect(followPermission(false, { matched: 0, total: 10 })).toBe("allowed");
});

test("受管对照副本被替换时通知视图重新核对，不将缓存发布当正文变更", async () => {
  const changes = new ProjectChanges();
  const file = `.paper30min/pdf-references/${"a".repeat(64)}.pdf`;
  changes.add("rename", file);
  changes.add("rename", ".paper30min/cache/pdf-mapping/new.json");
  expect(await changes.collect(async () => ({ root }))).toEqual([{ kind: "document", path: file }]);
});
