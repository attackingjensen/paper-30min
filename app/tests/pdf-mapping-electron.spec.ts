import { expect, test, type Locator } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import type { DocumentTree } from "../src/shared/document/tree";
import type { PdfParseFactsFile } from "../src/shared/parsing";
import { choose, expectPdfRendered, page, registerDesktopFixture, sandbox } from "./desktop-fixture";
import { mappingPdf, mappingTree } from "./fixtures/pdf-mapping";

registerDesktopFixture();

const lines = [
  "Alpha paragraph one.",
  "Bravo paragraph two.",
  "Charlie paragraph three.",
  "Delta paragraph four.",
  "Echo paragraph five.",
  "Foxtrot paragraph six.",
  "Golf paragraph seven.",
  "Hotel paragraph eight.",
  "India paragraph nine.",
  "Juliet paragraph ten.",
];

const pane = (side: "左" | "右") => page.getByRole("region", { name: `${side}侧窗格` });
const region = () => pane("右").getByRole("region", { name: "PDF 定位范围" });
const button = (name: string) => page.getByRole("button", { name, exact: true });

async function action(name: string, target: Locator = pane("左")) {
  await target.getByRole("button", { name: "更多操作", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function openProject(root: string, expected: string) {
  await choose(root);
  await button("打开工程文件夹").click();
  await expect(pane("左").locator(".full-reader")).toContainText(expected);
}

async function commitTree(root: string, tree: DocumentTree, sourceSnapshotId: string) {
  const document = Buffer.from(JSON.stringify(tree));
  await commitRevision({
    root,
    baseRevision: null,
    sourceSnapshotId,
    files: {
      "document.json": document,
      "source-base.json": document,
      "changeset.json": Buffer.from('{"baseRevision":null}'),
      "tombstones.json": Buffer.from("[]"),
    },
  });
}

async function localProject() {
  const { root, manifest } = await createProject({ parent: sandbox, name: "定位样本" });
  const tree = mappingTree(manifest.paper.id, lines);
  const source = await publishSourceSnapshot({
    root,
    files: { "paper.html": Buffer.from("<article>定位样本</article>") },
    metadata: { kind: "arxiv", baseId: "2401.01234", version: 2, canonicalId: "2401.01234v2" },
  });
  await commitTree(root, tree, source.sourceSnapshotId);
  await releaseProjectWriter(root);
  await openProject(root, lines[0]);
}

async function parsedProject(pdf: Buffer, facts: PdfParseFactsFile) {
  const { root, manifest } = await createProject({ parent: sandbox, name: "定位样本" });
  const tree = mappingTree(manifest.paper.id, lines);
  const units = Object.values(tree.units);
  units[0].sourceAliases = ["page-1/b1"];
  units[3].sourceAliases = ["page-3"];
  units[4].sourceAliases = ["page-4/b1"];
  const original = path.join(sandbox, "paper-original.pdf");
  await fs.writeFile(original, pdf);
  const saved = await snapshotLocalPdf({ root, source: original });
  if (!saved.ok) throw new Error(saved.diagnostic.code);
  const parse = await publishSourceSnapshot({
    root,
    files: { "facts.json": Buffer.from(JSON.stringify(facts)) },
    metadata: {
      kind: "pdf-parse",
      parentSourceSnapshotId: saved.snapshot.sourceSnapshotId,
      pageCount: facts.pageCount,
    },
  });
  await commitTree(root, tree, parse.sourceSnapshotId);
  await releaseProjectWriter(root);
  await openProject(root, lines[0]);
}

async function pairLocal(name: string, pdf: Buffer) {
  const file = path.join(sandbox, name);
  await fs.writeFile(file, pdf);
  await choose(file);
  await action("自选 PDF 对照");
  await expectPdfRendered();
  await expect(pane("右").getByLabel("PDF 对照身份")).toContainText(`自选 PDF · ${name}`);
  const scope = region();
  await expect(scope).toBeVisible();
  return { file, scope };
}

async function pairOriginal() {
  await action("在侧边对照 PDF");
  await expectPdfRendered();
  await expect(pane("右").getByLabel("PDF 对照身份")).toContainText("同源 PDF");
  const scope = region();
  await expect(scope).toBeVisible();
  return scope;
}

async function openEvidence(scope: Locator) {
  const details = scope.locator("details");
  await expect(details).toHaveCount(1);
  const summary = details.locator("summary");
  await expect(summary).toContainText("查看定位依据");
  if (!(await details.evaluate((element) => element.hasAttribute("open")))) await summary.click();
  const items = details.locator("ol > li");
  await expect(items.first()).toBeVisible();
  return items;
}

async function expectEntry(items: Locator, index: number, excerpt: string, level: string, reason: RegExp) {
  const item = items.nth(index);
  await expect(item).toContainText(excerpt);
  await expect(item).toContainText(level);
  await expect(item).toContainText(reason);
}

const allowed = (scope: Locator) => scope.getByText("允许跟随", { exact: true });
const confirmButton = (scope: Locator) => scope.getByRole("button", { name: "确认允许跟随", exact: true });

test("自选 PDF 零匹配只允许手动浏览，翻页后仍不提供跟随", async () => {
  await localProject();
  const { scope } = await pairLocal(
    "zero.pdf",
    mappingPdf([{ lines: ["Unrelated opening line."] }, { lines: ["Unrelated closing line."] }]),
  );
  await expect(scope).toContainText("文本区域匹配 0 / 10（0%）");
  await expect(scope).toContainText("仅手动浏览");
  await expect(scope).not.toContainText("可能错版");
  await expect(confirmButton(scope)).toHaveCount(0);
  await expect(allowed(scope)).toHaveCount(0);
  await button("PDF 下一页").click();
  await expect(pane("右").getByRole("group", { name: "PDF 阅读工具" })).toContainText("2 / 2");
  await expect(scope).toContainText("文本区域匹配 0 / 10（0%）");
  await expect(scope).toContainText("仅手动浏览");
  await expect(confirmButton(scope)).toHaveCount(0);
});

test("自选 PDF 2/10 提示可能错版，确认后允许跟随，重开配对清除确认", async () => {
  await localProject();
  const { file, scope } = await pairLocal("low.pdf", mappingPdf([{ lines: [lines[0]] }, { lines: [lines[1]] }]));
  await expect(scope).toContainText("文本区域匹配 2 / 10（20%）");
  await expect(scope).toContainText("可能错版");
  await expect(confirmButton(scope)).toBeVisible();
  await expect(allowed(scope)).toHaveCount(0);
  await confirmButton(scope).click();
  await expect(scope).not.toContainText("可能错版");
  await expect(confirmButton(scope)).toHaveCount(0);
  await expect(allowed(scope)).not.toHaveCount(0);
  await button("关闭 自选 PDF · low.pdf").click();
  await expect(pane("右")).toHaveCount(0);
  await choose(file);
  await action("自选 PDF 对照");
  await expectPdfRendered();
  const reopened = region();
  await expect(reopened).toContainText("文本区域匹配 2 / 10（20%）");
  await expect(reopened).toContainText("可能错版");
  await expect(confirmButton(reopened)).toBeVisible();
  await expect(allowed(reopened)).toHaveCount(0);
});

test("自选 PDF 3/10 达到 30% 阈值直接允许跟随", async () => {
  await localProject();
  const { scope } = await pairLocal(
    "threshold.pdf",
    mappingPdf([{ lines: [lines[0]] }, { lines: [lines[1]] }, { lines: [lines[2]] }]),
  );
  await expect(scope).toContainText("文本区域匹配 3 / 10（30%）");
  await expect(allowed(scope)).not.toHaveCount(0);
  await expect(scope).not.toContainText("可能错版");
  await expect(confirmButton(scope)).toHaveCount(0);
});

test("自选 PDF 4/10 允许跟随，证据列出文本区域与无法定位并保持手动翻页", async () => {
  await localProject();
  const { scope } = await pairLocal(
    "high.pdf",
    mappingPdf([{ lines: [lines[0]] }, { lines: [lines[1]] }, { lines: [lines[2]] }, { lines: [lines[3]] }]),
  );
  await expect(scope).toContainText("文本区域匹配 4 / 10（40%）");
  await expect(allowed(scope)).not.toHaveCount(0);
  await expect(scope).not.toContainText("可能错版");
  await expect(confirmButton(scope)).toHaveCount(0);
  const items = await openEvidence(scope);
  await expect(items).toHaveCount(10);
  for (let index = 0; index < 4; index++) {
    await expectEntry(items, index, lines[index], "文本区域", /唯一匹配/);
  }
  for (let index = 4; index < lines.length; index++) {
    await expectEntry(items, index, lines[index], "无法定位", /未找到完整匹配/);
  }
  await button("PDF 下一页").click();
  await expect(pane("右").getByRole("group", { name: "PDF 阅读工具" })).toContainText("2 / 4");
  await expect(scope).toContainText("文本区域匹配 4 / 10（40%）");
  await expect(allowed(scope)).not.toHaveCount(0);
});

test("同源低比例不套用阈值，证据展示五种定位等级与旋转降级", async () => {
  const facts: PdfParseFactsFile = {
    formatVersion: 1,
    pageCount: 4,
    pages: [
      {
        page: 1,
        width: 600,
        height: 800,
        modelSettings: {},
        blocks: [{ blockId: 1, label: "text", order: 1, groupId: null, bbox: [20, 40, 300, 60] }],
        assets: [],
      },
      { page: 2, width: 600, height: 800, modelSettings: {}, blocks: [], assets: [] },
      { page: 3, width: 600, height: 800, modelSettings: {}, blocks: [], assets: [] },
      {
        page: 4,
        width: 600,
        height: 800,
        modelSettings: {},
        blocks: [{ blockId: 1, label: "text", order: 1, groupId: null, bbox: [20, 40, 300, 60] }],
        assets: [],
      },
    ],
  };
  await parsedProject(
    mappingPdf([
      { lines: [lines[0]] },
      { lines: [lines[1]] },
      { lines: [lines[2]] },
      { lines: [lines[2]], rotation: 90 },
    ]),
    facts,
  );
  const scope = await pairOriginal();
  await expect(scope).toContainText("文本区域匹配 2 / 10（20%）");
  await expect(allowed(scope)).not.toHaveCount(0);
  await expect(scope).not.toContainText("可能错版");
  await expect(confirmButton(scope)).toHaveCount(0);
  const items = await openEvidence(scope);
  await expect(items).toHaveCount(10);
  await expectEntry(items, 0, lines[0], "原解析区域", /校准/);
  await expectEntry(items, 1, lines[1], "文本区域", /唯一匹配/);
  await expectEntry(items, 2, lines[2], "多个候选", /出现多次/);
  await expectEntry(items, 3, lines[3], "仅页级定位", /页码有效/);
  await expectEntry(items, 4, lines[4], "仅页级定位", /旋转/);
  for (let index = 5; index < lines.length; index++) {
    await expectEntry(items, index, lines[index], "无法定位", /未找到完整匹配/);
  }
});
