import { test, expect } from "@playwright/test";
import type { Locator } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import type { ReadingState } from "../src/shared/contracts";
import { commitTranslationUnit, translationSentenceDigests } from "../src/main/translation/store";
import { buildReaderProjection } from "../src/shared/reader/projection";
import { readerProjectionUnits } from "../src/shared/reader/translation-view";
import { createRangeAnchor } from "../src/shared/document/anchor";
import { encodeAnchorLink } from "../src/main/annotations/anchor-link";
import { choose, expectPdfRendered, fixture, page, registerDesktopFixture, sandbox } from "./desktop-fixture";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";

registerDesktopFixture();

async function bilingualProject(withPdf = false) {
  const { root, manifest } = await createProject({ parent: sandbox, name: "成果往返" });
  const tree = testSelectionTree(manifest.paper.id);
  tree.atoms = {};
  tree.sentences[ids.sentence].content = [{ kind: "text", text: "First result." }];
  tree.sentences[ids.secondSentence].content = [{ kind: "text", text: "Second finding." }];
  const original = withPdf ? await snapshotLocalPdf({ root, source: fixture }) : undefined;
  if (original && !original.ok) throw new Error("测试原页不可用");
  const { sourceSnapshotId } = await publishSourceSnapshot({
    root,
    metadata: original
      ? { kind: "pdf-parse", parentSourceSnapshotId: original.snapshot.sourceSnapshotId, pageCount: 2 }
      : undefined,
    files: original ? { "document.md": Buffer.from("Paper") } : { "document.html": Buffer.from("<p>Paper</p>") },
  });
  const document = Buffer.from(JSON.stringify(tree));
  const { revisionId: baseRevision } = await commitRevision({
    root,
    sourceSnapshotId,
    baseRevision: null,
    files: {
      "document.json": document,
      "source-base.json": document,
      "tombstones.json": Buffer.from("[]"),
      "changeset.json": Buffer.from('{"baseRevision":null}'),
    },
  });
  const units = readerProjectionUnits(buildReaderProjection(tree));
  const translate = (unitId: string, texts: string[]) => {
    const unit = units.find((item) => item.unitId === unitId)!;
    const sentences = unit.sentences.map(({ sentenceId }, i) => ({
      sentenceId,
      content: [{ kind: "text" as const, text: texts[i] }],
    }));
    return commitTranslationUnit({
      root,
      baseRevision,
      language: "zh",
      generator: { provider: "controlled", model: "controlled-translate", promptVersion: 1, schemaVersion: 1 },
      unit: { unitId, sentences },
      digests: translationSentenceDigests(tree, unit, sentences),
    });
  };
  await translate(ids.unit, ["第一项结果。", "第二项发现。"]);
  const { translationRevision } = await translate(ids.secondUnit, ["下一段内容。"]);
  const first = { unitId: ids.unit, sentenceId: ids.sentence };
  const second = { unitId: ids.unit, sentenceId: ids.secondSentence };
  const third = { unitId: ids.secondUnit, sentenceId: ids.thirdSentence };
  const source = encodeAnchorLink(
    { tree },
    baseRevision,
    createRangeAnchor(tree, [
      { ...first, start: 6, end: 13 },
      { ...second, start: 0, end: 15 },
      { ...third, start: 0, end: 4 },
    ]),
  );
  const inside = encodeAnchorLink({ tree }, baseRevision, createRangeAnchor(tree, [{ ...second, start: 7, end: 14 }]));
  const whole = encodeAnchorLink({ tree }, baseRevision, { kind: "sentence", ...second });
  const translated = await page.evaluate(
    ({ root, baseRevision, translationRevision, first, second, third }) =>
      window.desktop.query({
        type: "coreCreateAnchorLink",
        root,
        selection: {
          baseRevision,
          originalAnchors: [first, second, third].map((point) => ({ kind: "sentence", ...point })),
          view: {
            kind: "translation",
            language: "zh",
            translationRevision,
            ranges: [
              { ...first, start: 2, end: 6 },
              { ...second, start: 0, end: 6 },
              { ...third, start: 0, end: 3 },
            ],
            quote: { before: "第一", text: "项结果。\n第二项发现。\n下一段", after: "内容。" },
          },
        },
      }),
    { root, baseRevision, translationRevision, first, second, third },
  );
  const note = ["# 跨段观察", `[首次](${source})`, "[再次][原文]", `[中译](${translated})`, `[原文]: ${source}`].join(
    "\n\n",
  );
  const file = path.join(root, "notes", "evidence.md");
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, note);
  await fs.writeFile(path.join(root, "notes", "detail.md"), `# 局部观察\n\n[细节](${inside})\n\n[整句](${whole})`);
  return { root, baseRevision, translate, file, note };
}

function markedText(name: string) {
  return page.evaluate((key) => Array.from(CSS.highlights.get(key) ?? [], (range) => range.toString()), name);
}

async function compareOriginalPdf(root: string, left: Locator, right: Locator) {
  await page.setViewportSize({ width: 1440, height: 780 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("原始 PDF").click();
  await expectPdfRendered();
  const pages = (region: Locator) => region.getByRole("group", { name: "PDF 阅读工具" });
  const viewport = (region: Locator) => region.locator('.pdf-reader .bg-bg-app[style*="overflow: auto"]');
  const zoom = (region: Locator) => region.getByRole("textbox", { name: "Set zoom" });
  await zoom(left).fill("100");
  await zoom(left).press("Enter");
  await expect(zoom(left)).toHaveValue("100");
  const reading = async (): Promise<ReadingState> =>
    JSON.parse(await fs.readFile(path.join(root, ".paper30min-reading.json"), "utf8"));
  const source = (await reading()).tabs.find((tab) => tab.path?.endsWith("/paper.pdf"))!;
  const file = path.join(root, source.path!);
  const bytes = await fs.readFile(file);
  await viewport(left).evaluate((element) => (element.scrollTop = 182));
  await expect.poll(async () => (await reading()).pdfViews?.[source.key]).toMatchObject({ page: 1, y: 182, zoom: 1 });
  await left.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name: "在新视图中打开" }).click();
  await expect(right.getByRole("main")).toBeFocused();
  await expect(pages(right)).toContainText("1 / 2");
  await expect(viewport(left)).toHaveJSProperty("scrollTop", 182);
  await expect(viewport(right)).toHaveJSProperty("scrollTop", 182);
  await right.getByRole("button", { name: "顺时针旋转 PDF" }).click();
  await page.setViewportSize({ width: 2160, height: 780 });
  await zoom(right).fill("150");
  await zoom(right).press("Enter");
  await expect(zoom(right)).toHaveValue("150");
  await expect(zoom(left)).toHaveValue("100");
  await page.setViewportSize({ width: 1440, height: 780 });
  const next = right.getByRole("button", { name: "PDF 下一页" });
  await expect(next).toBeEnabled();
  await next.evaluate(
    (element, notes) => {
      (element as HTMLButtonElement).click();
      (notes as HTMLButtonElement).click();
    },
    await button("笔记").elementHandle(),
  );
  await expect(right.getByRole("tab", { selected: true })).toHaveText("笔记");
  const pdf = right.getByRole("tab", { name: "paper.pdf" });
  await pdf.click();
  await expect(pages(right)).toContainText("2 / 2");
  await expect.poll(() => viewport(right).evaluate((element) => element.scrollTop)).toBeGreaterThan(700);
  await expect(pages(left)).toContainText("1 / 2");
  await expect(viewport(left)).toHaveJSProperty("scrollTop", 182);
  await viewport(right).evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    element.scrollLeft = 45;
  });
  const y = await viewport(right).evaluate((element) => element.scrollTop);
  expect(y).toBeGreaterThan(700);
  const views = async () => {
    const { tabs, pdfViews } = await reading();
    return tabs.filter((tab) => tab.path === source.path).map((tab) => pdfViews?.[tab.key]);
  };
  await expect.poll(views).toMatchObject([
    { page: 1, zoom: 1, rotation: 0, y: 182 },
    { page: 2, zoom: 1.5, rotation: 1, x: 45, y },
  ]);
  await right.getByRole("tab", { name: "笔记" }).click();
  await pdf.click();
  await expect(viewport(right)).toHaveJSProperty("scrollTop", y);
  await expect(viewport(right)).toHaveJSProperty("scrollLeft", 45);
  await expect(pages(right)).toContainText("2 / 2");
  await right.getByRole("button", { name: "PDF 上一页" }).click();
  await expect(pages(right)).toContainText("1 / 2");
  await expect.poll(views).toMatchObject([
    { page: 1, y: 182 },
    { page: 1, rotation: 1 },
  ]);
  await expect(pages(right)).toContainText("1 / 2");
  await left.getByRole("button", { name: "关闭 paper.pdf" }).click();
  await page.setViewportSize({ width: 2160, height: 780 });
  await expect(zoom(right)).toHaveValue("150");
  expect(await fs.readFile(file)).toEqual(bytes);
}

test("双开正文和原始 PDF，分别保留原译文标记、提问、定位与不同页的视口", { tag: "@good" }, async () => {
  const { root } = await bilingualProject(true);
  await releaseProjectWriter(root);
  await choose(root);
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
  const left = page.getByRole("region", { name: "左侧窗格" });
  const right = page.getByRole("region", { name: "右侧窗格" });
  const sentence = (pane: Locator) => pane.locator(`[data-sentence-id="${ids.secondSentence}"]`);
  const marks = (pane: Locator, name: string) =>
    pane.evaluate(
      (element, key) =>
        Array.from(CSS.highlights.get(key) ?? [])
          .filter((range) => element.contains(range.startContainer))
          .map(String),
      name,
    );
  const select = async (pane: Locator, start: number, end: number) => {
    await pane.getByRole("main").focus();
    await sentence(pane).evaluate(
      (element, [start, end]) => {
        const text = element.querySelector("[data-start]")!.firstChild!;
        getSelection()!.setBaseAndExtent(text, start, text, end);
      },
      [start, end],
    );
  };
  await expect(sentence(left)).toContainText("Second finding.");
  await select(left, 7, 14);
  const toolbar = page.getByRole("toolbar", { name: "选区操作" });
  await toolbar.getByRole("button", { name: "高亮", exact: true }).click();
  await expect.poll(() => marks(left, "reader-annotation")).toEqual(["finding"]);
  await left.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name: "在新视图中打开" }).click();
  await expect(right.getByRole("main")).toBeFocused();
  for (const pane of [left, right]) {
    await expect.poll(() => marks(pane, "reader-annotation")).toEqual(["finding"]);
    await expect.poll(() => marks(pane, "reader-result")).toContain("finding");
  }
  await test.step("右侧译文载入前切回左栏，右栏只定位一次且不抢焦点", async () => {
    await page.setViewportSize({ width: 1440, height: 480 });
    const leftMain = left.getByRole("main");
    const rightMain = right.getByRole("main");
    const first = right.locator(`[data-sentence-id="${ids.sentence}"]`);
    const scrollToEnd = (pane: Locator) =>
      pane.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
        return element.scrollTop;
      });
    const leftTop = await scrollToEnd(leftMain);
    expect(leftTop).toBeGreaterThan(0);
    await scrollToEnd(rightMain);
    await expect(first).not.toBeInViewport();
    await right.getByRole("article").evaluate(
      (reader, other) => {
        const observer = new MutationObserver(() => {
          observer.disconnect();
          if (reader.textContent?.includes("First result.")) other.focus();
        });
        observer.observe(reader, { attributeFilter: ["data-language-view"] });
      },
      await leftMain.elementHandle(),
    );
    await right.getByRole("button", { name: /跨段观察.*中文译文/ }).click();
    await expect(sentence(right)).toContainText("第二项发现。");
    await expect(sentence(left)).toContainText("Second finding.");
    await expect.poll(() => marks(right, "reader-result-target")).toEqual(["项结果。", "第二项发现。", "下一段"]);
    await expect.poll(() => marks(right, "reader-related")).toContain("第二项发现。");
    await expect(leftMain).toBeFocused();
    await expect(leftMain).toHaveJSProperty("scrollTop", leftTop);
    await expect(first).toBeInViewport({ ratio: 1 });
    const rightTop = await scrollToEnd(rightMain);
    await rightMain.focus();
    await expect(rightMain).toBeFocused();
    await expect(rightMain).toHaveJSProperty("scrollTop", rightTop);
    await expect(first).not.toBeInViewport();
    await page.setViewportSize({ width: 1920, height: 900 });
  });
  await left.getByRole("button", { name: /局部观察.*细节/ }).click();
  await expect.poll(() => marks(left, "reader-result-target")).toEqual(["finding"]);
  await expect(sentence(left)).toBeFocused();
  await expect.poll(() => marks(right, "reader-result-target")).toContain("第二项发现。");
  await select(right, 1, 5);
  await expect(left.getByRole("toolbar", { name: "选区操作" })).toHaveCount(0);
  await toolbar.getByRole("button", { name: "提问" }).click();
  const input = page.getByLabel("Agent 消息");
  await expect(input).toHaveValue(/关于以下译文选区，.*\n> 二项发现\n/);
  await page.getByRole("button", { name: "刷新工程", exact: true }).click();
  await right.getByRole("button", { name: "原文", exact: true }).click();
  await expect.poll(() => marks(right, "reader-annotation")).toEqual(["finding"]);
  await expect.poll(() => marks(left, "reader-annotation")).toEqual(["finding"]);
  await expect.poll(() => marks(left, "reader-result")).toContain("finding");
  await right.getByRole("button", { name: "关闭 原始论文" }).click();
  await expect(right).toHaveCount(0);
  await expect.poll(() => marks(left, "reader-annotation")).toEqual(["finding"]);
  await expect.poll(() => marks(left, "reader-result-target")).toEqual(["finding"]);
  await expect.poll(() => marks(left, "reader-result")).toContain("finding");
  await expect(input).toHaveValue(/\n> 二项发现\n/);
  await test.step("独立缩放、旋转和滚动，翻页同帧切到笔记后返回第 2 页", () => compareOriginalPdf(root, left, right));
});

test("reader 相交成果按引用范围往返原译文，批注独立，修订后保留失效摘录", async () => {
  const info = test.info();
  const { root, baseRevision, translate, file, note } = await bilingualProject();
  const open = async () => {
    await releaseProjectWriter(root);
    await choose(root);
    await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
  };
  await page.setViewportSize({ width: 1800, height: 900 });
  await open();
  const reader = page.locator(".full-reader");
  const sentence = reader.locator(`[data-sentence-id="${ids.secondSentence}"]`);
  await expect(sentence).toContainText("Second finding.");
  await sentence.evaluate((el) => {
    const text = el.querySelector("[data-start]")!.firstChild!;
    getSelection()!.setBaseAndExtent(text, 7, text, 14);
  });
  await page.getByRole("toolbar", { name: "选区操作" }).getByRole("button", { name: "批注", exact: true }).click();
  const save = async (text: string) => {
    await page.getByLabel("批注内容").fill(text);
    await page.getByRole("button", { name: "保存批注" }).click();
  };
  await save("核对结果");
  await page.getByRole("button", { name: "高亮与批注（1）" }).click();
  const panel = page.getByRole("region", { name: "高亮与批注" });
  await expect(panel).toContainText("核对结果");
  await panel.getByRole("button", { name: "编辑批注" }).click();
  await save("已核对");
  await expect(panel).toContainText("已核对");
  await panel.getByRole("button", { name: "删除此记录" }).click();
  await expect(panel).toContainText("暂无高亮或批注");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  expect(await fs.readFile(file, "utf8")).toBe(note);
  const preview = page.getByRole("article", { name: "Markdown 阅读" });
  const target = () => markedText("reader-result-target");
  await reader.getByRole("button", { name: "打开成果 2/2" }).click();
  const repeat = preview.getByRole("link", { name: "再次" });
  await expect(repeat).toBeFocused();
  await repeat.click();
  await expect.poll(target).toEqual(["result.", "Second finding.", "Next"]);
  await expect.poll(() => markedText("reader-result")).toContain("finding");
  await page.screenshot({ path: info.outputPath("wide.png") });
  const point = await sentence.evaluate((el) => {
    const text = el.querySelector("[data-start]")!.firstChild!;
    const part = new Range();
    part.setStart(text, 9);
    part.setEnd(text, 10);
    const box = part.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  });
  await page.mouse.click(point.x, point.y);
  const matches = page.getByRole("dialog", { name: "此处的关联成果" });
  await expect(matches.getByRole("button", { name: /局部观察.*细节/ })).toBeVisible();
  await expect(matches.getByRole("button", { name: /局部观察.*整句/ })).toBeVisible();
  await expect(matches).toContainText("跨段观察");
  await fs.writeFile(file, "[前置][原文]\n\n" + note);
  await matches.getByRole("button", { name: "打开成果 1/2" }).click();
  await expect(preview.getByRole("link", { name: "首次" })).toBeFocused();
  await expect(preview.getByRole("link", { name: "前置" })).toBeVisible();
  await preview.getByRole("link", { name: "中译" }).click();
  await expect(sentence).toContainText("第二项发现。");
  await expect.poll(target).toEqual(["项结果。", "第二项发现。", "下一段"]);
  await page.getByRole("button", { name: "收起 Agent", exact: true }).click();
  await page.setViewportSize({ width: 680, height: 850 });
  await expect(reader.getByRole("button", { name: "打开成果 3/3" })).toBeInViewport();
  await page.screenshot({ path: info.outputPath("narrow.png"), animations: "disabled" });
  await page.getByRole("button", { name: "原文", exact: true }).click();
  await expect.poll(target).toEqual(["First result.", "Second finding.", "Next unit."]);
  await reader.getByRole("button", { name: /局部观察.*细节/ }).click();
  await expect.poll(target).toEqual(["finding"]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "所有工程", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Paper30Min" })).toBeVisible();
  await page.evaluate((root) => window.desktop.invoke({ type: "closeProject", root }), root);
  await translate(ids.secondUnit, ["改过的内容。"]);
  await open();
  await reader.getByText("无法定位的成果引用（1）").click();
  await expect(reader.getByText(/译文已变化或不可用/)).toContainText("下一段");
  const request = {
    root,
    baseRevision,
    corrections: [{ type: "unit-delete", unitId: ids.secondUnit, expected: "Next unit." }],
  };
  await page.evaluate(async (command) => {
    const { revisionId, impact } = await window.desktop.query({ type: "coreCorrectionPreview", ...command });
    await window.desktop.invoke({ type: "coreCorrectionPublish", ...command, revisionId, expectedImpact: impact });
  }, request);
  await page.getByRole("button", { name: "刷新工程", exact: true }).click();
  const issues = reader.locator("details").filter({ hasText: "无法定位的成果引用（4）" });
  await expect(issues).toBeVisible();
  if (!(await issues.evaluate((el) => el.hasAttribute("open")))) await issues.locator("summary").click();
  await expect(issues.getByText(/原文已删除/)).toHaveCount(4);
  await expect(issues).toContainText("result.");
  await expect(reader.getByRole("button", { name: /局部观察.*细节/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath("diagnostics.png") });
});
