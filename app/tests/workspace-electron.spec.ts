import { expect, test, type Locator } from "@playwright/test";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import type { AgentSettings, ProjectQuery } from "../src/shared/contracts";
import {
  choose,
  desktop,
  expectPdfRendered,
  fixture,
  page,
  pdfPage,
  registerDesktopFixture,
  sandbox,
} from "./desktop-fixture";
import { selectionIds, testSelectionTree } from "./fixtures/document-selection";
import { readerAction } from "./reader-actions";

registerDesktopFixture();

const button = (name: string) => page.getByRole("button", { name, exact: true });
const pane = (side: "左" | "右") => page.getByRole("region", { name: side + "侧窗格" });
const selected = (region: Locator) => region.getByRole("tab", { selected: true });
const main = (region: Locator) => region.getByRole("main");

async function selectSentence(region: Locator) {
  await region
    .locator(`[data-sentence-id="${selectionIds.secondSentence}"] [data-start]`)
    .first()
    .evaluate((element) => {
      const text = element.firstChild!;
      window.getSelection()!.setBaseAndExtent(text, 0, text, 6);
    });
}

async function openWorkspace() {
  const { root, manifest } = await createProject({ parent: sandbox, name: "并排阅读" });
  const source = await snapshotLocalPdf({ root, source: fixture });
  if (!source.ok) throw new Error("测试原页不可用");
  const { sourceSnapshotId } = await publishSourceSnapshot({
    root,
    metadata: { kind: "pdf-parse", parentSourceSnapshotId: source.snapshot.sourceSnapshotId, pageCount: 2 },
    files: { "document.md": Buffer.from("First result.\n\nNext unit.") },
  });
  const tree = testSelectionTree(manifest.paper.id);
  tree.sentences[selectionIds.thirdSentence].content = [{ kind: "text", text: "Next unit. ".repeat(650) }];
  tree.units[selectionIds.unit].sourceAliases = ["page-1/b0"];
  tree.units[selectionIds.secondUnit].sourceAliases = ["page-2/b0"];
  const document = Buffer.from(JSON.stringify(tree));
  await commitRevision({
    root,
    sourceSnapshotId,
    baseRevision: null,
    files: {
      "document.json": document,
      "source-base.json": document,
      "changeset.json": Buffer.from('{"baseRevision":null}'),
      "tombstones.json": Buffer.from("[]"),
    },
  });
  await releaseProjectWriter(root);
  await fs.mkdir(path.join(root, "explanations"), { recursive: true });
  await fs.mkdir(path.join(root, "notes"), { recursive: true });
  await fs.writeFile(path.join(root, "explanations/精解.md"), "# 逐段说明");
  await fs.writeFile(path.join(root, "notes/观察.md"), "# 实验观察\n\n" + "分步记录\n\n".repeat(80));
  await fs.writeFile(path.join(root, "notes/超限.md"), Buffer.alloc(2 * 1024 * 1024 + 1));
  await fs.writeFile(path.join(root, "notes/损坏.pdf"), "%PDF-1.7\nbroken document\n");
  await choose(root);
  await button("打开工程文件夹").click();
  await expect(pane("左").getByText("论文", { exact: true }).first()).toBeVisible();
  await button("工程文件").click();
  return { left: pane("左"), right: pane("右"), root };
}

async function dragTab(tab: Locator, target: Locator, fraction: number) {
  await tab.hover();
  const end = (await target.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(end.x + fraction * end.width, end.y + end.height / 2, { steps: 6 });
}

async function waitForPanelTransitions() {
  await page.evaluate(async () => {
    const transitions = [...document.querySelectorAll(".sidebar-slot, .right-slot, .frame")]
      .flatMap((panel) => panel.getAnimations())
      .filter((animation) => animation instanceof CSSTransition);
    await Promise.all(transitions.map((animation) => animation.finished));
  });
}

async function openNotes() {
  for (const name of ["精解.md", "观察.md"]) {
    await button(name).click();
    await expect(selected(pane("左"))).toHaveText(name);
  }
  await expect(page.getByRole("tab")).toHaveText(["原始论文", "精解.md", "观察.md"]);
}

test("拖动页签重排、取消和跨栏保留阅读位置，窄窗移走末页收起空栏", async () => {
  const { left, right } = await openWorkspace();
  const tabs = page.getByRole("tab");
  await dragTab(selected(left), main(left), 0.9);
  await page.mouse.up();
  await expect(right).toHaveCount(0);
  await openNotes();
  const preview = page.getByRole("article", { name: "Markdown 阅读" }).filter({ hasText: "实验观察" });
  await preview.evaluate((element) => (element.scrollTop = 340));
  const observation = page.getByRole("tab", { name: "观察.md" });
  await dragTab(observation, tabs.first(), 0.2);
  await page.mouse.up();
  await expect(tabs).toHaveText(["观察.md", "原始论文", "精解.md"]);
  await expect(observation).toBeFocused();
  await dragTab(tabs.last(), tabs.nth(1), 0.2);
  await page.mouse.up();
  await expect(tabs).toHaveText(["观察.md", "精解.md", "原始论文"]);
  await expect(selected(left)).toHaveText("观察.md");
  await dragTab(tabs.last(), tabs.nth(1), 0.2);
  await page.mouse.up();
  await expect(tabs).toHaveText(["观察.md", "原始论文", "精解.md"]);
  await dragTab(observation, main(left), 0.5);
  await page.mouse.up();
  await expect(right).toHaveCount(0);
  await dragTab(observation, main(left), 0.1);
  await expect(page.getByText("向左分栏")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("split-drop.png") });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(right).toHaveCount(0);
  await expect(tabs).toHaveText(["观察.md", "原始论文", "精解.md"]);
  await expect(preview).toHaveJSProperty("scrollTop", 340);
  await dragTab(observation, main(left), 0.9);
  await page.mouse.up();
  await expect(left.getByRole("tab")).toHaveText(["原始论文", "精解.md"]);
  await expect(selected(right)).toHaveText("观察.md");
  await expect(observation).toBeFocused();
  await expect(preview).toHaveJSProperty("scrollTop", 340);
  await dragTab(tabs.first(), observation, 0.1);
  await page.mouse.up();
  await expect(right.getByRole("tab")).toHaveText(["原始论文", "观察.md"]);
  await expect(selected(right)).toBeFocused();
  await expect(selected(left)).toHaveText("精解.md");
  await observation.click();
  await expect(preview).toHaveJSProperty("scrollTop", 340);
  await page.setViewportSize({ width: 560, height: 720 });
  await expect(button("展开 Agent")).toBeVisible();
  await waitForPanelTransitions();
  await expect(observation).toBeInViewport({ ratio: 1 });
  await dragTab(observation, right.getByRole("tablist"), 0.04);
  await expect(right.getByRole("tab", { name: "原始论文" })).toBeInViewport({ ratio: 1 });
  await page.mouse.up();
  await expect(right.getByRole("tab")).toHaveText(["观察.md", "原始论文"]);
  await selected(right).press("Shift+ArrowRight");
  await expect(right.getByRole("tab")).toHaveText(["原始论文", "观察.md"]);
  await dragTab(selected(left), main(right), 0.5);
  await page.mouse.up();
  await expect(right).toHaveCount(0);
  await expect(tabs).toHaveText(["原始论文", "观察.md", "精解.md"]);
  await expect(selected(left)).toBeFocused();
  await selected(left).press("ArrowLeft");
  await expect(preview).toHaveJSProperty("scrollTop", 340);
});

test("拖动中关闭来源页签后立刻撤销分栏预览，同栏其余页签仍能继续拖动", async () => {
  const { left, right } = await openWorkspace();
  await openNotes();
  await selected(left).focus();
  await dragTab(selected(left), main(left), 0.1);
  await expect(page.getByText("向左分栏")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect(left.getByRole("tab")).toHaveText(["原始论文", "精解.md"]);
  await expect(page.getByText("向左分栏")).toHaveCount(0);
  await expect(page.getByText("向右分栏")).toHaveCount(0);
  await page.mouse.up();
  await expect(right).toHaveCount(0);
  await expect(selected(left)).toBeFocused();
  await dragTab(selected(left), main(left), 0.9);
  await page.mouse.up();
  await expect(selected(right)).toHaveText("精解.md");
  await expect(selected(left)).toHaveText("原始论文");
});

test("拖动期间关闭来源窗格后恢复目标页签的滚动", async () => {
  const { left, right } = await openWorkspace();
  await openNotes();
  await selected(left).press("Control+Shift+ArrowRight");
  await page.setViewportSize({ width: 420, height: 720 });
  await expect(button("展开左侧栏")).toBeVisible();
  await waitForPanelTransitions();
  const strip = left.getByRole("tablist");
  const target = selected(left);
  await expect(target).toHaveText("精解.md");
  await expect(target).toBeInViewport({ ratio: 1 });
  const scroll = await strip.evaluate((element) => element.scrollLeft);
  expect(scroll).toBeGreaterThan(0);
  const source = selected(right);
  await source.focus();
  await dragTab(source, strip, 0.04);
  await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBeLessThan(scroll);
  await page.keyboard.press("Delete");
  await expect(right).toHaveCount(0);
  await page.evaluate(async () => {
    for (let frame = 0; frame < 6; frame++) await new Promise<void>((done) => requestAnimationFrame(() => done()));
  });
  await page.mouse.up();
  await expect(target).toBeInViewport({ ratio: 1 });
  await expect(left.getByRole("tab")).toHaveText(["原始论文", "精解.md"]);
});

test("键盘及页签菜单分栏与跨栏保留冲突草稿，关闭后台页不打断编辑", async () => {
  const { left, right, root } = await openWorkspace();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await selected(left).press("Control+Shift+ArrowLeft");
  await expect(right).toHaveCount(0);
  await openNotes();
  await button("编辑").click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码" });
  await editor.press("Control+Home");
  await page.keyboard.insertText("本地草稿");
  await fs.writeFile(path.join(root, "notes/观察.md"), "# 磁盘上的版本");
  await expect(page.getByText("已暂停自动保存")).toBeVisible();
  await selected(left).press("Shift+ArrowLeft");
  await expect(page.getByRole("tab")).toContainText(["原始论文", "观察.md", "精解.md"]);
  await expect(selected(left)).toBeFocused();
  await button("所有页签").press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "向左移动一位" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(page.getByRole("tab")).toContainText(["观察.md", "原始论文", "精解.md"]);
  await expect(selected(left)).toBeFocused();
  await page.keyboard.press("Shift+ArrowRight");
  await expect(page.getByRole("tab")).toContainText(["原始论文", "观察.md", "精解.md"]);
  await button("所有页签").press("Enter");
  await page.getByRole("menuitem", { name: "向左分栏" }).click();
  await expect(selected(left)).toBeFocused();
  await expect(right.getByRole("tab")).toHaveText(["原始论文", "精解.md"]);
  await expect(editor).toContainText("本地草稿");
  await page.setViewportSize({ width: 560, height: 720 });
  await left.getByRole("button", { name: "所有页签" }).press("ArrowDown");
  const move = page.getByRole("menuitem", { name: "移到右侧窗格" });
  await expect(move).toBeFocused();
  await expect(page.getByRole("menu")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath("move-menu-560.png") });
  await page.keyboard.press("Escape");
  await expect(left.getByRole("button", { name: "所有页签" })).toBeFocused();
  await expect(left.getByRole("tab")).toHaveCount(1);
  await selected(left).press("Control+Shift+ArrowRight");
  await expect(right).toHaveCount(0);
  await expect(selected(left)).toBeFocused();
  await expect(selected(left)).toBeInViewport({ ratio: 1 });
  await expect(editor).toContainText("本地草稿");
  await selected(left).press("Control+Shift+ArrowRight");
  await expect(selected(right)).toBeFocused();
  await expect(right.getByRole("tab")).toHaveCount(1);
  await expect(editor).toContainText("本地草稿");
  await expect(page.getByRole("tab")).toHaveCount(3);
  await selected(right).press("Delete");
  await button("继续编辑").click();
  await expect(selected(right)).toBeFocused();
  await expect(editor).toContainText("本地草稿");
  await selected(left).press("Control+Shift+ArrowRight");
  await expect(right.getByRole("tab")).toContainText(["观察.md", "精解.md"]);
  await selected(right).press("Home");
  await expect(editor).toContainText("本地草稿");
  await editor.focus();
  await button("关闭 精解.md").click();
  await expect(editor).toBeFocused();
  await button("关闭 原始论文").click();
  await expect(right).toHaveCount(0);
  await expect(editor).toBeFocused();
  await expect(editor).toContainText("本地草稿");
  await page.keyboard.insertText("继续");
  await expect(editor).toContainText("本地草稿继续");
  await selected(left).press("Delete");
  await button("放弃并离开").click();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(main(left)).toContainText("尚未打开文档");
  await expect(main(left)).toBeFocused();
});

test("移动原文修正页签后保留草稿和焦点，取消关闭后仍可继续修正", { tag: "@good" }, async () => {
  const { left, right } = await openWorkspace();
  await button("观察.md").click();
  await expect(selected(left)).toHaveText("观察.md");
  await selected(left).press("Home");
  await readerAction(page, "修正原文");
  await expect(page.getByRole("navigation", { name: "选择修正段落" }).getByRole("button").first()).toBeFocused();
  const correction = page.getByRole("textbox", { name: /段落文字/ });
  await correction.fill("调整中的原文");
  await selected(left).press("ArrowRight");
  await expect(selected(left)).toHaveText("观察.md");
  await button("阅读导航").click();
  await button("原始论文").click();
  await expect(correction).toHaveValue("调整中的原文");
  await expect(main(left)).toBeFocused();
  await dragTab(selected(left), main(left), 0.08);
  await page.mouse.up();
  await expect(right.getByRole("tab")).toHaveText("观察.md");
  await expect(selected(left)).toBeFocused();
  await expect(correction).toHaveValue("调整中的原文");
  await selected(right).focus();
  await correction.click();
  await expect(correction).toBeFocused();
  await left.getByRole("button", { name: "所有页签" }).click();
  await page.getByRole("menuitem", { name: "移到右侧窗格" }).click();
  await expect(right).toHaveCount(0);
  await expect(selected(left)).toBeFocused();
  await expect(correction).toHaveValue("调整中的原文");
  await selected(left).press("Delete");
  await expect(page.getByRole("dialog", { name: "放弃未发布的修正" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(correction).toHaveValue("调整中的原文");
  await expect(page.getByRole("tab")).toHaveCount(2);
  await selected(left).press("Home");
  await expect(selected(left)).toHaveText("观察.md");
  await selected(left).press("Control+Shift+ArrowLeft");
  await expect(right.getByRole("textbox", { name: /段落文字/ })).toHaveValue("调整中的原文");
  await expect(selected(left)).toBeFocused();
});

test("PDF 翻页后立即移动页签保留当前页，往返后两栏阅读位置独立", async () => {
  const { left, right } = await openWorkspace();
  await button("阅读导航").click();
  await button("在右侧打开 原始 PDF").click();
  await expectPdfRendered();
  await main(left).evaluate((element) => (element.scrollTop = 420));
  const pages = page.getByRole("group", { name: "PDF 阅读工具" });
  await main(right).press("ArrowRight");
  await expect(pages).toContainText("2 / 2");
  await selected(right).press("Control+Shift+ArrowLeft");
  await expect(right).toHaveCount(0);
  await expect(selected(left)).toBeFocused();
  await expect(pdfPage()).toHaveValue("2");
  await dragTab(selected(left), main(left), 0.9);
  await page.mouse.up();
  await expect(selected(right)).toBeFocused();
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect(main(left)).toHaveJSProperty("scrollTop", 420);
  await expect(pages).toContainText("2 / 2");
});

test("双栏从左右两侧打开不同文档，复用页签并保留正文、笔记和 PDF 的位置", { tag: "@good" }, async () => {
  const { left, right } = await openWorkspace();
  await expect(right).toHaveCount(0);
  await button("在右侧打开 观察.md").press("Enter");
  await expect(main(right)).toBeFocused();
  await expect(selected(left)).toHaveText("原始论文");
  await expect(selected(right)).toHaveText("观察.md");
  const preview = right.getByRole("article", { name: "Markdown 阅读" });
  await preview.evaluate((element) => (element.scrollTop = 340));
  await main(left).evaluate((element) => (element.scrollTop = 420));
  await button("在左侧打开 精解.md").click();
  await expect(main(left)).toBeFocused();
  await expect(left.getByRole("heading", { name: "逐段说明" })).toBeVisible();
  await expect(left.getByText(/Next unit/)).toHaveCount(0);
  await expect(preview).toHaveJSProperty("scrollTop", 340);
  await selected(left).press("Home");
  await expect(selected(left)).toHaveText("原始论文");
  await expect(selected(left)).toBeFocused();
  await expect(main(left)).toHaveJSProperty("scrollTop", 420);
  await button("在右侧打开 观察.md").click();
  await button("在左侧打开 观察.md").click();
  await expect(main(right)).toBeFocused();
  await expect(preview).toHaveJSProperty("scrollTop", 340);
  await button("精解.md").click();
  await expect(main(left)).toBeFocused();
  await expect(page.getByRole("tab")).toHaveCount(3);
  await expect(right.getByRole("tab")).toHaveCount(1);
  await button("阅读导航").click();
  await button("在右侧打开 原始 PDF").click();
  await expectPdfRendered();
  await main(right).press("ArrowRight");
  await expect(right.getByRole("group", { name: "PDF 阅读工具" })).toContainText("2 / 2");
  await selected(left).press("ArrowLeft");
  await expect(main(left)).toHaveJSProperty("scrollTop", 420);
  await expect(right.getByRole("group", { name: "PDF 阅读工具" })).toContainText("2 / 2");
  await selected(right).press("Home");
  await expect(preview).toHaveJSProperty("scrollTop", 340);
  await expect(selected(right)).toBeFocused();
  await expect(main(left)).toHaveJSProperty("scrollTop", 420);
  await expect(page.getByRole("main")).toHaveCount(2);
});

test("双栏打开失败不变更布局或输入，失焦正文不再处理选区", async () => {
  const { left, right } = await openWorkspace();
  const input = page.getByLabel("Agent 消息");
  await input.fill("继续核对");
  await button("在右侧打开 超限.md").click();
  await expect(page.getByRole("alert")).toContainText("2 MiB");
  await expect(right).toHaveCount(0);
  await expect(selected(left)).toHaveText("原始论文");
  await button("在右侧打开 损坏.pdf").click();
  await expect(page.getByRole("alert")).toContainText("PDF 文件加载出错");
  await expect(right).toHaveCount(0);
  await expect(selected(left)).toHaveText("原始论文");
  await button("在右侧打开 观察.md").click();
  await right.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = right.getByRole("textbox", { name: "Markdown 源码" });
  await editor.press("Control+Home");
  await page.keyboard.insertText("批次甲");
  await button("在左侧打开 损坏.pdf").click();
  await expect(page.getByRole("alert")).toContainText("PDF 文件加载出错");
  await expect(selected(left)).toHaveText("原始论文");
  await button("在左侧打开 超限.md").click();
  await expect(page.getByRole("alert")).toContainText("2 MiB");
  await expect(selected(left)).toHaveText("原始论文");
  await expect(selected(right)).toHaveText("观察.md");
  await expect(page.getByRole("tab")).toHaveCount(2);
  await button("关闭错误提示").click();
  const selection = page.getByRole("toolbar", { name: "选区操作" });
  await selected(left).focus();
  await selectSentence(left);
  await expect(selection).toBeVisible();
  await selected(right).focus();
  await expect(selection).toHaveCount(0);
  await selectSentence(left);
  await expect(selection).toHaveCount(0);
  await expect(editor).toContainText("批次甲");
  await expect(input).toHaveValue("继续核对");
});

test("双栏定位到已显示的原页只调整目标 PDF，返回正文复用原实例", { tag: "@good" }, async () => {
  const { left, right } = await openWorkspace();
  await button("阅读导航").click();
  await button("在右侧打开 原始 PDF").click();
  await expectPdfRendered();
  const pages = right.getByRole("group", { name: "PDF 阅读工具" });
  await button("PDF 下一页").click();
  await expect(pages).toContainText("2 / 2");
  await selected(left).focus();
  await selectSentence(left);
  await button("定位原页").click();
  await expect(pages).toContainText("1 / 2");
  await expect(right.getByText(/原页第 1 页.*仅页级定位/)).toBeVisible();
  await button("返回正文").click();
  await expect(main(left)).toBeFocused();
  await expect(page.getByRole("tab")).toHaveCount(2);
  await expect(pages).toContainText("1 / 2");
});

async function holdWorkspaceRead(type: "coreOpen" | "readMarkdown") {
  return desktop.evaluateHandle(({ ipcMain }, type) => {
    type Handler = (event: Electron.IpcMainInvokeEvent, request: ProjectQuery) => Promise<unknown>;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers;
    const original = handlers.get("project:query")!;
    const pending = Promise.withResolvers<void>();
    const state = {
      held: false,
      release() {
        handlers.set("project:query", original);
        pending.resolve();
      },
    };
    handlers.set("project:query", async (event, request) => {
      const result = await original(event, request);
      if (request.type === type && (request.type !== "readMarkdown" || request.path === "explanations/精解.md")) {
        state.held = true;
        await pending.promise;
      }
      return result;
    });
    return state;
  }, type);
}

test("新视图读取时焦点先回到操作按钮，菜单退场后留在新窗格", { tag: "@good" }, async () => {
  const { left, right } = await openWorkspace();
  const more = left.getByRole("button", { name: "更多操作" });
  await more.click();
  const menu = page.getByRole("menu", { name: "更多操作" });
  const animation = await menu.evaluateHandle((element) => {
    const effect = element.animate({ opacity: 1 }, 100);
    effect.pause();
    return effect;
  });
  const gate = await holdWorkspaceRead("coreOpen");
  try {
    await menu.getByRole("menuitem", { name: "在新视图中打开" }).press("Enter");
    await expect.poll(() => gate.evaluate((state) => state.held)).toBe(true);
    await expect(more).toBeFocused();
  } finally {
    await gate.evaluate((state) => state.release());
    await gate.dispose();
  }
  await expect(main(right)).toBeFocused();
  await animation.evaluate((effect) => effect.finish());
  await animation.dispose();
  await expect(menu).toHaveCount(0);
  await expect(main(right)).toBeFocused();
  await more.click();
  await menu.press("Escape");
  await expect(more).toBeFocused();
});

test("双栏切换焦点后，先前侧开的迟到读取不会替换正文或抢走焦点", async () => {
  const { left, right } = await openWorkspace();
  await button("在右侧打开 观察.md").click();
  await expect(main(right)).toBeFocused();
  const gate = await holdWorkspaceRead("readMarkdown");
  try {
    await button("在左侧打开 精解.md").click();
    await expect.poll(() => gate.evaluate((state) => state.held)).toBe(true);
    await selected(left).focus();
  } finally {
    await gate.evaluate((state) => state.release());
    await gate.dispose();
  }
  await page.evaluate(async () => {
    await window.desktop.query({ type: "preferences" });
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  });
  await expect(selected(left)).toBeFocused();
  await expect(selected(left)).toHaveText("原始论文");
  await expect(selected(right)).toHaveText("观察.md");
  await expect(page.getByRole("tab")).toHaveCount(2);
  await button("在右侧打开 精解.md").click();
  await expect(selected(right)).toHaveText("精解.md");
  await expect(main(right)).toBeFocused();
});

test("双栏用键盘和拖动调宽，窄窗后恢复比例，两侧操作仍可达", async () => {
  const { left, right } = await openWorkspace();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button("在右侧打开 观察.md").click();
  const divider = page.getByRole("separator", { name: "调整文档窗格宽度" });
  const width = async (region: Locator) => (await region.boundingBox())!.width;
  await divider.press("ArrowRight");
  await expect(divider).toBeFocused();
  expect(await width(left)).toBeGreaterThan(await width(right));
  const box = (await divider.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x - 60, box.y + 80, { steps: 4 });
  await page.mouse.up();
  expect(await width(left)).toBeLessThan(await width(right));
  const ratio = async () => (await width(left)) / (await width(right));
  const adjusted = await ratio();
  for (const width of [560, 1440]) {
    await page.setViewportSize({ width, height: 760 });
    await expect(selected(left)).toBeInViewport();
    await expect(selected(right)).toBeInViewport();
    await expect(left.getByRole("button", { name: "更多操作" })).toBeInViewport();
    await expect(right.getByRole("button", { name: "编辑", exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect.poll(ratio).toBeCloseTo(adjusted, 2);
    await page.screenshot({ path: test.info().outputPath(`panes-${width}.png`) });
  }
});

test("双栏切换保留 Agent 会话、附件、未发消息和进行中的回复", async () => {
  const release = Promise.withResolvers<void>();
  let requests = 0;
  const server = createServer(async (request, response) => {
    requests++;
    request.resume();
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (delta: unknown, finish_reason: string | null = null) =>
      response.write(
        `data: ${JSON.stringify({
          id: "panes",
          object: "chat.completion.chunk",
          model: "local-test",
          choices: [{ index: 0, delta, finish_reason }],
        })}\n\n`,
      );
    send({ content: "第一段回复" });
    await release.promise;
    send({ content: "，完整答复。" });
    send({}, "stop");
    response.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("本机服务未启动");
    await page.evaluate(
      async ({ endpoint, key }) => {
        const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
        settings.services[0].baseUrl = endpoint;
        settings.models[0].model = "local-test";
        await window.desktop.agent({ type: "saveSettings", settings, apiKey: key });
      },
      { endpoint: `http://127.0.0.1:${address.port}/v1`, key: randomUUID() },
    );
    const { left, right } = await openWorkspace();
    const input = page.getByLabel("Agent 消息");
    await input.fill("核对这篇论文");
    await button("发送消息").click();
    await expect(page.getByText("第一段回复")).toBeVisible();
    await input.fill("@观察");
    await expect(page.getByRole("option", { name: /观察.md/ })).toBeVisible();
    await input.press("Enter");
    await input.fill("下一个问题");
    await button("在右侧打开 观察.md").click();
    await expect(main(right)).toBeFocused();
    await button("在左侧打开 精解.md").click();
    await selected(left).press("Home");
    await expect(button("停止回复")).toBeVisible();
    release.resolve();
    await expect(page.getByText("第一段回复，完整答复。")).toBeVisible();
    await expect(page.getByRole("paragraph").filter({ hasText: "核对这篇论文" })).toBeVisible();
    await expect(input).toHaveValue("下一个问题");
    await expect(button("移除 notes/观察.md")).toBeVisible();
    expect(requests).toBe(1);
  } finally {
    release.resolve();
    server.close();
    server.closeAllConnections();
  }
});
