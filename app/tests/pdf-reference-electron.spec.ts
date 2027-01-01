import { expect, test, type Locator } from "@playwright/test";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import type { ParsingSettings } from "../src/shared/parsing";
import {
  choose,
  desktop,
  expectPdfRendered,
  fixture,
  launch,
  page,
  registerDesktopFixture,
  sandbox,
} from "./desktop-fixture";
import { selectionIds, testSelectionTree } from "./fixtures/document-selection";
import { importTranslationService } from "./fixtures/translation-server";

const pinned = "2401.01234v2";
const pdfRequest = `GET /pdf/${pinned}`;
const priorEndpoint = process.env.PAPER30MIN_ARXIV_BASE_URL;
let endpoint: string;
let server: Server;
let requests: string[];
let response: "pdf" | "wrong-version" | "hold" | "offline" | "oversize";
let interrupted: boolean;

test.beforeEach(async () => {
  response = "pdf";
  interrupted = false;
  requests = [];
  const pdf = await fs.readFile(fixture);
  server = createServer((req, res) => {
    req.resume();
    const request = `${req.method} ${req.url}`;
    requests.push(request);
    if (response === "offline") return res.destroy();
    if (request !== pdfRequest) return res.writeHead(404).end();
    if (response === "wrong-version") return res.writeHead(302, { location: "/pdf/2401.01234v3" }).end();
    if (response === "oversize") return res.writeHead(200, { "content-length": 100 * 1024 * 1024 + 1 }).end();
    res.writeHead(200, { "content-type": "application/pdf" });
    if (response === "hold") {
      res.once("close", () => {
        interrupted = true;
      });
      res.write(pdf.subarray(0, 20));
    } else res.end(pdf);
  });
  const listening = Promise.withResolvers<void>();
  server.once("error", listening.reject);
  server.listen(0, "127.0.0.1", listening.resolve);
  await listening.promise;
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("受控服务未启动");
  endpoint = `http://127.0.0.1:${address.port}`;
  process.env.PAPER30MIN_ARXIV_BASE_URL = endpoint;
});
registerDesktopFixture();
test.afterEach(async () => {
  if (priorEndpoint === undefined) delete process.env.PAPER30MIN_ARXIV_BASE_URL;
  else process.env.PAPER30MIN_ARXIV_BASE_URL = priorEndpoint;
  server.closeAllConnections();
  const closed = Promise.withResolvers<void>();
  server.close(() => closed.resolve());
  await closed.promise;
});

const pane = (side: "左" | "右") => page.getByRole("region", { name: `${side}侧窗格` });
const reader = () => pane("左").locator(".full-reader");
const identity = () => pane("右").getByLabel("PDF 对照身份");
const button = (name: string) => page.getByRole("button", { name, exact: true });

async function action(name: string, target: Locator = pane("左")) {
  await target.getByRole("button", { name: "更多操作", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function open(root: string) {
  await choose(root);
  await button("打开工程文件夹").click();
  await expect(reader()).toContainText("Next unit.");
}

async function sourceHashes(root: string) {
  const sources = path.join(root, "sources");
  const result: Record<string, string> = {};
  for (const file of await fs.readdir(sources, { recursive: true })) {
    const full = path.join(sources, file);
    if ((await fs.stat(full)).isFile())
      result[file] = createHash("sha256")
        .update(await fs.readFile(full))
        .digest("hex");
  }
  return result;
}

async function project(kind: "pdf" | "html") {
  const { root, manifest } = await createProject({ parent: sandbox, name: "对照工程" });
  let original: string | undefined;
  let source;
  if (kind === "pdf") {
    const saved = await snapshotLocalPdf({ root, source: fixture });
    if (!saved.ok) throw new Error(saved.diagnostic.code);
    original = path.join(root, saved.snapshot.path, "paper.pdf");
    source = await publishSourceSnapshot({
      root,
      files: { "document.md": Buffer.from("Next unit.") },
      metadata: { kind: "pdf-parse", parentSourceSnapshotId: saved.snapshot.sourceSnapshotId, pageCount: 2 },
    });
  } else {
    source = await publishSourceSnapshot({
      root,
      files: { "paper.html": Buffer.from("<article>Next unit.</article>") },
      metadata: { kind: "arxiv", baseId: "2401.01234", version: 2, canonicalId: pinned },
    });
  }
  const tree = testSelectionTree(manifest.paper.id);
  tree.sentences[selectionIds.thirdSentence].content = [{ kind: "text", text: "Next unit. ".repeat(470) }];
  const document = Buffer.from(JSON.stringify(tree));
  const { revisionId } = await commitRevision({
    root,
    baseRevision: null,
    sourceSnapshotId: source.sourceSnapshotId,
    files: {
      "document.json": document,
      "source-base.json": document,
      "changeset.json": Buffer.from('{"baseRevision":null}'),
      "tombstones.json": Buffer.from("[]"),
    },
  });
  await releaseProjectWriter(root);
  const before = await sourceHashes(root);
  await page.evaluate(async (endpoint) => {
    const settings = await window.desktop.parsing<ParsingSettings>({ type: "settings" });
    await window.desktop.parsing({ type: "saveSettings", settings: { ...settings, endpoint }, apiKey: "controlled" });
  }, endpoint + "/jobs");
  await open(root);
  await expect(reader()).toHaveAttribute("data-revision-id", revisionId);
  expect(requests).toEqual([]);
  return {
    root,
    original,
    async evidence(this: void, expectedRequests: string[]) {
      const after = await sourceHashes(root);
      const state = await page.evaluate(
        async ({ root, revisionId }) => ({
          current: (await window.desktop.query({ type: "coreOpen", root })).currentRevision?.revisionId,
          tasks: await window.desktop.query({ type: "corePdfTasks", root }),
          verification: await window.desktop.query({ type: "corePdfReadVerification", root, revisionId }),
        }),
        { root, revisionId },
      );
      const uploads = requests.filter((item) => item.startsWith("POST "));
      await test.info().attach("pdf-reference.json", {
        body: JSON.stringify({
          formatVersion: manifest.formatVersion,
          revisionId,
          before,
          after,
          requests,
          uploads,
          ...state,
        }),
        contentType: "application/json",
      });
      expect(after).toEqual(before);
      expect(state).toEqual({ current: revisionId, tasks: [], verification: [] });
      expect(requests).toEqual(expectedRequests);
      expect(uploads).toEqual([]);
      await expect(reader()).toHaveAttribute("data-revision-id", revisionId);
    },
  };
}

test("同源对照保留正文选区与滚动锚点，重复打开复用侧栏实例", async () => {
  const { evidence } = await project("pdf");
  const unit = reader().locator(`[data-unit-id="${selectionIds.secondUnit}"]`).first();
  await unit.evaluate((element) => {
    const main = element.closest("main")!;
    main.scrollTop +=
      element.getBoundingClientRect().top - main.querySelector(".toolbar")!.getBoundingClientRect().bottom + 4;
    const text = element.querySelector("[data-start]")!.firstChild!;
    window.getSelection()!.setBaseAndExtent(text, 0, text, 4);
  });
  const offset = () =>
    unit.evaluate(
      (element) =>
        element.getBoundingClientRect().top -
        element.closest("main")!.querySelector(".toolbar")!.getBoundingClientRect().bottom,
    );
  const initial = await offset();
  await expect(page.getByRole("toolbar", { name: "选区操作" })).toBeVisible();
  await action("在侧边对照 PDF");
  await expectPdfRendered();
  await expect(identity()).toContainText("同源 PDF · 配对左侧第 1 个页签「原始论文」");
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("Next");
  await expect.poll(async () => Math.abs((await offset()) - initial)).toBeLessThan(3);
  await button("PDF 下一页").click();
  const tools = pane("右").getByRole("group", { name: "PDF 阅读工具" });
  await expect(tools).toContainText("2 / 2");
  await action("在侧边对照 PDF");
  await expect(page.getByText("正在准备对照 PDF…")).toBeHidden();
  await expect(tools).toContainText("2 / 2");
  await expect(page.getByRole("tab")).toHaveCount(2);
  await evidence([]);
});

test("纯 HTML 只在主动对照时下载固定版一次，断网重启后重开与再次对照均不请求", async () => {
  const { root, evidence } = await project("html");
  await action("在侧边对照 PDF");
  await expectPdfRendered();
  await expect(identity()).toContainText(`arXiv ${pinned}`);
  expect(requests).toEqual([pdfRequest]);
  response = "offline";
  await desktop.close();
  await launch();
  await open(root);
  await expectPdfRendered();
  await expect(identity()).toContainText(`arXiv ${pinned}`);
  await button(`关闭 arXiv ${pinned}`).click();
  await expect(pane("右")).toHaveCount(0);
  await action("在侧边对照 PDF");
  await expectPdfRendered();
  await evidence([pdfRequest]);
});

test("自选 PDF 只配对发起的译文副本，移走本地文件仍可离线重开，返回不选错原文", async () => {
  const { root, evidence } = await project("html");
  const model = await importTranslationService(page, root);
  try {
    await action("在新视图中打开");
    const second = pane("右");
    model.release();
    await second.getByRole("button", { name: "中文", exact: true }).click();
    await expect(second.locator(".full-reader")).toContainText("译文：Next unit.", { timeout: 30000 });
    const selected = path.join(sandbox, "会议版.pdf");
    await fs.copyFile(fixture, selected);
    await choose(selected);
    await action("自选 PDF 对照", second);
    await expectPdfRendered();
    await expect(pane("左").getByLabel("PDF 对照身份")).toContainText("自选 PDF · 会议版.pdf · 配对右侧第 1 个页签");
    await expect(second.locator(".full-reader")).toHaveAttribute("data-language-view", "zh");
    await button("返回正文").click();
    await expect(second.getByRole("main")).toBeFocused();
    await fs.rename(selected, selected + ".moved");
    await desktop.close();
    await launch();
    await choose(root);
    await button("打开工程文件夹").click();
    await expectPdfRendered();
    await expect(pane("左").getByLabel("PDF 对照身份")).toContainText("自选 PDF · 会议版.pdf");
    await pane("左").getByRole("tab", { name: "原始论文" }).click();
    await expect(reader()).toHaveAttribute("data-language-view", "source");
    await expect(pane("右").locator(".full-reader")).toHaveAttribute("data-language-view", "zh");
    await evidence([]);
  } finally {
    await model.close();
  }
});

test("下载可取消且逐跳拒绝混版，错误不替换正文", async () => {
  const { evidence } = await project("html");
  response = "hold";
  await action("在侧边对照 PDF");
  await expect.poll(() => requests).toEqual([pdfRequest]);
  await button("取消下载").click();
  await expect(page.getByRole("alert")).toContainText("已取消");
  await expect.poll(() => interrupted).toBe(true);
  response = "wrong-version";
  await action("在侧边对照 PDF");
  await expect(page.getByRole("alert")).toContainText("固定版本不符");
  response = "oversize";
  await action("在侧边对照 PDF");
  await expect(page.getByRole("alert")).toContainText("超过 100 MiB");
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(reader()).toContainText("Next unit.");
  await evidence([pdfRequest, pdfRequest, pdfRequest]);
});

test("原件缺失或被替换时提示错误，自选损坏文件也不替换原件", async () => {
  const { original, evidence } = await project("pdf");
  if (!original) throw new Error("缺少测试 PDF");
  const bytes = await fs.readFile(original);
  await fs.unlink(original);
  await action("在侧边对照 PDF");
  await expect(page.getByRole("alert")).toContainText("找不到原始 PDF");
  await fs.writeFile(original, "%PDF-1.4\nbroken");
  await action("在侧边对照 PDF");
  await expect(page.getByRole("alert")).toContainText("摘要不符");
  await choose(original);
  await action("自选 PDF 对照");
  await expect(page.getByRole("alert")).toContainText("损坏");
  await expect(reader()).toContainText("Next unit.");
  await expect(page.getByRole("tab")).toHaveCount(1);
  expect(await fs.readFile(original, "utf8")).toBe("%PDF-1.4\nbroken");
  await fs.writeFile(original, bytes);
  await evidence([]);
});
