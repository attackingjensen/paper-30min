import { openCorrection, readerAction, selectCorrectionUnit } from "./reader-actions";
import { measureWorkspace } from "./workspace-sample";
// 原文修正宿主真实 Electron 回归（SPEC-reader §8，paper-30min-qa3.4）：
// 默认只读、显式单元修正、atom 受保护占位、changeset 预览、草稿取消与基线保护；
// 发布经生产 IPC 重放同一命令，current 原子推进，source-base 不含本地修正。
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Locator,
  type Page,
} from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { PNG } from "pngjs";
import { releaseProjectWriter } from "../src/main/project-writer";
import { commitTranslationMeta, translationMetaSources } from "../src/main/translation/store";
import type {
  ProjectCommand,
  ProjectCoreSnapshot,
  ProjectQuery,
  ProjectRevisionRecord,
  SourceSnapshotRecord,
} from "../src/shared/contracts";
import type { DocumentTree } from "../src/shared/document/tree";
import { unitEditText, type CorrectionPreview } from "../src/shared/document/correction";

let sandbox: string;
let desktop: ElectronApplication;
let desktopProcess: ReturnType<ElectronApplication["process"]>;
let page: Page;
let errors: string[];
let remoteRequests: string[];

async function launch() {
  const visible = process.env.PAPER30MIN_TEST_WINDOW === "visible";
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
    ),
    PAPER30MIN_PROFILE: path.join(sandbox, "profile"),
    PAPER30MIN_TEST_WINDOW: visible ? "visible" : "hidden",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  desktop = await electron.launch({ args: ["."], env });
  desktopProcess = desktop.process();
  page = await desktop.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("paper30min://") && !url.startsWith("data:") && !url.startsWith("blob:"))
      remoteRequests.push(url);
  });
  await expect(page.getByRole("heading", { name: "Paper30Min" })).toBeVisible({ timeout: 30000 });
}

async function closeDesktopForCleanup() {
  if (!desktopProcess || desktopProcess.exitCode !== null || desktopProcess.signalCode !== null) return;
  await desktop.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = (...args: unknown[]) => {
      const options = args.at(-1) as Electron.MessageBoxSyncOptions;
      if (options.message !== "有未保存的文档，确定放弃编辑并关闭吗？" || options.buttons?.[1] !== "放弃并关闭")
        throw new Error("测试清理遇到非预期的原生确认框。");
      return 1;
    };
  });
  await desktop.close();
}

test.beforeEach(async () => {
  errors = [];
  remoteRequests = [];
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-reader-correction-"));
  await launch();
});

test.afterEach(async () => {
  try {
    expect(errors).toEqual([]);
    expect(remoteRequests).toEqual([]);
  } finally {
    await closeDesktopForCleanup();
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

function invoke<T>(command: ProjectCommand): Promise<T> {
  return page.evaluate((c) => window.desktop.invoke(c), command) as Promise<T>;
}

function query<T>(request: ProjectQuery): Promise<T> {
  return page.evaluate((q) => window.desktop.query(q), request) as Promise<T>;
}

/** 简单两单元工程：第一段含行内公式 atom，第二段纯文本。 */
function correctionTree(paperId: string) {
  const section = randomUUID();
  const unitA = randomUUID();
  const unitB = randomUUID();
  const sentenceA = randomUUID();
  const sentenceB = randomUUID();
  const atom = randomUUID();
  const blockA = randomUUID();
  const blockB = randomUUID();
  const tree: DocumentTree = {
    documentFormatVersion: 1,
    paperId,
    sections: {
      [section]: { id: section, parentSectionId: null, title: "正文", childSectionIds: [], unitIds: [unitA, unitB] },
    },
    units: {
      [unitA]: { id: unitA, sectionId: section, kind: "paragraph", sentenceIds: [sentenceA] },
      [unitB]: { id: unitB, sectionId: section, kind: "paragraph", sentenceIds: [sentenceB] },
    },
    sentences: {
      [sentenceA]: {
        id: sentenceA,
        unitId: unitA,
        content: [
          { kind: "text", text: "Energy equals " },
          { kind: "atom", atomId: atom },
          { kind: "text", text: " in this study." },
        ],
      },
      [sentenceB]: {
        id: sentenceB,
        unitId: unitB,
        content: [{ kind: "text", text: "Second paragraph stays plain." }],
      },
    },
    atoms: {
      [atom]: { id: atom, unitId: unitA, kind: "math", text: "E=mc²", source: { format: "latex", value: "E=mc^2" } },
    },
    blocks: [
      { id: blockA, sectionId: section, kind: "unit", unitId: unitA },
      { id: blockB, sectionId: section, kind: "unit", unitId: unitB },
    ],
  };
  return { tree, ids: { section, unitA, unitB, sentenceA, sentenceB, atom, blockA, blockB } };
}

async function correctionProject(
  name: string,
  { image, prepare }: { image?: Buffer; prepare?: (paper: ReturnType<typeof correctionTree>) => void } = {},
) {
  const created = await invoke<ProjectCoreSnapshot>({ type: "coreCreate", parent: sandbox, name });
  const { tree, ids } = correctionTree(created.manifest.paper.id);
  prepare?.({ tree, ids });
  const assets: Record<string, Uint8Array> = {};
  if (image) {
    const sha256 = createHash("sha256").update(image).digest("hex");
    const path = `assets/${sha256}.png`;
    assets[path] = new Uint8Array(image);
    tree.blocks.push({
      kind: "figure",
      id: randomUUID(),
      sectionId: ids.section,
      asset: { path, sha256, mime: "image/png" },
      captionUnitId: null,
    });
  }
  const source = await page.evaluate<SourceSnapshotRecord, { root: string }>(
    ({ root }) =>
      window.desktop.invoke({
        type: "corePublishSource",
        root,
        files: { "document.html": new TextEncoder().encode("<html>paper</html>") },
        metadata: { kind: "arxiv", canonicalId: "2401.00002v1", title: "Correction Study" },
      }),
    { root: created.root },
  );
  const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  const revision = await page.evaluate<
    ProjectRevisionRecord,
    { root: string; sourceSnapshotId: string; files: Record<string, Uint8Array> }
  >(
    ({ root, sourceSnapshotId, files }) =>
      window.desktop.invoke({ type: "coreCommit", root, baseRevision: null, sourceSnapshotId, files }),
    {
      root: created.root,
      sourceSnapshotId: source.sourceSnapshotId,
      files: {
        ...assets,
        "document.json": json(tree),
        "source-base.json": json(tree),
        "tombstones.json": json([]),
        "changeset.json": json({ baseRevision: null }),
      },
    },
  );
  return { created, revision, tree, ids, source };
}

async function openFolder(root: string) {
  await desktop.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, root);
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
}

async function refreshWithFocus(reader: Locator) {
  const stamp = randomUUID();
  await reader.evaluate((element, value) => element.setAttribute("data-test-focus-cycle", value), stamp);
  await page.evaluate(async () => {
    window.dispatchEvent(new Event("focus"));
    await window.desktop.query({ type: "preferences" });
  });
  await expect(page.getByRole("button", { name: "刷新工程", exact: true })).toBeEnabled();
  await expect(page.locator(`.full-reader[data-test-focus-cycle="${stamp}"]`)).toBeVisible();
  await expect(reader).toHaveAttribute("data-revision-id", /.+/, { timeout: 15000 });
}

test("reader 默认只读：显式修正入口编辑单元，预览修正后发布新版本", async () => {
  const { created, ids, tree, revision } = await correctionProject("单元修正");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  await expect(reader).toBeVisible();
  // 默认只读：没有 contentEditable 正文。
  expect(await reader.locator("[contenteditable]").count()).toBe(0);
  await openCorrection(page, ids.unitA);
  const host = reader.locator(".correction-host");
  await expect(host).toBeVisible();
  const textarea = host.locator(".correction-text");
  const original = unitEditText(tree, ids.unitA);
  await expect(textarea).toHaveValue(original);
  await expect(host.getByRole("button", { name: "确认发布" })).toBeDisabled();
  // 修改文字但保留 atom 占位。
  await textarea.fill(original.replace("in this study.", "in this corrected study."));
  await host.getByRole("button", { name: "预览修正" }).click();
  const preview = host.locator(".correction-preview");
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("内容变化");
  await expect(preview).toContainText("受影响的关联");
  await expect(preview).toContainText(/锚点 [1-9]\d* 处/);
  await expect(preview).toContainText("高亮与批注");
  await expect(preview).toContainText("核验记录");
  // 预览不推进 current：仍等于初始 revision。
  const before = await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root });
  expect(before.currentRevision?.revisionId).toBe(revision.revisionId);
  await host.getByRole("button", { name: "确认发布" }).click();
  await expect(host).toHaveCount(0);
  await expect(reader.locator(`[data-unit-id="${ids.unitA}"]`)).toContainText("in this corrected study.");
  const after = await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root });
  expect(after.currentRevision?.revisionId).not.toBe(before.currentRevision?.revisionId);
  // atom 保留：KaTeX 仍渲染，ID 不变。
  await expect(reader.locator(`[data-atom-id="${ids.atom}"] .katex`)).toBeVisible();
  // source-base 不含本地修正。
  const sourceBase = await query<DocumentTree>({
    type: "coreReadDocument",
    root: created.root,
    revisionId: after.currentRevision!.revisionId,
    tree: "source-base",
  });
  expect(unitEditText(sourceBase, ids.unitA)).toBe(original);
  await page.screenshot({ path: "test-results/reader-correction-published.png", fullPage: false });
});

test("reader 修正文本丢失 atom 占位被拒绝；草稿保留，取消不修改 current", async () => {
  const { created, ids, revision } = await correctionProject("占位保护");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  const unit = reader.locator(`[data-unit-id="${ids.unitA}"]`);
  await openCorrection(page, ids.unitA);
  const host = reader.locator(".correction-host");
  await host.locator(".correction-text").fill("No placeholder at all.");
  await host.getByRole("button", { name: "预览修正" }).click();
  await expect(host.locator(".correction-error")).toContainText("占位");
  // current 未变。
  const current = await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root });
  expect(current.currentRevision?.revisionId).toBe(revision.revisionId);
  // 取消修正：草稿清空，正文仍是原文。
  await host.getByRole("button", { name: "取消修正" }).click();
  await page.getByRole("button", { name: "丢弃草稿", exact: true }).click();
  await expect(host).toHaveCount(0);
  await expect(unit).toContainText("in this study.");
  const afterCancel = await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root });
  expect(afterCancel.currentRevision?.revisionId).toBe(revision.revisionId);
});

test("reader atom 单独修正入口：同类型内容修正保留 ID，类型不可在编辑器改变", async () => {
  const { created, ids } = await correctionProject("原子修正");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  await openCorrection(page, ids.unitA);
  const host = reader.locator(".correction-host");
  await host.locator(".correction-atom-row").getByRole("button", { name: "修正行内元素" }).click();
  const editor = host.locator(".correction-atom-editor");
  await expect(editor).toContainText("类型不可在此改变");
  await editor.locator("textarea").fill("E=mc^3");
  await refreshWithFocus(reader);
  await expect(editor.locator("textarea")).toHaveValue("E=mc^3");
  await editor.getByRole("button", { name: "保存行内修正" }).click();
  await refreshWithFocus(reader);
  await host.getByRole("button", { name: "预览修正" }).click();
  await expect(host.locator(".correction-preview")).toBeVisible();
  await host.locator(".correction-atom-row").getByRole("button", { name: "修正行内元素" }).click();
  await expect(editor.locator("textarea")).toHaveValue("E=mc^3");
  await editor.locator("textarea").fill("E=mc^4");
  await expect(host.getByRole("button", { name: "确认发布" })).toBeDisabled();
  await editor.getByRole("button", { name: "取消", exact: true }).click();
  await expect(host.locator(".correction-preview")).toBeVisible();
  await expect(host.getByRole("button", { name: "确认发布" })).toBeEnabled();
  await host.getByRole("button", { name: "确认发布" }).click();
  await expect(host).toHaveCount(0);
  // atom ID 保留，来源表示已更新。
  const atom = reader.locator(`.reader-atom[data-atom-id="${ids.atom}"]`);
  await expect(atom).toBeVisible();
  const current = await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root });
  const document = await query<DocumentTree>({
    type: "coreReadDocument",
    root: created.root,
    revisionId: current.currentRevision!.revisionId,
    tree: "document",
  });
  expect(document.atoms[ids.atom]).toMatchObject({
    kind: "math",
    source: { format: "latex", value: "E=mc^3" },
  });
});

test("reader 基线被外部推进后修正发布被拒绝，草稿保留且正文仍可读", async () => {
  const { created, ids, revision, source, tree } = await correctionProject("基线竞争");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  await openCorrection(page, ids.unitA);
  const host = reader.locator(".correction-host");
  const original = unitEditText(tree, ids.unitA);
  await host.locator(".correction-text").fill(`${original} baseline edit`);
  await host.getByRole("button", { name: "预览修正" }).click();
  await expect(host.locator(".correction-preview")).toBeVisible();
  const stamp = randomUUID();
  await reader.evaluate((element, value) => element.setAttribute("data-test-focus-cycle", value), stamp);
  const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  const advanced = await page.evaluate<
    ProjectRevisionRecord,
    { root: string; baseRevision: string; sourceSnapshotId: string; files: Record<string, Uint8Array> }
  >(
    ({ root, baseRevision, sourceSnapshotId, files }) =>
      window.desktop.invoke({ type: "coreCommit", root, baseRevision, sourceSnapshotId, files }),
    {
      root: created.root,
      baseRevision: revision.revisionId,
      sourceSnapshotId: source.sourceSnapshotId,
      files: {
        "document.json": json(tree),
        "source-base.json": json(tree),
        "tombstones.json": json([]),
        "changeset.json": json({ baseRevision: revision.revisionId }),
      },
    },
  );
  await expect(page.locator(`.full-reader[data-test-focus-cycle="${stamp}"]`)).toHaveCount(0, { timeout: 15000 });
  // 修正宿主检测到基线变化后主动禁止发布并保留草稿（SPEC §8.6）。
  await expect(reader).toHaveAttribute("data-revision-id", advanced.revisionId, { timeout: 15000 });
  await expect(host.getByRole("button", { name: "确认发布" })).toBeDisabled();
  await expect(host.locator(".correction-error").filter({ hasText: "基线已变化" })).toBeVisible();
  // 草稿保留：文本仍在编辑器中；current 是外部推进的结果。
  await expect(host.locator(".correction-text")).toHaveValue(`${original} baseline edit`);
  const editor = host.locator(".correction-atom-editor");
  await host.locator(".correction-atom-row").getByRole("button", { name: "修正行内元素" }).click();
  await editor.locator("textarea").fill("E=mc^4");
  await editor.getByRole("button", { name: "取消", exact: true }).click();
  await refreshWithFocus(reader);
  await expect(host.locator(".correction-error").filter({ hasText: "基线已变化" })).toBeVisible();
  await expect(host.getByRole("button", { name: "确认发布" })).toBeDisabled();
  const current = await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root });
  expect(current.currentRevision?.revisionId).toBe(advanced.revisionId);
  await page.getByRole("button", { name: "返回阅读" }).click();
  await expect(reader.locator(`[data-unit-id="${ids.unitA}"]`)).toContainText("in this study.");
});

test("reader 删除单元经预览发布：旧锚点退役，正文其余单元不受影响", async () => {
  const { created, ids } = await correctionProject("删除单元");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  await openCorrection(page, ids.unitB);
  const host = reader.locator(".correction-host");
  await host.getByRole("button", { name: "删除本段" }).click();
  await expect(host.locator(".correction-pending")).toContainText("将删除本段");
  await host.getByRole("button", { name: "预览修正" }).click();
  await expect(host.locator(".correction-preview")).toContainText("删除");
  await expect(host.locator(".correction-removed-note")).toContainText("原选区不会自动移到新段落");
  await host.getByRole("button", { name: "确认发布" }).click();
  await expect(host).toHaveCount(0);
  await expect(reader.locator(`[data-unit-id="${ids.unitB}"]`)).toHaveCount(0);
  await expect(reader.locator(`[data-unit-id="${ids.unitA}"]`)).toContainText("Energy equals");
  const current = await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root });
  const context = await query<{ tombstones: Array<{ nodeId: string }> }>({
    type: "coreReadRevisionContext",
    root: created.root,
    revisionId: current.currentRevision!.revisionId,
  });
  expect(context.tombstones.some((entry) => entry.nodeId === ids.unitB)).toBe(true);
});

test("reader 先改字再拆分/删除可预览发布：结构命令以中间文本为预期", async () => {
  const { created, ids } = await correctionProject("改字再拆分");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  await openCorrection(page, ids.unitB);
  const host = reader.locator(".correction-host");
  // 先编辑文字，再用空行拆成两段。
  await host.locator(".correction-text").fill("First edited part.\n\nSecond edited part.");
  await host.getByRole("button", { name: "按空行拆分" }).click();
  await expect(host.locator(".correction-pending")).toContainText("将拆分本段（2 段）");
  await host.getByRole("button", { name: "预览修正" }).click();
  await expect(host.locator(".correction-preview")).toBeVisible();
  await expect(host.locator(".correction-error")).toHaveCount(0);
  await host.getByRole("button", { name: "确认发布" }).click();
  await expect(host).toHaveCount(0);
  await expect(reader).toContainText("First edited part.");
  await expect(reader).toContainText("Second edited part.");
});

test("reader 结构修正合并相邻段落，保留公式与修改后的文字，旧身份不再渲染", async () => {
  const { created, ids, tree, revision } = await correctionProject("合并相邻段落", {
    prepare({ tree, ids }) {
      const id = randomUUID();
      const ref = randomUUID();
      tree.atoms[ref] = {
        id: ref,
        unitId: ids.unitA,
        kind: "cross-reference",
        text: "See next",
        sourceTarget: "next",
        targetUnitId: ids.unitB,
      };
      tree.sentences[id] = {
        id,
        unitId: ids.unitA,
        content: [
          { kind: "atom", atomId: ref },
          { kind: "text", text: ". First sentence." },
        ],
      };
      tree.units[ids.unitA].sentenceIds.unshift(id);
    },
  });
  await openFolder(created.root);
  await openCorrection(page, ids.unitB);
  const host = page.locator(".correction-host");
  await host.getByLabel("段落文字").fill("Edited second paragraph.");
  await host.getByRole("button", { name: "与上段合并" }).click();
  await expect(host.getByRole("status")).toContainText("Energy equals");
  await host.getByRole("button", { name: "预览修正" }).click();
  const preview = host.locator(".correction-preview");
  await expect(preview).toContainText("Energy equals E=mc² in this study. Edited second paragraph.");
  await expect(preview).toContainText("First sentence. Energy equals");
  await expect(preview).toContainText("交叉引用「See next」将指向合并后的段落。");
  await expect(preview).toContainText("旧段落的身份将退役");
  await expect(preview.getByRole("list").first().getByRole("listitem")).toHaveCount(1);
  await host.getByRole("button", { name: "取消修正" }).click();
  await page.getByRole("button", { name: "继续编辑" }).click();
  await expect(preview).toBeVisible();
  expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root })).currentRevision?.revisionId).toBe(
    revision.revisionId,
  );
  await host.getByRole("button", { name: "确认发布" }).click();
  const reader = page.locator(".full-reader");
  await expect(reader.locator("[data-unit-id]")).toHaveCount(1);
  await expect(reader.locator("[data-unit-id]")).toContainText("in this study. Edited second paragraph.");
  await expect(reader.locator("[data-unit-id]")).toContainText("First sentence. Energy equals");
  await expect(reader.locator(".katex")).toBeVisible();
  await expect(
    reader.locator(`[data-unit-id="${ids.unitA}"], [data-unit-id="${ids.unitB}"], [data-atom-id="${ids.atom}"]`),
  ).toHaveCount(0);
  const revisionId = (await reader.getAttribute("data-revision-id"))!;
  expect(await query({ type: "coreReadDocument", root: created.root, revisionId, tree: "source-base" })).toEqual(tree);
  const merged = reader.locator("[data-unit-id]");
  const mergedId = (await merged.getAttribute("data-unit-id"))!;
  await merged.getByRole("button", { name: "See next" }).click();
  await expect(merged).toBeFocused();
  await openCorrection(page, mergedId);
  const input = host.getByLabel("段落文字");
  await input.fill((await input.inputValue()).replace("Edited second", "Revised second"));
  await host.getByRole("button", { name: "预览修正" }).click();
  await expect(preview).toContainText("First sentence. Energy equals E=mc² in this study. Revised second paragraph.");
  await host.getByRole("button", { name: "确认发布" }).click();
  await expect(merged).toContainText("in this study. Revised second paragraph.");
  await expect(merged).toContainText("First sentence. Energy equals");
  await expect(merged).toHaveAttribute("data-unit-id", mergedId);
  await expect(merged.locator(".katex")).toBeVisible();
});

test("reader 结构修正移走末段前显示将移除的章节标题译文", async () => {
  const child = randomUUID();
  const {
    created: { root },
    revision,
    tree,
    ids,
  } = await correctionProject("移动末段", {
    prepare({ tree, ids }) {
      tree.sections[ids.section].unitIds = [ids.unitA];
      tree.sections[ids.section].childSectionIds = [child];
      tree.sections[child] = {
        id: child,
        title: "Results",
        parentSectionId: ids.section,
        childSectionIds: [],
        unitIds: [ids.unitB],
      };
      tree.units[ids.unitB].sectionId = child;
      tree.blocks[1].sectionId = child;
    },
  });
  await invoke({ type: "closeProject", root });
  await commitTranslationMeta({
    root,
    baseRevision: revision.revisionId,
    language: "zh",
    generator: { provider: "controlled", model: "controlled-translate", promptVersion: 1, schemaVersion: 1 },
    sources: translationMetaSources(tree, null),
    translated: { paperTitle: null, sections: [{ sectionId: child, title: "研究结果" }], rawBlocks: [] },
  });
  await releaseProjectWriter(root);
  await openFolder(root);
  await openCorrection(page, ids.unitB);
  const host = page.locator(".correction-host");
  await host.getByRole("button", { name: "选择移动目标" }).click();
  await page
    .getByRole("dialog", { name: "选择移动目标" })
    .getByRole("button", { name: /Energy equals/ })
    .click();
  await host.getByRole("button", { name: "移到目标之前" }).click();
  await host.getByRole("button", { name: "预览修正" }).click();
  await expect(host.locator(".correction-preview")).toContainText(
    "空章节「Results」及其中文标题译文「研究结果」将被移除。",
  );
  await host.getByRole("button", { name: "确认发布" }).click();
  await expect(page.locator(".full-reader [data-unit-id]").first()).toHaveAttribute("data-unit-id", ids.unitB);
});

test("reader 结构修正移动目标消失后保留原选择和输入，不能沿用预览发布", async () => {
  const {
    created: { root },
    ids,
    tree,
    revision,
  } = await correctionProject("移动目标消失");
  await openFolder(root);
  await openCorrection(page, ids.unitA);
  const host = page.locator(".correction-host");
  const draft = unitEditText(tree, ids.unitA) + " Keep this change.";
  await host.locator(".correction-text").fill(draft);
  await host.getByRole("button", { name: "选择移动目标" }).click();
  await page
    .getByRole("dialog", { name: "选择移动目标" })
    .getByRole("button", { name: /Second paragraph stays plain/ })
    .click();
  await expect(host.getByRole("button", { name: "移到目标之前" })).toBeDisabled();
  await host.getByRole("button", { name: "移到目标之后" }).click();
  await host.getByRole("button", { name: "预览修正" }).click();
  await expect(host.getByRole("button", { name: "确认发布" })).toBeEnabled();
  const command = {
    root,
    baseRevision: revision.revisionId,
    corrections: [{ type: "unit-delete", unitId: ids.unitB, expected: unitEditText(tree, ids.unitB) }],
  };
  const { revisionId, impact } = await query<CorrectionPreview>({ type: "coreCorrectionPreview", ...command });
  await invoke({ type: "coreCorrectionPublish", ...command, revisionId, expectedImpact: impact });
  await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", revisionId);
  await expect(host).toContainText("基线已变化");
  await expect(host).toContainText("目标段落已删除");
  await expect(host).toContainText("Second paragraph stays plain.");
  await expect(host.locator(".correction-text")).toHaveValue(draft);
  await expect(host.getByRole("button", { name: "确认发布" })).toBeDisabled();
  await expect(host.getByRole("button", { name: "预览修正" })).toBeDisabled();
  await page.getByRole("button", { name: "返回阅读" }).click();
  await openCorrection(page, ids.unitA);
  await expect(host.locator(".correction-text")).toHaveValue(draft);
  await expect(host).toContainText("Second paragraph stays plain.");
  expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).currentRevision?.revisionId).toBe(revisionId);
});

test("reader 结构修正拒绝伪造和超限图片，预览新旧图，确认后重开仍能对照来源", async () => {
  const image = (width: number) => {
    const png = new PNG({ width, height: 16 });
    png.data.fill(width === 32 ? 120 : 242);
    return PNG.sync.write(png);
  };
  const original = image(32);
  const replacement = image(64);
  const {
    created: { root },
    revision,
    tree,
    ids,
  } = await correctionProject("替换图片", { image: original });
  const width = (image: Locator) => image.evaluate((node: HTMLImageElement) => node.naturalWidth);
  await openFolder(root);
  const reader = page.locator(".full-reader");
  const published = reader.getByRole("img", { name: "图片", exact: true });
  await expect.poll(() => width(published)).toBe(32);
  await readerAction(page, "修正原文");
  const imageTarget = page.getByRole("button", { name: /图片 1.*无图注/ });
  await imageTarget.click();
  const host = page.locator(".correction-host");
  const input = host.getByLabel("选择替换图片");
  const preview = host.getByRole("button", { name: "预览修正" });
  const confirm = host.getByRole("button", { name: "确认发布" });
  await input.setInputFiles({
    name: "伪装.png",
    mimeType: "image/png",
    buffer: Buffer.from("<svg><script>alert(1)</script></svg>"),
  });
  await preview.click();
  await expect(host.locator(".correction-error")).toContainText("格式不符");
  await expect(confirm).toBeDisabled();
  const oversized = path.join(sandbox, "超限.png");
  await fs.writeFile(oversized, original);
  await fs.truncate(oversized, 32 * 1024 * 1024 + 1);
  await input.setInputFiles(oversized);
  await preview.click();
  await expect(host.locator(".correction-error")).toContainText("32 MiB");
  await expect(confirm).toBeDisabled();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    host.getByRole("button", { name: "选择替换图片" }).click(),
  ]);
  await chooser.setFiles({ name: "替换.png", mimeType: "image/png", buffer: replacement });
  await preview.click();
  const before = host.getByRole("img", { name: "原图" });
  const after = host.getByRole("img", { name: "替换后的图片" });
  await expect.poll(() => width(before)).toBe(32);
  await expect.poll(() => width(after)).toBe(64);
  await expect(host.locator(".correction-preview")).toContainText("锚点 1 处");
  await expect(host.locator(".correction-preview")).toContainText("译文 0 句");
  await selectCorrectionUnit(page, ids.unitB);
  await imageTarget.click();
  await expect.poll(() => width(after)).toBe(64);
  await page.getByRole("button", { name: "返回阅读" }).click();
  await expect.poll(() => width(published)).toBe(32);
  await expect(reader).toHaveAttribute("data-revision-id", revision.revisionId);
  await readerAction(page, "修正原文");
  await imageTarget.click();
  await expect(host.getByRole("status")).toContainText("已选择 替换.png");
  await confirm.click();
  await expect.poll(() => width(published)).toBe(64);
  await page.getByRole("button", { name: "所有工程" }).click();
  await openFolder(root);
  await expect.poll(() => width(published)).toBe(64);
  const current = (await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).currentRevision!;
  expect(current.sourceSnapshotId).toBe(revision.sourceSnapshotId);
  expect(await query({ type: "coreReadDocument", root, revisionId: current.revisionId, tree: "source-base" })).toEqual(
    tree,
  );
  expect(await query({ type: "coreReadDocument", root, revisionId: revision.revisionId, tree: "document" })).toEqual(
    tree,
  );
  for (const bytes of [original, replacement]) {
    const name = createHash("sha256").update(bytes).digest("hex") + ".png";
    expect(await fs.readFile(path.join(root, current.path, "assets", name))).toEqual(bytes);
  }
});

test("reader 外部推进发生在预览之前：草稿仍保留，基线变化禁止发布", async () => {
  const { created, ids, revision, source, tree } = await correctionProject("预览前推进");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  await openCorrection(page, ids.unitB);
  const host = reader.locator(".correction-host");
  // 只编辑、不预览。
  await host.locator(".correction-text").fill("Edited before any preview.");
  const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  const advanced = await page.evaluate<
    ProjectRevisionRecord,
    { root: string; baseRevision: string; sourceSnapshotId: string; files: Record<string, Uint8Array> }
  >(
    ({ root, baseRevision, sourceSnapshotId, files }) =>
      window.desktop.invoke({ type: "coreCommit", root, baseRevision, sourceSnapshotId, files }),
    {
      root: created.root,
      baseRevision: revision.revisionId,
      sourceSnapshotId: source.sourceSnapshotId,
      files: {
        "document.json": json(tree),
        "source-base.json": json(tree),
        "tombstones.json": json([]),
        "changeset.json": json({ baseRevision: revision.revisionId }),
      },
    },
  );
  await expect(reader).toHaveAttribute("data-revision-id", advanced.revisionId, { timeout: 15000 });
  // 草稿文本保留，发布被禁止。
  await expect(host.locator(".correction-text")).toHaveValue("Edited before any preview.");
  await expect(host.getByRole("button", { name: "确认发布" })).toBeDisabled();
  await expect(host.locator(".correction-error").filter({ hasText: "基线已变化" })).toBeVisible();
  await desktop.close();
  await launch();
  await openFolder(created.root);
  await expect(page.locator(".correction-text")).toHaveValue("Edited before any preview.");
  await expect(page.getByLabel("当前正文")).toHaveValue(unitEditText(tree, ids.unitB));
  await expect(page.getByRole("button", { name: "预览修正" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "确认发布" })).toBeDisabled();
});

async function returnToDraft(action: "仅切换" | "编辑" | "取消") {
  const { created, ids, tree, revision } = await correctionProject("跨单元草稿");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  const input = reader.locator(".correction-text");
  const draft = unitEditText(tree, ids.unitA) + " Draft A.";
  await openCorrection(page, ids.unitA);
  await measureWorkspace(page, "correction", async () => {
    await input.fill(draft);
    await expect(input).toHaveValue(draft);
  });
  await measureWorkspace(page, "target", async () => {
    await selectCorrectionUnit(page, ids.unitB);
    await expect(input).toHaveValue(unitEditText(tree, ids.unitB));
  });
  if (action === "编辑") {
    await input.fill("Draft B.");
    await expect(input).toHaveValue("Draft B.");
  } else if (action === "取消") {
    await reader.getByRole("button", { name: "取消修正" }).click();
    await expect(input).toHaveCount(0);
  }
  if (action === "取消") await openCorrection(page, ids.unitA);
  else await selectCorrectionUnit(page, ids.unitA);
  await expect(input).toBeVisible();
  const current = await query<ProjectCoreSnapshot>({
    type: "coreOpen",
    root: created.root,
  });
  expect(current.currentRevision?.revisionId).toBe(revision.revisionId);
  expect(await input.inputValue()).toBe(draft);
}

test("R0 control 仅切换单元后回到 A 保留未发布草稿", () => returnToDraft("仅切换"));

for (const action of ["编辑", "取消"] as const) {
  test(`R0 audit ${action} B 后回到 A 保留未发布草稿`, { tag: "@good" }, () => returnToDraft(action));
}

test("发布 B 后保留 A 的文字和原子输入，使旧预览失效", async () => {
  const { created, ids, tree } = await correctionProject("独立发布");
  await openFolder(created.root);
  const input = page.locator(".correction-text");
  const preview = page.getByRole("button", { name: "预览修正" });
  const publish = page.getByRole("button", { name: "确认发布" });
  await openCorrection(page, ids.unitA);
  const text = unitEditText(tree, ids.unitA) + " Keep A.";
  await input.fill(text);
  await preview.click();
  await expect(publish).toBeEnabled();
  await page.getByRole("button", { name: "修正行内元素" }).click();
  const atom = page.locator(".correction-atom-editor textarea");
  await atom.fill("E=mc^7");
  await selectCorrectionUnit(page, ids.unitB);
  await input.fill("Published B.");
  await preview.click();
  await publish.click();
  await expect(page.locator(`[data-unit-id="${ids.unitB}"]`)).toContainText("Published B.");
  await openCorrection(page, ids.unitA);
  await expect(input).toHaveValue(text);
  await expect(atom).toHaveValue("E=mc^7");
  await expect(page.locator(".correction-preview")).toHaveCount(0);
  await expect(preview).toBeDisabled();
  await expect(publish).toBeDisabled();
  await page.getByRole("button", { name: "取消修正" }).click();
  await page.getByRole("button", { name: "丢弃草稿", exact: true }).click();
  await openCorrection(page, ids.unitB);
  await expect(input).toHaveValue("Published B.");
  await expect(preview).toBeEnabled();
});

test("目标消失后可找回修正草稿，明确放弃后关闭页签回收两份输入", async () => {
  const { created, ids, tree, revision } = await correctionProject("找回修正");
  await openFolder(created.root);
  const input = page.locator(".correction-text");
  await openCorrection(page, ids.unitB);
  await input.fill("Missing B.");
  await selectCorrectionUnit(page, ids.unitA);
  const text = unitEditText(tree, ids.unitA) + " Draft A.";
  await input.fill(text);
  const command = {
    root: created.root,
    baseRevision: revision.revisionId,
    corrections: [{ type: "unit-delete", unitId: ids.unitB, expected: unitEditText(tree, ids.unitB) }],
  };
  const { revisionId, impact } = await query<CorrectionPreview>({ type: "coreCorrectionPreview", ...command });
  await invoke({ type: "coreCorrectionPublish", ...command, revisionId, expectedImpact: impact });
  await page.getByRole("button", { name: /找回已删除段落的草稿/ }).click();
  await expect(input).toHaveValue("Missing B.");
  await expect(input).not.toBeEditable();
  await selectCorrectionUnit(page, ids.unitA);
  await expect(input).toHaveValue(text);
  const close = page.getByRole("button", { name: "关闭 原始论文" });
  await close.click();
  await expect(page.getByText(/丢弃 2 份修正草稿/)).toBeVisible();
  await page.getByRole("button", { name: "继续编辑" }).click();
  await expect(input).toHaveValue(text);
  await close.click();
  await page.getByRole("button", { name: "放弃并关闭" }).click();
  await expect(input).toHaveCount(0);
  await page.getByRole("button", { name: "原始论文", exact: true }).click();
  await openCorrection(page, ids.unitA);
  await expect(input).toHaveValue(unitEditText(tree, ids.unitA));
  await expect(page.getByRole("button", { name: /找回已删除段落的草稿/ })).toHaveCount(0);
});

test("B7 关闭修正默认保留，重开工程和原生窗口退出保留最后输入与换图，预览须重做", async () => {
  const image = new PNG({ width: 8, height: 8 });
  image.data.fill(188);
  const {
    created: { root },
    ids,
    revision,
  } = await correctionProject("恢复修正", { image: PNG.sync.write(image) });
  await openFolder(root);
  await openCorrection(page, ids.unitB);
  const input = () => page.getByRole("textbox", { name: /段落文字/ });
  await input().fill("draft for recovery");
  await page.getByRole("button", { name: "关闭 原始论文" }).click();
  await expect(page.getByRole("button", { name: "保留并关闭" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(input()).toHaveCount(0);
  await page.getByRole("button", { name: "所有工程" }).click();
  await openFolder(root);
  await page.getByRole("button", { name: /找回原文草稿/ }).click();
  await expect(input()).toHaveValue("draft for recovery");
  await page.getByRole("button", { name: /图片 1.*无图注/ }).click();
  image.data.fill(127);
  await page
    .getByLabel("选择替换图片")
    .setInputFiles({ name: "恢复.png", mimeType: "image/png", buffer: PNG.sync.write(image) });
  await page.getByRole("button", { name: "预览修正" }).click();
  await expect(page.getByRole("button", { name: "确认发布" })).toBeEnabled();
  await desktop.close();
  await launch();
  await openFolder(root);
  await expect(page.locator(".correction-host")).toContainText("恢复.png");
  await expect(page.getByRole("button", { name: "确认发布" })).toBeDisabled();
  await page.getByRole("button", { name: "预览修正" }).click();
  await expect(page.getByRole("button", { name: "确认发布" })).toBeEnabled();
  await selectCorrectionUnit(page, ids.unitB);
  await input().fill("last input before close");
  await desktop.close();
  await launch();
  await openFolder(root);
  await expect(input()).toHaveValue("last input before close");
  expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).currentRevision?.revisionId).toBe(
    revision.revisionId,
  );
});

for (const change of ["删除", "改图", "伪装", "JPEG"] as const) {
  test(`B7 ${change === "伪装" ? "伪装图片草稿" : change === "JPEG" ? "JPEG 换图后删除原图" : change + "原图"}后重开可取回换图草稿，保持新版正文`, async () => {
    function image(width: number, value: number) {
      const png = new PNG({ width, height: 8 });
      png.data.fill(value);
      return PNG.sync.write(png);
    }
    const original = image(16, 188);
    const replacement =
      change === "JPEG"
        ? Buffer.from(
            await page.evaluate(() => {
              const canvas = document.createElement("canvas");
              canvas.width = 32;
              canvas.height = 8;
              return canvas.toDataURL("image/jpeg").split(",")[1];
            }),
            "base64",
          )
        : change === "伪装"
          ? Buffer.from("<svg><script>alert(1)</script></svg>")
          : image(32, 127);
    const updated = image(64, 255);
    const {
      created: { root },
      revision,
      tree,
    } = await correctionProject("取回换图草稿", { image: original });
    const figure = tree.blocks.find((block) => block.kind === "figure")!;
    await openFolder(root);
    await readerAction(page, "修正原文");
    await page.getByRole("button", { name: /图片 1.*无图注/ }).click();
    await page.getByLabel("选择替换图片").setInputFiles({
      name: "原选择.cmd",
      mimeType: change === "JPEG" ? "image/jpeg" : "image/png",
      buffer: replacement,
    });
    await page.getByRole("button", { name: "预览修正" }).click();
    if (change === "伪装") {
      await expect(page.locator(".correction-error")).toContainText("格式不符");
    } else {
      await expect(page.getByRole("button", { name: "确认发布" })).toBeEnabled();
    }
    let advanced: ProjectRevisionRecord;
    if (change !== "改图") {
      const next = { ...tree, blocks: tree.blocks.filter((block) => block.id !== figure.id) };
      const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
      advanced = await invoke<ProjectRevisionRecord>({
        type: "coreCommit",
        root,
        baseRevision: revision.revisionId,
        sourceSnapshotId: revision.sourceSnapshotId,
        files: {
          "document.json": json(next),
          "source-base.json": json(next),
          "tombstones.json": json([]),
          "changeset.json": json({ baseRevision: revision.revisionId }),
        },
      });
    } else {
      const command = {
        root,
        baseRevision: revision.revisionId,
        corrections: [
          {
            type: "figure-asset" as const,
            blockId: figure.id,
            bytes: new Uint8Array(updated),
            mime: "image/png" as const,
          },
        ],
      };
      const { revisionId, impact } = await query<CorrectionPreview>({ type: "coreCorrectionPreview", ...command });
      advanced = await invoke<ProjectRevisionRecord>({
        type: "coreCorrectionPublish",
        ...command,
        revisionId,
        expectedImpact: impact,
      });
    }
    await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", advanced.revisionId, {
      timeout: 15000,
    });
    const published = await query<DocumentTree>({
      type: "coreReadDocument",
      root,
      revisionId: advanced.revisionId,
      tree: "document",
    });
    await desktop.close();
    await launch();
    await openFolder(root);
    const host = page.locator(".correction-host");
    if (change !== "改图") {
      await page.getByRole("button", { name: /找回已删除图片的草稿/ }).click();
      await expect(host).toContainText("原图片已删除");
    } else {
      await expect(host).toContainText("基线已变化");
      await expect(host.getByRole("button", { name: "确认发布" })).toBeDisabled();
      await expect(host.getByRole("button", { name: "预览修正" })).toBeDisabled();
      await expect
        .poll(() => host.getByRole("img", { name: "原图" }).evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBe(64);
    }
    await expect(host).toContainText("原选择.cmd");
    if (change === "伪装") {
      await expect(host.getByRole("img", { name: "替换后的图片" })).toHaveCount(0);
      await expect(host).toContainText("无法预览该图片");
    } else {
      await expect
        .poll(() =>
          host.getByRole("img", { name: "替换后的图片" }).evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBe(32);
    }
    const filename = change === "伪装" ? "换图草稿.bin" : change === "JPEG" ? "换图草稿.jpg" : "换图草稿.png";
    const exported = path.join(sandbox, filename);
    await desktop.evaluate(
      ({ BrowserWindow }, { exported, filename }) => {
        BrowserWindow.getAllWindows()[0].webContents.session.once("will-download", (_event, item) => {
          if (item.getFilename() === filename) item.setSavePath(exported);
          else item.cancel();
        });
      },
      { exported, filename },
    );
    await host.getByRole("button", { name: "导出换图草稿" }).click();
    await expect.poll(() => fs.readFile(exported).catch(() => null)).toEqual(replacement);
    if (change !== "改图") await expect(host.getByRole("button", { name: "确认发布" })).toHaveCount(0);
    await expect(host.getByRole("button", { name: "导出换图草稿" })).toBeEnabled();
    expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).currentRevision?.revisionId).toBe(
      advanced.revisionId,
    );
    expect(await query({ type: "coreReadDocument", root, revisionId: advanced.revisionId, tree: "document" })).toEqual(
      published,
    );
  });
}
