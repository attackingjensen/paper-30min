// Full 阅读位置捕获与恢复（SPEC-reader §5，paper-30min-qa3.3）：
// 真实 Electron：滚动捕获→重开按锚点恢复（不用旧 scrollTop）；
// resize 以锚点重定位；revision removed 显式失效提示＋父 section 回退；
// moved 恢复原锚点；用户滚动后迟到恢复不得覆盖新位置。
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
import { randomUUID } from "node:crypto";
import type {
  ReadingState,
  ProjectCommand,
  ProjectCoreSnapshot,
  ProjectRevisionRecord,
  SourceSnapshotRecord,
} from "../src/shared/contracts";
import type { DocumentTree } from "../src/shared/document/tree";
import { complexReaderTree } from "./fixtures/reader/complex-document";
import { readerAction } from "./reader-actions";

let sandbox: string;
let desktop: ElectronApplication;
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
  page = await desktop.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (request) => {
    const url = request.url();
    if (!url.startsWith("paper30min://") && !url.startsWith("data:") && !url.startsWith("blob:"))
      remoteRequests.push(url);
  });
  await expect(page.getByRole("heading", { name: "Paper30Min" })).toBeVisible({ timeout: 30000 });
}

test.beforeEach(async () => {
  errors = [];
  remoteRequests = [];
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-reader-position-"));
  await launch();
});

test.afterEach(async () => {
  try {
    expect(errors).toEqual([]);
    expect(remoteRequests).toEqual([]);
  } finally {
    await desktop.close();
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

function invoke<T>(command: ProjectCommand): Promise<T> {
  return page.evaluate((c) => window.desktop.invoke(c), command) as Promise<T>;
}

const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

/** 长文档 fixture：复杂树正文后追加足量段落，保证可滚动。 */
function longTree(paperId: string) {
  const { tree, ids } = complexReaderTree(paperId);
  for (const block of tree.blocks)
    if (block.kind === "figure") {
      block.asset = null;
      block.warning = "位置用例不登记图片资产。";
    }
  const filler: string[] = [];
  for (let index = 0; index < 40; index += 1) {
    const unitId = randomUUID();
    const sentenceId = randomUUID();
    tree.sentences[sentenceId] = {
      id: sentenceId,
      unitId,
      content: [{ kind: "text", text: `Filler paragraph ${index}. `.repeat(6) }],
    };
    tree.units[unitId] = { id: unitId, sectionId: ids.body, kind: "paragraph", sentenceIds: [sentenceId] };
    tree.sections[ids.body].unitIds.push(unitId);
    tree.blocks.push({ id: randomUUID(), sectionId: ids.body, kind: "unit", unitId });
    filler.push(unitId);
  }
  return { tree, ids, filler };
}

async function publish(name: string) {
  const created = await invoke<ProjectCoreSnapshot>({ type: "coreCreate", parent: sandbox, name });
  const { tree, ids, filler } = longTree(created.manifest.paper.id);
  const source = (await page.evaluate(
    ({ root, files }) => window.desktop.invoke({ type: "corePublishSource", root, files }),
    { root: created.root, files: { "document.html": json("<html>paper</html>") } },
  )) as SourceSnapshotRecord;
  const revision = (await page.evaluate(
    ({ root, sourceSnapshotId, files }) =>
      window.desktop.invoke({ type: "coreCommit", root, baseRevision: null, sourceSnapshotId, files }),
    {
      root: created.root,
      sourceSnapshotId: source.sourceSnapshotId,
      files: {
        "document.json": json(tree),
        "source-base.json": json(tree),
        "tombstones.json": json([]),
        "changeset.json": json({ baseRevision: null }),
      },
    },
  )) as ProjectRevisionRecord;
  await openFolder(created.root);
  return { created, revision, tree, ids, filler };
}

async function openFolder(root: string) {
  await desktop.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, root);
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
  await expect(page.locator(".full-reader [data-sentence-id]").first()).toBeVisible();
}

/** 提交新 revision（changeset 占位由工程进程按树差异生成）。 */
async function commitNext(root: string, base: ProjectRevisionRecord, tree: DocumentTree, tombstones: unknown[] = []) {
  return page.evaluate(
    ({ root, baseRevision, sourceSnapshotId, files }) =>
      window.desktop.invoke({ type: "coreCommit", root, baseRevision, sourceSnapshotId, files }),
    {
      root,
      baseRevision: base.revisionId,
      sourceSnapshotId: base.sourceSnapshotId,
      files: {
        "document.json": json(tree),
        "source-base.json": json(tree),
        "tombstones.json": json(tombstones),
        "changeset.json": json({ baseRevision: base.revisionId }),
      },
    },
  ) as Promise<ProjectRevisionRecord>;
}

const scrollTop = () => page.locator(".main").evaluate((element) => element.scrollTop);

async function scrollToUnit(root: string, unitId: string) {
  // 布局未稳定（字体/公式度量）时一次 scrollTo 可能被钳制或随后漂移：
  // 重复对齐直到目标真的落在容器顶部附近，再等捕获防抖落盘。
  const target = page.locator(`.full-reader [data-unit-id="${unitId}"]`);
  await expect(target).toBeAttached();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const settled = await target.evaluate((element) => {
      const container = document.querySelector(".main")!;
      const rect =
        element.getBoundingClientRect().top - container.querySelector(".toolbar")!.getBoundingClientRect().bottom;
      if (Math.abs(rect) > 2) {
        container.scrollTo({ top: container.scrollTop + rect, behavior: "instant" });
        return false;
      }
      return container.scrollTop > 0;
    });
    if (settled) break;
    await page.waitForTimeout(100);
  }
  // 前置条件必须成立：目标落顶（或尾部钳制）且已离开文首，否则显式失败。
  const geometry = await target.evaluate((element) => {
    const container = document.querySelector(".main")!;
    return {
      rect: element.getBoundingClientRect().top - container.querySelector(".toolbar")!.getBoundingClientRect().bottom,
      top: container.scrollTop,
      max: container.scrollHeight - container.clientHeight,
    };
  });
  expect(Math.abs(geometry.rect) <= 2 || (geometry.top >= geometry.max - 2 && geometry.rect > 0)).toBe(true);
  expect(geometry.top).toBeGreaterThan(0);
  // 刷新或修改 revision 前，确认真实的滚动已保存成预期的逻辑锚点。
  const readingFile = path.join(root, ".paper30min-reading.json");
  await expect
    .poll(
      async () => {
        try {
          const reading: ReadingState = JSON.parse(await fs.readFile(readingFile, "utf8"));
          return reading.reader?.paper?.anchor;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
          throw error;
        }
      },
      { message: "滚动后应保存目标单元锚点", timeout: 10000 },
    )
    .toEqual({ kind: "unit", unitId });
}

async function refreshReader(target: Locator) {
  const stamp = randomUUID();
  await page
    .locator(".full-reader")
    .evaluate((element, value) => element.setAttribute("data-test-cycle", value), stamp);
  const refresh = page.getByRole("button", { name: "刷新工程", exact: true });
  await refresh.click();
  await expect(refresh).toBeEnabled();
  await expect(page.locator(`.full-reader[data-test-cycle="${stamp}"]`)).toBeVisible();
  await expect(target).toBeInViewport();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await expect(page.locator(`.full-reader[data-test-cycle="${stamp}"]`)).toHaveCount(0, { timeout: 15000 });
  await page.getByRole("button", { name: "返回工作台", exact: true }).click();
  await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", /.+/);
  await expect(target).toBeInViewport({ timeout: 15000 });
}

test("reader 目录跳转聚焦实际章节，滚动时显示当前章节和进度", async () => {
  await publish("阅读目录");
  const menu = page.getByRole("button", { name: "目录", exact: true });
  const popup = page.getByRole("menu", { name: "目录", exact: true });
  const progress = page.getByRole("progressbar", { name: "阅读进度" });
  await expect(progress).toHaveAttribute("aria-valuenow", "0");
  await menu.click();
  await expect(popup).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole("menuitem", { name: "2 方法" }).click();
  const heading = page.getByRole("heading", { name: "2 方法" });
  await expect(heading).toBeFocused();
  await expect(menu).toContainText("2 方法");
  await expect.poll(async () => Number(await progress.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
  const bar = await page.getByRole("toolbar", { name: "内容操作" }).boundingBox();
  expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height);
  await page.locator(".main").evaluate((container) => (container.scrollTop = container.scrollHeight));
  await expect(progress).toHaveAttribute("aria-valuenow", "100");
  await expect(menu).toContainText("附录 A 证明");
  await menu.click();
  await page.getByRole("menuitem", { name: "文首" }).click();
  await expect.poll(scrollTop).toBe(0);
  await expect(menu).toContainText("文首");
});

test("reader 段中切语言、调整栏宽、立即切页和重开均保留锚内偏移", { tag: "@good" }, async () => {
  const { created, filler } = await publish("段中偏移");
  const target = page.locator(`[data-unit-id="${filler[20]}"]`);
  await scrollToUnit(created.root, filler[20]);
  const offset = () =>
    target.evaluate((element) =>
      Math.round(
        document.querySelector(".main > .toolbar")!.getBoundingClientRect().bottom -
          element.getBoundingClientRect().top,
      ),
    );
  await page.locator(".main").evaluate((container) => (container.scrollTop += 16));
  await expect.poll(offset).toBeCloseTo(16, -1);
  const original = await offset();
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(page.locator(".full-reader")).toHaveAttribute("data-language-view", "zh");
  await expect(target.locator("[data-translation-status]").first()).toHaveAttribute("data-translation-status", "gap");
  await expect.poll(async () => Math.abs((await offset()) - original)).toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 760, height: 650 });
  await expect.poll(async () => Math.abs((await offset()) - original)).toBeLessThanOrEqual(2);
  await page.locator(".main").evaluate((container) => (container.scrollTop += 12));
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "返回工作台", exact: true }).click();
  await expect(page.locator(".full-reader")).toHaveAttribute("data-language-view", "zh");
  await expect.poll(async () => Math.abs((await offset()) - original - 12)).toBeLessThanOrEqual(2);
  await page.getByRole("button", { name: "所有工程" }).click();
  await openFolder(created.root);
  await expect(page.locator(".full-reader")).toHaveAttribute("data-language-view", "zh");
  await expect.poll(async () => Math.abs((await offset()) - original - 12)).toBeLessThanOrEqual(2);
});

test("reader 滚动位置按锚点捕获，重开后恢复到同一单元而非旧 scrollTop", async () => {
  const { created, filler } = await publish("位置重开工程");
  const target = filler[20];
  await scrollToUnit(created.root, target);
  // 回到所有工程再重开：FullReader 卸载（卸载捕获落盘）后重新挂载恢复。
  await page.getByRole("button", { name: "所有工程" }).click();
  await desktop.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, created.root);
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
  await expect(page.locator(".full-reader [data-sentence-id]").first()).toBeVisible();
  const unitRect = () =>
    page.locator(`.full-reader [data-unit-id="${target}"]`).evaluate((element) => {
      const container = document.querySelector(".main")!;
      return element.getBoundingClientRect().top - container.querySelector(".toolbar")!.getBoundingClientRect().bottom;
    });
  // 目标单元回到视口顶部附近（±40px 容差），不是文首；恢复窗口含布局兜底。
  await expect.poll(async () => Math.abs(await unitRect()), { timeout: 10000 }).toBeLessThan(40);
  expect(await scrollTop()).toBeGreaterThan(0);
});

test("reader resize 后以当前锚点重定位，不追求旧绝对像素", async () => {
  const { created, filler } = await publish("位置缩放工程");
  const target = filler[25];
  await scrollToUnit(created.root, target);
  const size = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  await page.setViewportSize({ width: size.width, height: Math.max(300, size.height - 220) });
  const unitRect = () =>
    page.locator(`.full-reader [data-unit-id="${target}"]`).evaluate((element) => {
      const container = document.querySelector(".main")!;
      return element.getBoundingClientRect().top - container.querySelector(".toolbar")!.getBoundingClientRect().bottom;
    });
  await expect.poll(async () => Math.abs(await unitRect()), { timeout: 10000 }).toBeLessThan(60);
});

test("reader revision 删除目标单元：显式失效提示＋摘录＋回到父 section，不静默重挂", async () => {
  const { created, revision, tree, ids, filler } = await publish("位置删除工程");
  const target = filler[20];
  await scrollToUnit(created.root, target);
  // 删除目标单元（含句子/块）；相似文本的相邻 filler 仍在。
  const next = structuredClone(tree);
  const unit = next.units[target];
  for (const sentenceId of unit.sentenceIds) delete next.sentences[sentenceId];
  delete next.units[target];
  next.sections[ids.body].unitIds = next.sections[ids.body].unitIds.filter((id) => id !== target);
  next.blocks = next.blocks.filter((b) => !(b.kind === "unit" && b.unitId === target));
  const tombstones = [
    {
      nodeType: "unit",
      nodeId: target,
      lastRevision: revision.revisionId,
      excerpt: "Filler paragraph 20.",
      reason: "removed",
    },
  ];
  const nextRevision = await commitNext(created.root, revision, next, tombstones);
  await page.getByRole("button", { name: "刷新工程", exact: true }).click();
  await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", nextRevision.revisionId);
  const notice = page.locator(".reader-position-notice");
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("原阅读位置已失效");
  await expect(notice.locator(".reader-position-excerpt")).toContainText("Filler paragraph 20");
  // 回退到父 section（body 无标题，回退表现为文首区域），不挂到相似 filler。
  await expect.poll(scrollTop, { timeout: 8000 }).toBeLessThan(200);
  expect(await page.locator(`.full-reader [data-unit-id="${target}"]`).count()).toBe(0);
});

test("reader 结构修正移到目标前后，恢复语言和锚点，合并后说明失效并回到文首", async () => {
  const {
    created: { root },
    filler,
    revision,
  } = await publish("修正往返位置");
  const id = filler[20];
  const target = page.locator(`[data-unit-id="${id}"]`);
  const reader = page.locator(".full-reader");
  const offset = () =>
    target.evaluate((element) =>
      Math.abs(
        element.getBoundingClientRect().top -
          document.querySelector(".main > .toolbar")!.getBoundingClientRect().bottom,
      ),
    );
  await scrollToUnit(root, id);
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(reader).toHaveAttribute("data-language-view", "zh");
  await expect.poll(offset).toBeLessThan(3);
  await readerAction(page, "修正原文");
  const current = page.locator(`button[data-correction-unit="${id}"]`);
  await expect(current).toHaveAttribute("aria-current", "true");
  const host = page.locator(".correction-host");
  await host.getByRole("button", { name: "选择移动目标" }).click();
  const choices = page.getByRole("dialog", { name: "选择移动目标" });
  await choices.getByRole("textbox").fill("Filler paragraph 12.");
  await choices.getByRole("button", { name: /Filler paragraph 12/ }).click();
  const preview = host.getByRole("button", { name: "预览修正" });
  const confirm = host.getByRole("button", { name: "确认发布" });
  const order = host.locator(".correction-preview").getByRole("list").first();
  await expect(preview).toBeDisabled();
  await host.getByRole("button", { name: "移到目标之前" }).click();
  await preview.click();
  await expect(order.getByRole("listitem")).toHaveText([
    /Filler paragraph 11/,
    /Filler paragraph 20/,
    /Filler paragraph 12/,
  ]);
  await host.getByRole("button", { name: "移到目标之后" }).click();
  await expect(confirm).toBeDisabled();
  await preview.click();
  await expect(order.getByRole("listitem")).toHaveText([
    /Filler paragraph 12/,
    /Filler paragraph 20/,
    /Filler paragraph 13/,
  ]);
  await expect(order.locator('[aria-current="true"]')).toContainText("Filler paragraph 20.");
  await page.getByRole("button", { name: "返回阅读" }).click();
  await expect(reader).toHaveAttribute("data-revision-id", revision.revisionId);
  await expect(reader).toHaveAttribute("data-language-view", "zh");
  await expect.poll(offset).toBeLessThan(3);
  await readerAction(page, "修正原文");
  await expect(current).toHaveAttribute("aria-current", "true");
  await confirm.click();
  await expect(reader).not.toHaveAttribute("data-revision-id", revision.revisionId);
  await expect(reader).toHaveAttribute("data-language-view", "zh");
  await expect.poll(offset).toBeLessThan(3);
  const following = () => target.evaluate((element) => element.previousElementSibling?.getAttribute("data-unit-id"));
  await expect.poll(following).toBe(filler[12]);
  await page.getByRole("button", { name: "所有工程" }).click();
  await openFolder(root);
  await expect(reader).toHaveAttribute("data-language-view", "zh");
  await expect.poll(offset).toBeLessThan(3);
  await expect.poll(following).toBe(filler[12]);
  await readerAction(page, "修正原文");
  await host.getByRole("button", { name: "与下段合并" }).click();
  await preview.click();
  await confirm.click();
  await expect(page.locator(".reader-position-notice")).toContainText("原段落已合并");
  await expect(page.locator(".reader-position-excerpt")).toContainText("Filler paragraph 20.");
  await expect.poll(scrollTop).toBeLessThan(200);
  await expect(reader).toHaveAttribute("data-language-view", "zh");
  await expect(target).toHaveCount(0);
});

test("reader revision 移动目标单元（moved）：仍恢复原锚点", async () => {
  const { created, revision, tree, filler } = await publish("位置移动工程");
  const target = filler[15];
  await scrollToUnit(created.root, target);
  // 在目标前插入新单元：目标 moved，身份不变。
  const next = structuredClone(tree);
  const unitId = randomUUID();
  const sentenceId = randomUUID();
  next.sentences[sentenceId] = {
    id: sentenceId,
    unitId,
    content: [{ kind: "text", text: "Inserted lead. ".repeat(10) }],
  };
  next.units[unitId] = {
    id: unitId,
    sectionId: tree.blocks[0].sectionId,
    kind: "paragraph",
    sentenceIds: [sentenceId],
  };
  next.sections[tree.blocks[0].sectionId].unitIds.unshift(unitId);
  next.blocks.unshift({ id: randomUUID(), sectionId: tree.blocks[0].sectionId, kind: "unit", unitId });
  const nextRevision = await commitNext(created.root, revision, next);
  await page.getByRole("button", { name: "刷新工程", exact: true }).click();
  await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", nextRevision.revisionId);
  await expect(page.locator(".reader-position-notice")).toHaveCount(0);
  await expect
    .poll(
      async () => {
        const geometry = await page.locator(`.full-reader [data-unit-id="${target}"]`).evaluate((element) => {
          const container = document.querySelector(".main") as HTMLElement;
          const rect =
            element.getBoundingClientRect().top - container.querySelector(".toolbar")!.getBoundingClientRect().bottom;
          return { rect, scrollTop: container.scrollTop, maxScroll: container.scrollHeight - container.clientHeight };
        });
        const atTop = Math.abs(geometry.rect) < 60;
        const clampedAtEnd = geometry.scrollTop >= geometry.maxScroll - 2 && geometry.rect > 0;
        return geometry.scrollTop > 0 && (atTop || clampedAtEnd);
      },
      { timeout: 20000 },
    )
    .toBe(true);
});

async function narrowReader() {
  const height = () => page.locator(".full-reader").evaluate((element) => element.getBoundingClientRect().height);
  const before = await height();
  await page.setViewportSize({ width: 760, height: 650 });
  await expect.poll(height).toBeGreaterThan(before);
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
}

test("reader 用户滚动后迟到的布局恢复不覆盖新位置", async () => {
  await page.setViewportSize({ width: 1280, height: 650 });
  const { created, filler } = await publish("位置抢占工程");
  const target = filler[20];
  await scrollToUnit(created.root, target);
  await refreshReader(page.locator(`.full-reader [data-unit-id="${target}"]`));
  const box = (await page.locator(".main").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -100000);
  await expect.poll(scrollTop).toBe(0);
  await narrowReader();
  expect(await scrollTop()).toBe(0);
});

test("reader 恢复后点击交叉引用：布局变化不拉回旧锚点", async () => {
  await page.setViewportSize({ width: 1280, height: 650 });
  const { created, ids, filler } = await publish("恢复期导航工程");
  const target = filler[20];
  await scrollToUnit(created.root, target);
  await refreshReader(page.locator(`.full-reader [data-unit-id="${target}"]`));
  await page.locator(`.full-reader [data-atom-id="${ids.resolvedRef}"]`).click();
  const jumpTarget = page.locator(`.full-reader [data-unit-id="${ids.target}"]`);
  await expect(jumpTarget).toBeInViewport();
  await narrowReader();
  await expect(jumpTarget).toBeInViewport();
  const rect = await jumpTarget.evaluate((element) => {
    const container = document.querySelector(".main")!;
    return element.getBoundingClientRect().top - container.getBoundingClientRect().top;
  });
  expect(Math.abs(rect)).toBeLessThan(120);
});
