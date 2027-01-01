import { test, expect } from "@playwright/test";
import type { Locator } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import type { ProjectQuery, ReadingState } from "../src/shared/contracts";
import { commitTranslationUnit, translationSentenceDigests } from "../src/main/translation/store";
import { buildReaderProjection } from "../src/shared/reader/projection";
import { readerProjectionUnits } from "../src/shared/reader/translation-view";
import { createRangeAnchor } from "../src/shared/document/anchor";
import { encodeAnchorLink } from "../src/main/annotations/anchor-link";
import { choose, desktop, expectPdfRendered, fixture, page, registerDesktopFixture, sandbox } from "./desktop-fixture";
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

async function openResultsWorkspace() {
  const project = await bilingualProject();
  const explanation = path.join(project.root, "explanations", "detail.md");
  await fs.mkdir(path.dirname(explanation), { recursive: true });
  await fs.writeFile(explanation, `# 精解观察\n\n${project.note.split("\n\n")[1]}`);
  await releaseProjectWriter(project.root);
  await choose(project.root);
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
  const left = page.getByRole("region", { name: "左侧窗格" });
  const right = page.getByRole("region", { name: "右侧窗格" });
  return { ...project, explanation, left, right };
}

const resultCard = (pane: Locator, title: string, language = "原文") =>
  pane.getByRole("button", { name: new RegExp(`${title}.*${language}`) }).locator("..");
const resultAction = (pane: Locator, title: string, name: string, language = "原文") =>
  resultCard(pane, title, language).getByRole("button", { name, exact: true });
const resultPreview = (pane: Locator) => pane.getByRole("article", { name: "Markdown 阅读" });
const resultTab = (pane: Locator) => pane.getByRole("tab", { selected: true });

async function resultPreferences(note: "current" | "side", explanation: "current" | "side") {
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "成果打开位置", exact: true }).click();
  await page.getByLabel("笔记默认打开位置").selectOption(note);
  await expect(page.getByLabel("精解默认打开位置")).toBeEnabled();
  await page.getByLabel("精解默认打开位置").selectOption(explanation);
  await expect
    .poll(() => page.evaluate(() => window.desktop.query({ type: "preferences" })))
    .toMatchObject({
      resultOpen: { note, explanation },
    });
  await page.getByRole("button", { name: "返回工作台" }).click();
}

test("成果卡按独立本机偏好和每次选择，在发起窗格或侧栏精确复用引用", async () => {
  const { root, left, right } = await openResultsWorkspace();
  const paper = (pane: Locator) => pane.getByRole("tab", { name: "原始论文" });
  const close = (pane: Locator, name: string) => pane.getByRole("button", { name: `关闭 ${name}` }).click();
  await test.step("两类缺省都打开当前栏，指定第二次引用并往返", async () => {
    await resultAction(left, "跨段观察", "打开成果 2/2").click();
    await expect(resultPreview(left).getByRole("link", { name: "再次" })).toBeFocused();
    await expect(right).toHaveCount(0);
    await resultPreview(left).getByRole("link", { name: "再次" }).click();
    await expect.poll(() => markedText("reader-result-target")).toEqual(["result.", "Second finding.", "Next"]);
    await close(left, "evidence.md");
    await resultAction(left, "精解观察", "打开成果").click();
    await expect(resultPreview(left).getByRole("link", { name: "首次" })).toBeFocused();
    await expect(right).toHaveCount(0);
    await resultPreview(left).getByRole("link", { name: "首次" }).click();
    await expect(paper(left)).toHaveAttribute("aria-selected", "true");
    await close(left, "detail.md");
  });
  await resultPreferences("side", "current");
  await test.step("从左栏默认侧开笔记，返回译文，保留右栏；精解仍在当前栏打开", async () => {
    await resultAction(left, "跨段观察", "打开成果 2/2").click();
    await expect(resultPreview(right).getByRole("link", { name: "再次" })).toBeFocused();
    await expect(paper(left)).toHaveAttribute("aria-selected", "true");
    await resultPreview(right).getByRole("link", { name: "中译" }).click();
    await expect(left.getByText("第二项发现。", { exact: true })).toBeVisible();
    await expect.poll(() => markedText("reader-result-target")).toEqual(["项结果。", "第二项发现。", "下一段"]);
    await expect(resultTab(right)).toHaveText("evidence.md");
    await resultAction(left, "精解观察", "打开成果").click();
    await expect(resultPreview(left).getByRole("link", { name: "首次" })).toBeFocused();
    await expect(resultTab(right)).toHaveText("evidence.md");
    await resultPreview(left).getByRole("link", { name: "首次" }).click();
    await expect(left.getByText("Second finding.", { exact: true })).toBeVisible();
    await close(left, "detail.md");
  });
  await test.step("两侧读者各有实例，右栏显式侧开优先另一侧，已打开成果不复制或移动", async () => {
    await left.getByRole("button", { name: "更多操作" }).click();
    await page.getByRole("menuitem", { name: "在新视图中打开" }).click();
    await expect(paper(right)).toHaveAttribute("aria-selected", "true");
    await resultAction(right, "跨段观察", "侧栏打开 2/2").click();
    await expect(resultPreview(right).getByRole("link", { name: "再次" })).toBeFocused();
    await expect(paper(left)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tab", { name: "evidence.md" })).toHaveCount(1);
    await close(right, "evidence.md");
    await expect(paper(right)).toHaveAttribute("aria-selected", "true");
    await resultAction(right, "跨段观察", "当前栏打开 1/2").click();
    await expect(resultPreview(right).getByRole("link", { name: "首次" })).toBeFocused();
    await expect(paper(left)).toHaveAttribute("aria-selected", "true");
    await resultPreview(right).getByRole("link", { name: "中译" }).click();
    await expect(right.getByText("第二项发现。", { exact: true })).toBeVisible();
    await expect(left.getByText("Second finding.", { exact: true })).toBeVisible();
    await resultAction(right, "跨段观察", "侧栏打开 2/2").click();
    await expect(resultPreview(right).getByRole("link", { name: "再次" })).toBeFocused();
    await close(right, "evidence.md");
    await resultAction(right, "精解观察", "侧栏打开").click();
    await expect(resultPreview(left).getByRole("link", { name: "首次" })).toBeFocused();
    await expect(paper(right)).toHaveAttribute("aria-selected", "true");
    await resultPreview(left).getByRole("link", { name: "首次" }).click();
    await expect(paper(left)).toHaveAttribute("aria-selected", "true");
    await close(left, "detail.md");
    await resultPreferences("current", "side");
    await resultAction(right, "精解观察", "打开成果").click();
    await expect(resultPreview(left).getByRole("link", { name: "首次" })).toBeFocused();
    await resultAction(right, "跨段观察", "打开成果 2/2").click();
    await expect(resultPreview(right).getByRole("link", { name: "再次" })).toBeFocused();
    await expect(resultTab(left)).toHaveText("detail.md");
    expect(JSON.parse(await fs.readFile(path.join(sandbox, "profile", "preferences.json"), "utf8")).resultOpen).toEqual(
      {
        note: "current",
        explanation: "side",
      },
    );
    expect(JSON.parse(await fs.readFile(path.join(root, "paper30min.json"), "utf8"))).not.toHaveProperty("resultOpen");
  });
  await test.step("相交引用弹窗也能侧开，来源正文保持可用", async () => {
    await paper(left).click();
    const sentence = left.locator(`[data-sentence-id="${ids.secondSentence}"]`);
    await expect.poll(() => markedText("reader-result")).toContain("finding");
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
    await resultAction(matches, "跨段观察", "侧栏打开 2/2").click();
    await expect(matches).toHaveCount(0);
    await expect(resultPreview(right).getByRole("link", { name: "再次" })).toBeFocused();
    await expect(paper(left)).toHaveAttribute("aria-selected", "true");
  });
});

async function holdResultQuery(type: "coreResolveAnchorLink" | "readMarkdown" | "projectHead", nth = 1) {
  return desktop.evaluateHandle(
    ({ ipcMain }, { type, nth }) => {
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
        if (!state.held && request.type === type && --nth === 0) {
          state.held = true;
          await pending.promise;
        }
        return result;
      });
      return state;
    },
    { type, nth },
  );
}

async function settleResultResponses() {
  await page.evaluate(async () => {
    await window.desktop.query({ type: "preferences" });
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  });
}

test("后台刷新与成果定位同时读取同一份笔记，定位使用最新读取结果", { tag: "@good" }, async () => {
  const { left, right } = await openResultsWorkspace();
  await resultAction(left, "跨段观察", "侧栏打开 2/2").click();
  await expect(resultPreview(right).getByRole("link", { name: "再次" })).toBeFocused();
  const gate = await holdResultQuery("readMarkdown");
  try {
    await resultAction(left, "跨段观察", "侧栏打开 1/2").click();
    await expect.poll(() => gate.evaluate((state) => state.held)).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  } finally {
    await gate.evaluate((state) => state.release());
    await gate.dispose();
  }
  await expect(resultPreview(right).getByRole("link", { name: "首次" })).toBeFocused();
  await expect(resultTab(left)).toHaveText("原始论文");
});

test("笔记反向定位等待正文核对时移走源文件，不激活正文", async () => {
  const { left, right, file, root } = await openResultsWorkspace();
  await resultAction(left, "跨段观察", "侧栏打开 2/2").click();
  const link = resultPreview(right).getByRole("link", { name: "再次" });
  await expect(link).toBeFocused();
  const gate = await holdResultQuery("projectHead");
  try {
    await link.click();
    await expect.poll(() => gate.evaluate((state) => state.held)).toBe(true);
    await fs.rename(file, path.join(root, "notes", "moved.md"));
    await expect(right.getByText(/文件已被删除或移动/)).toBeVisible();
  } finally {
    await gate.evaluate((state) => state.release());
    await gate.dispose();
  }
  await expect(right.getByText(/成果内容已变化，无法确认该处引用/)).toBeVisible();
  await expect(resultTab(right)).toHaveText("evidence.md");
});

test("成果侧开在冲突草稿、移动和迟到引用中只改变已复核的目标视图", { tag: "@good" }, async () => {
  const { root, baseRevision, left, right, file, note } = await openResultsWorkspace();
  await resultAction(left, "跨段观察", "侧栏打开 2/2").click();
  await expect(resultPreview(right).getByRole("link", { name: "再次" })).toBeFocused();
  const edit = right.getByRole("button", { name: "编辑", exact: true });
  await edit.click();
  const editor = right.getByRole("textbox", { name: "Markdown 源码" });
  await editor.press("Control+Home");
  await page.keyboard.insertText("草稿\n\n");
  const external = "外部版本\n\n" + note;
  await fs.writeFile(file, external);
  await right.getByRole("button", { name: "查看双方内容" }).click();
  await expect(right.getByLabel("我的未保存内容")).toHaveValue("草稿\n\n" + note);
  await expect(right.getByLabel("当前磁盘内容")).toHaveValue(external);
  await right.getByRole("button", { name: "返回编辑器" }).click();
  await test.step("迟到定位因切换窗格作废，随后定位草稿中的第二次引用", async () => {
    const gate = await holdResultQuery("coreResolveAnchorLink");
    try {
      await resultAction(left, "跨段观察", "侧栏打开 2/2").click();
      await expect.poll(() => gate.evaluate((state) => state.held)).toBe(true);
      await editor.focus();
    } finally {
      await gate.evaluate((state) => state.release());
      await gate.dispose();
    }
    await settleResultResponses();
    await expect(editor).toBeFocused();
    await expect(edit).toHaveAttribute("aria-pressed", "true");
    await resultAction(left, "跨段观察", "侧栏打开 2/2").click();
    await expect(resultPreview(right).getByRole("link", { name: "再次" })).toBeFocused();
    await expect(resultPreview(right)).toContainText("草稿");
    expect(await fs.readFile(file, "utf8")).toBe(external);
  });
  await test.step("冲突草稿有两个视图，指定目标实例保持另一侧编辑现场", async () => {
    await right.getByRole("button", { name: "更多操作" }).click();
    await page.getByRole("menuitem", { name: "在新视图中打开" }).click();
    await expect(resultPreview(left)).toContainText("草稿");
    await edit.click();
    await editor.press("Control+End");
    await left.getByRole("tab", { name: "原始论文" }).click();
    const targetCard = resultAction(left, "跨段观察", "当前栏打开 2/2");
    await targetCard.click();
    await expect(resultPreview(left).getByRole("link", { name: "再次" })).toBeFocused();
    await expect(edit).toHaveAttribute("aria-pressed", "true");
    await expect(editor).toContainText("草稿");
    await expect(page.getByRole("tab", { name: "evidence.md" })).toHaveCount(2);
    await left.getByRole("button", { name: "查看双方内容" }).click();
    await left.getByRole("button", { name: "丢弃我的编辑" }).click();
    await page.getByRole("button", { name: "确认丢弃" }).click();
    await expect(resultPreview(left)).toContainText("外部版本");
    await expect(editor).toContainText("外部版本");
    await expect(edit).toHaveAttribute("aria-pressed", "true");
    await left.getByRole("button", { name: "关闭 evidence.md" }).click();
    await right.getByRole("button", { name: "关闭 evidence.md" }).click();
    await expect(left.getByRole("tab", { name: "原始论文" })).toHaveAttribute("aria-selected", "true");
  });
  await test.step("已读取的旧文件移动或内容改写，不打开错误位置", async () => {
    const changed = await holdResultQuery("coreResolveAnchorLink");
    try {
      await resultAction(left, "跨段观察", "侧栏打开 2/2").click();
      await expect.poll(() => changed.evaluate((state) => state.held)).toBe(true);
      await fs.writeFile(file, external.replace("[再次][原文]", "引用已删除"));
    } finally {
      await changed.evaluate((state) => state.release());
      await changed.dispose();
    }
    await expect(page.getByText(/成果内容已变化，无法确认该处引用/)).toBeVisible();
    await expect(resultTab(left)).toHaveText("原始论文");
    await expect(right).toHaveCount(0);
    await fs.writeFile(file, external);
    await page.getByRole("button", { name: "刷新工程", exact: true }).click();
    const gate = await holdResultQuery("readMarkdown", 2);
    try {
      await resultAction(left, "跨段观察", "侧栏打开 2/2").click();
      await expect.poll(() => gate.evaluate((state) => state.held)).toBe(true);
      const moved = path.join(root, "notes", "moved.md");
      await fs.rename(file, moved);
    } finally {
      await gate.evaluate((state) => state.release());
      await gate.dispose();
    }
    await expect(page.getByText(/无法打开evidence.md/)).toBeVisible();
    await expect(resultTab(left)).toHaveText("原始论文");
    await expect(right).toHaveCount(0);
    await page.getByRole("button", { name: "刷新工程", exact: true }).click();
    await expect(resultCard(left, "跨段观察")).toContainText("notes/moved.md");
    const moving = await holdResultQuery("coreResolveAnchorLink");
    try {
      await resultAction(left, "跨段观察", "侧栏打开 2/2").click();
      await expect.poll(() => moving.evaluate((state) => state.held)).toBe(true);
      await resultAction(left, "精解观察", "当前栏打开").click();
      await expect(resultPreview(left).getByRole("link", { name: "首次" })).toBeFocused();
    } finally {
      await moving.evaluate((state) => state.release());
      await moving.dispose();
    }
    await settleResultResponses();
    await expect(resultTab(left)).toHaveText("detail.md");
    await expect(right).toHaveCount(0);
    await expect(resultPreview(left).getByRole("link", { name: "首次" })).toBeFocused();
  });
  await test.step("正文发布后，迟到的旧锚点解析不打开成果", async () => {
    await left.getByRole("tab", { name: "原始论文" }).click();
    const stale = await holdResultQuery("readMarkdown", 2);
    try {
      await resultAction(left, "跨段观察", "侧栏打开 2/2").click();
      await expect.poll(() => stale.evaluate((state) => state.held)).toBe(true);
      await page.evaluate(
        async (request) => {
          const { revisionId, impact } = await window.desktop.query({ type: "coreCorrectionPreview", ...request });
          await window.desktop.invoke({
            type: "coreCorrectionPublish",
            ...request,
            revisionId,
            expectedImpact: impact,
          });
        },
        {
          root,
          baseRevision,
          corrections: [{ type: "unit-delete", unitId: ids.secondUnit, expected: "Next unit." }],
        },
      );
    } finally {
      await stale.evaluate((state) => state.release());
      await stale.dispose();
    }
    await expect(page.getByText("无法打开moved.md。正文已更新，请重新定位。", { exact: true })).toBeVisible();
    await expect(page.getByText(/正文已更新，请重新定位/)).toBeVisible();
    await expect(resultTab(left)).toHaveText("原始论文");
    await expect(right).toHaveCount(0);
  });
});
