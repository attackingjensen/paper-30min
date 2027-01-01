import { expect, test } from "@playwright/test";
import { readFile, rename, stat } from "node:fs/promises";
import path from "node:path";
import { PNG } from "pngjs";
import { randomUUID, createHash } from "node:crypto";
import {
  createProject,
  commitRevision,
  publishSourceSnapshot,
  readRevisionDocument,
  readRevisionTombstones,
} from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import { createVerification, readVerificationRecords } from "../src/main/pdf/verification";
import { mutateAnnotation } from "../src/main/annotations/commands";
import { readAnnotationStore } from "../src/main/annotations/store";
import {
  commitTranslationUnit,
  readTranslationProjection,
  translationSentenceDigests,
} from "../src/main/translation/store";
import { buildReaderProjection } from "../src/shared/reader/projection";
import { readerProjectionUnits } from "../src/shared/reader/translation-view";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";
import {
  choose,
  desktop,
  fixture,
  launch,
  page,
  readManifest,
  registerDesktopFixture,
  sandbox,
} from "./desktop-fixture";
import { messageText, model, publish, type Reply, type Request } from "./agent-fixture";
import { openCorrection } from "./reader-actions";

registerDesktopFixture();
const button = (name: string) => page.getByRole("button", { name, exact: true });
const approval = () => page.getByRole("region", { name: "确认本次操作" });
const intent = () => page.getByLabel("本轮操作");
const cards = () => page.locator('[data-tool="propose_correction"]');
const dialog = () => page.getByRole("dialog", { name: /修正原文/ });
const current = async (root: string) => (await readManifest(root)).paper.currentRevision as string;
const propose = (edit: object, evidenceIds?: string[]) => ({ tool: "propose_correction", args: { edit, evidenceIds } });
const textEdit = { type: "unit-text", unitId: ids.secondUnit, start: 0, expected: "Next", text: "Final" };
const mergeEdit = { type: "unit-merge", unitIds: [ids.unit, ids.secondUnit] };
const name = "原文修正授权";
async function setup() {
  const { root, manifest } = await createProject({ parent: sandbox, name });
  const source = await snapshotLocalPdf({ root, source: fixture });
  if (!source.ok) throw new Error(source.diagnostic.code);
  const tree = testSelectionTree(manifest.paper.id);
  tree.atoms = {};
  tree.sentences[ids.sentence].content = [{ kind: "text", text: "First unit. " }];
  tree.units[ids.unit].sourceAliases = ["page-1/b0"];
  tree.units[ids.secondUnit].sourceAliases = ["page-1/b1"];
  const revisionId = await publish(root, source.snapshot.sourceSnapshotId, tree);
  const unitId = ids.secondUnit,
    sentenceId = ids.thirdSentence;
  const anchor = { kind: "sentence" as const, unitId, sentenceId };
  await mutateAnnotation(root, revisionId, {
    action: "create",
    kind: "highlight",
    comment: "",
    selection: { baseRevision: revisionId, originalAnchors: [anchor], view: { kind: "source" } },
  });
  await createVerification({ root, expectedRevisionId: revisionId, anchor, actor: { kind: "user", confirmed: true } });
  const original = readerProjectionUnits(buildReaderProjection(tree)).find((entry) => entry.unitId === unitId)!;
  const sentences = [{ sentenceId, content: [{ kind: "text" as const, text: "下一段。" }] }];
  await commitTranslationUnit({
    root,
    baseRevision: revisionId,
    language: "zh",
    generator: { provider: "controlled", model: "controlled-translate", promptVersion: 1, schemaVersion: 1 },
    unit: { unitId, sentences },
    digests: translationSentenceDigests(tree, original, sentences),
  });
  await releaseProjectWriter(root);
  await choose(root);
  await button("打开工程文件夹").click();
  await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", revisionId);
  return { root, revisionId, tree, sourcePath: path.join(root, source.snapshot.path, "paper.pdf") };
}
async function select(whole = false) {
  const target = page.locator(`.full-reader [data-sentence-id="${ids.thirdSentence}"] [data-start="0"]`);
  await target.evaluate(
    (element, { first, whole }) => {
      const end = element.firstChild!;
      const start = whole
        ? document.querySelector(`.full-reader [data-sentence-id="${first}"] [data-start="0"]`)!.firstChild!
        : end;
      window.getSelection()!.setBaseAndExtent(start, 0, end, whole ? end.textContent!.length : 4);
    },
    { first: ids.sentence, whole },
  );
  await page.getByRole("toolbar", { name: "选区操作" }).getByRole("button", { name: "提问" }).click();
  await expect(intent()).toHaveValue("discussion");
  await expect(button("预览选区")).toHaveCount(1);
}
async function send(mode = "correction", whole = false) {
  await select(whole);
  await intent().selectOption(mode);
  const composer = page.getByLabel("Agent 消息");
  await composer.fill((await composer.inputValue()) + (whole ? "合并段落" : "修改选中原文"));
  await expect(intent()).toHaveValue(mode);
  await button("发送消息").click();
}
async function finish(requests: Request[], count: number) {
  await expect.poll(() => requests.length, { timeout: 30000 }).toBe(count);
  await expect(button("停止回复")).toHaveCount(0, { timeout: 30000 });
  expect(requests).toHaveLength(count);
}
async function reopen() {
  await desktop.close();
  await launch();
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.locator(".full-reader")).toBeVisible();
}
async function confirm() {
  const checks = dialog().getByRole("checkbox");
  await expect(checks).toHaveCount(4);
  await expect(dialog()).toContainText("高亮与批注 1 条");
  await expect(dialog()).toContainText("译文 1 句");
  await expect(dialog()).toContainText("核验记录 1 条");
  for (const check of await checks.all()) {
    await expect(button("确认发布")).toBeDisabled();
    await check.check();
  }
  await button("确认发布").click();
  await expect(dialog()).toContainText("已发布", { timeout: 30000 });
  await button("关闭弹窗").click();
}

test("Agent 修正默认讨论与越权无后续请求，拒绝、停止不会创建候选", async () => {
  test.setTimeout(90000);
  const { requests, close } = await model([
    { tool: "propose_correction", args: {} },
    propose({ ...textEdit, expected: "Next unit." }),
    propose(textEdit),
    propose(textEdit),
    propose(textEdit),
  ]);
  try {
    const { root, revisionId } = await setup();
    await send("discussion");
    await finish(requests, 1);
    expect(requests[0].tools.map((t) => t.function.name)).not.toContain("propose_correction");
    await expect(cards().last()).toContainText("未提交");
    await send();
    await finish(requests, 2);
    await expect(cards().last()).toContainText("摘录");
    await send("source-correction");
    await finish(requests, 3);
    await expect(cards().last()).toContainText("证据");
    await send();
    await expect(approval()).toContainText("Final unit.");
    await button("拒绝并停止").click();
    await finish(requests, 4);
    await send();
    await expect(approval()).toContainText("Next unit.");
    await button("停止回复").click();
    await finish(requests, 5);
    expect(await current(root)).toBe(revisionId);
    await expect(stat(path.join(root, ".paper30min", "corrections"))).rejects.toMatchObject({ code: "ENOENT" });
    await reopen();
    await expect(cards().first()).toContainText("未提交");
    await expect(cards().nth(3)).toContainText("读者已拒绝");
    await expect(cards().nth(4)).toContainText("任务已停止");
    expect(requests).toHaveLength(5);
  } finally {
    close();
  }
});

test("Agent 修正只提供本轮工具，模型越权请求不执行也不续问", async () => {
  test.setTimeout(90000);
  const tools = ["verify_source_pdf", "write", "edit", "bash"];
  const { requests, close } = await model(tools.map((tool) => ({ tool, args: {} })));
  try {
    const { root, revisionId } = await setup();
    for (const [i, name] of tools.entries()) {
      await send();
      await finish(requests, i + 1);
      const offered = requests[i].tools.map((item) => item.function.name);
      expect(offered).toContain("propose_correction");
      expect(offered).not.toContain(name);
      await expect(page.locator(`[data-tool="${name}"]`).last()).toHaveAttribute("data-status", "error");
    }
    expect(await current(root)).toBe(revisionId);
    await expect(stat(path.join(root, ".paper30min", "corrections"))).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    close();
  }
});

test("Agent 对照 PDF 提交文字候选，重开后逐项确认才迁移关联和发布", async () => {
  test.setTimeout(90000);
  const replies: Reply[] = [
    { tool: "read_source_pdf", args: { page: 1 } },
    (request) => {
      const result = request.messages.findLast((message) => message.role === "tool")!;
      const receipt = JSON.parse(messageText(result).split("\n")[0]).evidence;
      return propose(textEdit, [receipt.evidenceId]);
    },
  ];
  const { requests, close } = await model(replies);
  try {
    const { root, revisionId, tree, sourcePath } = await setup();
    const source = await readFile(sourcePath);
    await send("source-correction");
    await expect(approval()).toContainText("Final unit.", { timeout: 30000 });
    expect(requests[0].tools.map((t) => t.function.name)).toContain("propose_correction");
    expect(messageText(requests[0].messages.findLast((m) => m.role === "user")!)).toContain('"expected":"Next"');
    await button("仅允许这一次").click();
    await finish(requests, 2);
    await expect(cards().last()).toContainText("待确认");
    expect(await current(root)).toBe(revisionId);
    await reopen();
    await button("查看修正").click();
    await expect(dialog()).toContainText("PDF 第 1 页");
    await expect(dialog()).toContainText("Final unit.");
    await confirm();
    const published = await current(root);
    expect(published).not.toBe(revisionId);
    await expect(page.locator(".full-reader")).toContainText("Final unit.");
    expect((await readRevisionDocument(root, published, "document")).sentences[ids.thirdSentence].content).toEqual([
      { kind: "text", text: "Final unit." },
    ]);
    expect(await readRevisionDocument(root, published, "source-base")).toEqual(tree);
    expect(await readRevisionDocument(root, revisionId, "document")).toEqual(tree);
    expect((await readAnnotationStore(root, published)).sidecar.records[0].staleReason).toBeTruthy();
    expect((await readVerificationRecords(root, published))[0].coverage[0].validity).not.toBe("verified");
    expect((await readTranslationProjection(root, published, "zh")).units[0].sentences[0].status).not.toBe("ready");
    expect(await readFile(sourcePath)).toEqual(source);
    await reopen();
    await expect(cards().last()).toContainText(published);
    expect(requests).toHaveLength(2);
  } finally {
    close();
  }
});

test("Agent 结构候选独立拒绝和合并，其他候选随正文推进失效", async () => {
  test.setTimeout(90000);
  const { requests, close } = await model([propose(mergeEdit), propose(textEdit), propose(mergeEdit)]);
  try {
    const { root, revisionId } = await setup();
    for (const [index, whole] of [true, false, true].entries()) {
      await send("correction", whole);
      await expect(approval()).toBeVisible({ timeout: 30000 });
      await button("仅允许这一次").click();
      await finish(requests, index + 1);
    }
    await button("查看修正").first().click();
    await button("拒绝候选").click();
    await expect(dialog()).toContainText("已拒绝");
    await button("关闭弹窗").click();
    expect(await current(root)).toBe(revisionId);
    await button("查看修正").last().click();
    await expect(dialog()).toContainText("合并相邻段落");
    await confirm();
    const published = await current(root);
    const tree = await readRevisionDocument(root, published, "document");
    expect(tree.blocks).toHaveLength(1);
    expect(
      (await readRevisionTombstones(root, published))
        .filter((item) => item.reason === "merged")
        .map((item) => item.nodeId),
    ).toEqual(expect.arrayContaining([ids.unit, ids.secondUnit]));
    expect((await readAnnotationStore(root, published)).sidecar.records[0].staleReason).toBe("removed");
    await reopen();
    await expect(cards().first()).toContainText("已拒绝");
    await expect(cards().last()).toContainText(published);
    await button("查看修正").nth(1).click();
    await expect(dialog()).toContainText("版本失效");
    await expect(button("确认发布")).toHaveCount(0);
    expect(requests).toHaveLength(3);
  } finally {
    close();
  }
});

test("Agent 手工草稿和修正候选分开保存，独立发布使旧候选失效，分支不继承授权", async () => {
  test.setTimeout(90000);
  const { requests, close } = await model([propose(textEdit), propose(textEdit)]);
  try {
    const { root, revisionId } = await setup();
    await send();
    await expect(approval()).toContainText("Next unit.", { timeout: 30000 });
    await button("仅允许这一次").click();
    await finish(requests, 1);
    await openCorrection(page, ids.secondUnit);
    const editor = page.locator(".correction-host .correction-text");
    await editor.fill("Manual unit.");
    await button("查看修正").click();
    await expect(dialog()).toContainText("Final unit.");
    await button("稍后处理").click();
    await expect(editor).toHaveValue("Manual unit.");
    await button("预览修正").click();
    await button("确认发布").click();
    await expect(page.locator(".full-reader")).toContainText("Manual unit.");
    await expect(cards().last()).toContainText("版本失效");
    const published = await current(root);
    expect(published).not.toBe(revisionId);
    await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", published);
    const session = page.getByLabel("会话", { exact: true });
    const id = await session.inputValue();
    await select();
    await intent().selectOption("correction");
    await button("从此消息分支").last().click();
    await expect(session).not.toHaveValue(id);
    await expect(intent()).toHaveCount(0);
    await expect(cards().first()).toContainText("版本失效");
    await expect(cards()).toHaveCount(1);
    await session.selectOption(id);
    await expect(intent()).toHaveValue("discussion");
    await button("发送消息").click();
    await finish(requests, 2);
    expect(requests[1].tools.map((tool) => tool.function.name)).not.toContain("propose_correction");
    await reopen();
    await page.getByLabel("会话", { exact: true }).selectOption(id);
    await expect(cards().first()).toContainText("版本失效");
    await button("查看修正").first().click();
    await expect(dialog()).toContainText("Final unit.");
    await expect(button("确认发布")).toHaveCount(0);
    expect(await current(root)).toBe(published);
  } finally {
    close();
  }
});

test("Agent 图片候选展示真实原图与替换图，发布仅改当前版本", () => reviewImage(false));
test("Agent 通过 PDF 原页核对图片，解析来源的原件失效后阻止发布", () => reviewImage(true));

async function reviewImage(verify: boolean) {
  test.setTimeout(90000);
  const blockId = randomUUID();
  function png(width: number) {
    const bytes = PNG.sync.write(new PNG({ width, height: 12 }));
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    return { bytes, asset: { sha256, path: `assets/${sha256}.png`, mime: "image/png" } };
  }
  const before = png(48),
    after = png(96);
  const edit = { type: "figure-asset", blockId, sha256: after.asset.sha256 };
  const { requests, close } = await model(
    verify
      ? [
          { tool: "read_source_pdf", args: { page: 1 } },
          (request) => {
            const result = request.messages.findLast((message) => message.role === "tool")!;
            const receipt = JSON.parse(messageText(result).split("\n")[0]).evidence;
            return propose(edit, [receipt.evidenceId]);
          },
        ]
      : [propose(edit)],
  );
  try {
    const { root, manifest } = await createProject({ parent: sandbox, name });
    const source = await snapshotLocalPdf({ root, source: fixture });
    if (!source.ok) throw new Error(source.diagnostic.code);
    const tree = testSelectionTree(manifest.paper.id);
    const snapshot = verify
      ? await publishSourceSnapshot({
          root,
          files: { "result.jsonl": Buffer.from("{}\n") },
          metadata: { kind: "pdf-parse", parentSourceSnapshotId: source.snapshot.sourceSnapshotId },
        })
      : source.snapshot;
    const figure = {
      kind: "figure" as const,
      id: blockId,
      sectionId: ids.section,
      captionUnitId: null,
      sourceAliases: ["page-1/b2"],
    };
    tree.blocks.push({ ...figure, asset: before.asset });
    const baseline = structuredClone(tree);
    baseline.blocks[2] = { ...figure, asset: after.asset };
    const { revisionId } = await commitRevision({
      root,
      baseRevision: null,
      sourceSnapshotId: snapshot.sourceSnapshotId,
      files: {
        "document.json": Buffer.from(JSON.stringify(tree)),
        "source-base.json": Buffer.from(JSON.stringify(baseline)),
        "tombstones.json": Buffer.from("[]"),
        "changeset.json": Buffer.from('{"baseRevision":null}'),
        [before.asset.path]: { bytes: before.bytes, mime: "image/png" },
        [after.asset.path]: { bytes: after.bytes, mime: "image/png" },
      },
    });
    await releaseProjectWriter(root);
    await choose(root);
    await button("打开工程文件夹").click();
    const image = page.locator(".reader-figure img");
    await image.evaluate((node) => {
      const range = document.createRange();
      range.selectNode(node);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
    });
    await page.getByRole("toolbar", { name: "选区操作" }).getByRole("button", { name: "提问" }).click();
    await intent().selectOption(verify ? "source-correction" : "correction");
    const composer = page.getByLabel("Agent 消息");
    await composer.fill((await composer.inputValue()) + "恢复原图");
    await button("发送消息").click();
    await expect(approval()).toContainText(after.asset.sha256, { timeout: 30000 });
    await button("仅允许这一次").click();
    await finish(requests, verify ? 2 : 1);
    expect(JSON.stringify(requests)).not.toContain(after.bytes.toString("base64"));
    await button("查看修正").click();
    await expect
      .poll(() =>
        dialog()
          .locator("img")
          .evaluateAll((images) => images.map((node) => (node as HTMLImageElement).naturalWidth)),
      )
      .toEqual([48, 96]);
    expect(await current(root)).toBe(revisionId);
    if (verify) {
      await expect(dialog()).toContainText("PDF 第 1 页");
      const pdf = path.join(root, source.snapshot.path, "paper.pdf");
      const aside = path.join(sandbox, "original.pdf");
      await rename(pdf, aside);
      try {
        await button("重新核对").click();
        await expect(dialog()).toContainText("版本失效");
        await expect(button("确认发布")).toHaveCount(0);
        expect(await current(root)).toBe(revisionId);
      } finally {
        await rename(aside, pdf);
      }
      await button("重新核对").click();
    }
    await dialog().getByRole("checkbox").check();
    await button("确认发布").click();
    await expect(dialog()).toContainText("已发布");
    const published = await current(root);
    expect((await readRevisionDocument(root, published, "document")).blocks[2]).toMatchObject({ asset: after.asset });
    expect((await readRevisionDocument(root, revisionId, "document")).blocks[2]).toMatchObject({ asset: before.asset });
    expect(await readRevisionDocument(root, published, "source-base")).toEqual(baseline);
  } finally {
    close();
  }
}
