import { openCorrection, readerAction } from "./reader-actions";
// 真实 Electron 高层回归（SPEC-pdf-import Testing Strategy／s08.8）：
// 端点经本机解析设置映射到受控百度服务，不访问真实云端。
import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type {
  PdfImportCommandResult,
  PdfReparseCommandResult,
  PdfSourceSnapshotRecord,
  ProjectCommand,
  ProjectCoreSnapshot,
  ProjectQuery,
  PdfUploadConfirmation,
  ProjectRevisionContext,
  ProjectRevisionRecord,
} from "../src/shared/contracts";
import type { PdfParseTaskRecord } from "../src/shared/parsing";
import { withProjectWriteLock } from "../src/main/project-writer";
import type { DocumentTree } from "../src/shared/document/tree";
import { projectSentenceText } from "../src/shared/document/anchor";
import type { VerificationRecord } from "../src/shared/verification";
import { importTranslationService } from "./fixtures/translation-server";

const SAMPLE = path.resolve("tests/fixtures/sample_paper.pdf");
const TOKEN = "test-baidu-token-never-persist";

let sandbox: string;
let desktop: ElectronApplication;
let desktopProcess: ReturnType<ElectronApplication["process"]>;
let page: Page;
let errors: string[];
let remotePageRequests: string[];
let server: Server | null = null;
let holdQueries = false;
const heldQueries: Array<() => void> = [];
let endpoint = "";
let counts: { posts: number; queries: number; downloads: number };
let results: Array<() => Buffer>;
let failReceipt = false;
let failRemote = false;
let holdDownloads = false;
const heldDownloads: Array<() => void> = [];

function block(id: number, content: string) {
  return {
    block_label: "text",
    block_content: content,
    block_bbox: [10 * (id + 1), 20, 100 + 10 * id, 60],
    block_id: id,
    block_order: id,
    group_id: id,
  };
}

function vendorPage(blocks: ReturnType<typeof block>[], markdown?: Record<string, unknown>) {
  return {
    prunedResult: {
      width: 1191,
      height: 1684,
      model_settings: { use_doc_preprocessor: false, merge_layout_blocks: true },
      parsing_res_list: blocks,
    },
    ...(markdown === undefined ? {} : { markdown }),
  };
}

function parseResponse(
  secondPageText: string,
  extra: {
    images?: Record<string, string>;
    pageCount?: number;
    pages?: Array<ReturnType<typeof vendorPage>>;
  } = {},
): Buffer {
  const pages = extra.pages ?? [
    vendorPage([block(0, "First page paragraph"), block(1, "Figure 1: caption")]),
    vendorPage([block(0, secondPageText)]),
  ];
  if (extra.images && pages[0]) pages[0] = vendorPage(pages[0].prunedResult.parsing_res_list, { images: extra.images });
  const row = {
    result: {
      dataInfo: {
        type: "pdf",
        numPages: extra.pageCount ?? pages.length,
        pages: pages.map((entry) => ({
          width: entry.prunedResult.width,
          height: entry.prunedResult.height,
        })),
      },
      layoutParsingResults: pages,
    },
  };
  return Buffer.from(JSON.stringify(row) + "\n");
}

async function drain(request: IncomingMessage) {
  for await (const _chunk of request) {
    // Consume controlled multipart fixtures before sending the receipt.
  }
}

async function startServer() {
  counts = { posts: 0, queries: 0, downloads: 0 };
  results = [() => parseResponse("Second page text")];
  failReceipt = false;
  failRemote = false;
  holdQueries = false;
  heldQueries.length = 0;
  holdDownloads = false;
  heldDownloads.length = 0;
  server = createServer((request: IncomingMessage, response: ServerResponse) => {
    void (async () => {
      if (request.method === "POST") {
        await drain(request);
        const index = counts.posts;
        counts.posts += 1;
        if (index >= results.length) {
          response.writeHead(500).end();
          return;
        }
        if (failReceipt) {
          response.end(JSON.stringify({ code: 0, data: {} }));
          return;
        }
        response.end(JSON.stringify({ code: 0, data: { jobId: `job-electron-${index}` } }));
        return;
      }
      const query = /^\/jobs\/(job-electron-\d+)$/.exec(request.url ?? "");
      if (query) {
        counts.queries += 1;
        if (failRemote) {
          response.end(JSON.stringify({ code: 0, data: { state: "failed" } }));
          return;
        }
        if (holdQueries) await new Promise<void>((resolve) => heldQueries.push(resolve));
        response.end(
          JSON.stringify({
            code: 0,
            data: { state: "done", resultUrl: { jsonUrl: `${endpoint}/result/${query[1]}` } },
          }),
        );
        return;
      }
      const download = /^\/jobs\/result\/(job-electron-\d+)$/.exec(request.url ?? "");
      if (download) {
        counts.downloads += 1;
        if (holdDownloads) await new Promise<void>((resolve) => heldDownloads.push(resolve));
        response.end(results[Number(download[1].slice("job-electron-".length))]());
        return;
      }
      response.writeHead(404).end();
    })().catch(() => response.destroy());
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const address = server!.address() as AddressInfo;
  endpoint = `http://127.0.0.1:${address.port}/jobs`;
}

async function stopServer() {
  if (!server) return;
  const closing = server;
  server = null;
  closing.closeAllConnections();
  await new Promise<void>((resolve, reject) => closing.close((error) => (error ? reject(error) : resolve())));
}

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
    if (/^https?:/i.test(url)) remotePageRequests.push(url);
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

/** 经真实 will-quit → shutdown → worker 落定 → 进程退出路径关闭应用（非强杀）。 */
async function quitDesktop() {
  await desktop.evaluate(({ app: electronApp, dialog }) => {
    dialog.showMessageBoxSync = () => 1;
    electronApp.quit();
  });
  await new Promise<void>((resolve) => {
    if (desktopProcess.exitCode !== null || desktopProcess.signalCode !== null) resolve();
    else desktopProcess.once("exit", () => resolve());
  });
}

/** 本机解析设置经生产 parsing:command 通道保存；Token 加密留在主进程。 */
async function saveParsingSettings() {
  await page.evaluate(async (value) => {
    const settings = await window.desktop.parsing<{ endpoint: string; model: string; hasKey: boolean }>({
      type: "settings",
    });
    await window.desktop.parsing({
      type: "saveSettings",
      settings: { ...settings, endpoint: value },
      apiKey: "test-baidu-token-never-persist",
    });
  }, endpoint);
}

function invoke<T>(command: ProjectCommand): Promise<T> {
  return page.evaluate((c) => window.desktop.invoke(c), command) as Promise<T>;
}

function query<T>(request: ProjectQuery): Promise<T> {
  return page.evaluate((q) => window.desktop.query(q), request) as Promise<T>;
}

let operationSeq = 0;
const nextOperation = () => `pdf-op-${++operationSeq}`;

async function createCoreProject(name: string): Promise<string> {
  const created = await invoke<{ root: string }>({ type: "coreCreate", parent: sandbox, name });
  return created.root;
}

async function snapshotPdf(root: string): Promise<PdfSourceSnapshotRecord> {
  const result = await invoke<{ ok: true; snapshot: PdfSourceSnapshotRecord }>({
    type: "corePdfSnapshot",
    root,
    source: SAMPLE,
  });
  expect(result.ok).toBe(true);
  return result.snapshot;
}

/** 发起导入并等待 renderer 确认对话框出现；返回导入 Promise 与操作身份。 */
function startImport(root: string, sourceSnapshotId: string) {
  const operationId = nextOperation();
  const run = invoke<PdfImportCommandResult>({
    type: "corePdfImport",
    root,
    sourceSnapshotId,
    operationId,
  });
  return { operationId, run };
}

const confirmDialog = () => page.getByRole("dialog", { name: "确认上传 PDF 到云端解析" });

/** 捕获 worker 经生产通道发来的确认请求（含 confirmationId）：在主进程侧旁路
 * 记录 webContents.send 的原始 payload，生产转发路径不变。 */
async function captureConfirmations(): Promise<void> {
  await desktop.evaluate(({ BrowserWindow }) => {
    const captured: PdfUploadConfirmation[] = [];
    (globalThis as unknown as { __pdfConfirms: PdfUploadConfirmation[] }).__pdfConfirms = captured;
    for (const win of BrowserWindow.getAllWindows()) {
      const original = win.webContents.send.bind(win.webContents);
      win.webContents.send = (channel: string, ...args: unknown[]) => {
        if (channel === "pdf:uploadConfirm") captured.push(args[0] as PdfUploadConfirmation);
        return original(channel, ...args);
      };
    }
  });
}

async function readCapturedConfirmations(): Promise<PdfUploadConfirmation[]> {
  return desktop.evaluate(
    () => (globalThis as unknown as { __pdfConfirms?: PdfUploadConfirmation[] }).__pdfConfirms ?? [],
  );
}

/** 经生产 preload 直接发送确认应答；可携带任意 confirmed 值以验证 fail-closed。 */
async function replyConfirmation(operationId: string, confirmationId: string, confirmed: unknown): Promise<void> {
  await page.evaluate(
    ({ operationId, confirmationId, confirmed }) =>
      window.desktop.replyPdfUploadConfirm({
        operationId,
        confirmationId,
        confirmed,
      } as Parameters<Window["desktop"]["replyPdfUploadConfirm"]>[0]),
    { operationId, confirmationId, confirmed },
  );
}

/** 真实本地修正：改第一页句子文本后经 coreCommit 发布新 current；返回新 revision。 */
async function commitLocalCorrection(
  root: string,
  base: ProjectRevisionRecord,
  correctedText: string,
): Promise<ProjectRevisionRecord> {
  const document = await readTree(root, base.revisionId);
  const sourceBase = await query<DocumentTree>({
    type: "coreReadDocument",
    root,
    revisionId: base.revisionId,
    tree: "source-base",
  });
  const sentenceId = firstSentence(document);
  const part = document.sentences[sentenceId].content[0];
  if (part.kind !== "text") throw new Error("fixture 首句不是纯文本");
  part.text = correctedText;
  return page.evaluate(
    ({ root, baseRevision, sourceSnapshotId, document, sourceBase }) => {
      const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
      return window.desktop.invoke({
        type: "coreCommit",
        root,
        baseRevision,
        sourceSnapshotId,
        files: {
          "document.json": json(document),
          "source-base.json": json(sourceBase),
          "tombstones.json": json([]),
          "changeset.json": json({ baseRevision }),
        },
      });
    },
    {
      root,
      baseRevision: base.revisionId,
      sourceSnapshotId: base.sourceSnapshotId,
      document,
      sourceBase,
    },
  ) as Promise<ProjectRevisionRecord>;
}

async function listProjectFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (relative: string): Promise<void> => {
    const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
    for (const entry of entries) {
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(child);
      else out.push(child);
    }
  };
  await walk("");
  return out;
}

async function readTree(root: string, revisionId: string): Promise<DocumentTree> {
  return query<DocumentTree>({ type: "coreReadDocument", root, revisionId, tree: "document" });
}

function firstSentence(tree: DocumentTree): string {
  const unit = Object.values(tree.units).find(
    (entry) =>
      entry.kind === "paragraph" &&
      entry.sentenceIds.length === 1 &&
      projectSentenceText(tree, entry.sentenceIds[0]).replace(/\s+/g, " ").trim() === "First page paragraph",
  );
  if (!unit) throw new Error("fixture sentence not found");
  return unit.sentenceIds[0];
}

test.beforeEach(async () => {
  errors = [];
  remotePageRequests = [];
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-pdf-electron-"));
  await startServer();
  await launch();
  await saveParsingSettings();
});

test.afterEach(async () => {
  try {
    expect(errors).toEqual([]);
    expect(remotePageRequests).toEqual([]);
  } finally {
    await closeDesktopForCleanup();
    await stopServer();
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

async function createFromHome(language?: "zh" | "en") {
  await desktop.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()!] });
    },
    [SAMPLE, sandbox],
  );
  await page.getByRole("button", { name: "从 PDF 新建工程", exact: true }).click();
  await page.getByLabel("工程名称", { exact: true }).fill("本地论文");
  await page.getByRole("button", { name: "选择位置", exact: true }).click();
  const target = page.getByLabel("新建后阅读");
  await expect(target).toHaveValue("source");
  if (language) {
    await target.selectOption(language);
    await expect(page.getByRole("dialog", { name: "新建工程" })).toContainText("受控翻译服务");
  }
  await page.getByRole("button", { name: "创建工程", exact: true }).click();
  await expect(confirmDialog()).toContainText("sample_paper.pdf");
  expect(counts.posts).toBe(0);
  const root = path.join(sandbox, "本地论文");
  const manifest = JSON.parse(await fs.readFile(path.join(root, "paper30min.json"), "utf8"));
  expect(manifest).toMatchObject({ formatVersion: 2, paper: { currentRevision: null } });
  const originals = (await listProjectFiles(root)).filter((file) => file.endsWith(".pdf"));
  expect(originals).toEqual([expect.stringMatching(/^sources\/[^/]+\/paper\.pdf$/)]);
  expect(await fs.readFile(path.join(root, originals[0]))).toEqual(await fs.readFile(SAMPLE));
  return root;
}

async function reopenFromHome() {
  await quitDesktop();
  await launch();
  await page.getByRole("button", { name: /^本地论文/ }).click();
}

async function expectOriginalPage() {
  const image = page.locator('.pdf-reader img[style*="pointer-events: none"]').first();
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
}

test("pdf-import 新建选择英文，上传确认与翻译分开，正文可读前零翻译请求", async () => {
  results = [() => parseResponse("我们研究科学论文的阅读方法，正文发布后才可以翻译。")];
  const model = await importTranslationService(page, path.join(sandbox, "本地论文"));
  try {
    await createFromHome("en");
    expect(model.revisions).toEqual([]);
    await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
    const reader = page.locator(".full-reader");
    await expect(reader).toHaveAttribute("data-language-view", "en", { timeout: 30000 });
    await expect.poll(() => model.revisions.length).toBeGreaterThan(0);
    await expect(reader).toContainText("我们研究科学论文的阅读方法");
    await expect(reader.locator(".reader-translation-status")).toContainText("英文译文");
    await expect(reader.locator(".reader-translation-status")).toContainText("可能产生模型费用");
    expect(counts).toEqual({ posts: 1, queries: 1, downloads: 1 });
    model.release();
    await expect(reader).toContainText("译文：我们研究科学论文的阅读方法", { timeout: 30000 });
    await expect(reader.getByRole("button", { name: "停止翻译" })).toHaveCount(0, { timeout: 30000 });
    const revision = await reader.getAttribute("data-revision-id");
    expect(revision).toBeTruthy();
    expect([...new Set(model.revisions)]).toEqual([revision]);
    expect([...new Set(model.directions)]).toEqual(["zh-en"]);
    expect(new Set(model.calls).size).toBe(model.calls.length);
    const requests = model.revisions.length;
    await reopenFromHome();
    await expect(page.locator(".full-reader")).toContainText("译文：我们研究科学论文的阅读方法");
    expect(model.revisions).toHaveLength(requests);
  } finally {
    await model.close();
  }
});

test("pdf-import 保存位置返回时保留已修改的工程名称和阅读语言", { tag: "@good" }, async () => {
  const gate = await desktop.evaluateHandle(
    ({ dialog }, { source, parent }) => {
      const pending = Promise.withResolvers<void>();
      const original = dialog.showOpenDialog.bind(dialog);
      const paths = [source, parent];
      const state = {
        held: false,
        release() {
          pending.resolve();
          dialog.showOpenDialog = original;
        },
      };
      dialog.showOpenDialog = async () => {
        const selected = paths.shift()!;
        if (selected === parent) {
          state.held = true;
          await pending.promise;
        }
        return { canceled: false, filePaths: [selected] };
      };
      return state;
    },
    { source: SAMPLE, parent: sandbox },
  );
  try {
    await page.getByRole("button", { name: "从 PDF 新建工程", exact: true }).click();
    await page.getByRole("button", { name: "选择位置", exact: true }).click();
    await expect.poll(() => gate.evaluate((state) => state.held)).toBe(true);
    const name = page.getByLabel("工程名称", { exact: true });
    const target = page.getByLabel("新建后阅读");
    const makeDefault = page.getByLabel("将此位置设为默认工程文件夹");
    await name.fill("新工程名称");
    await target.selectOption("en");
    await makeDefault.uncheck();
    await expect(page.getByLabel("完整工程路径")).toHaveText("尚未选择保存位置");
    await gate.evaluate((state) => state.release());
    await expect(page.getByLabel("完整工程路径")).toHaveText(path.join(sandbox, "新工程名称"));
    await expect(name).toHaveValue("新工程名称");
    await expect(target).toHaveValue("en");
    await expect(makeDefault).not.toBeChecked();
    await page.getByRole("button", { name: "创建工程", exact: true }).click();
    await expect(confirmDialog()).toContainText("sample_paper.pdf");
    expect(counts.posts).toBe(0);
  } finally {
    await gate.evaluate((state) => state.release());
    await gate.dispose();
  }
});

test("pdf-import 首页拒绝上传后重开可看原页，手动确认后正文可离线重开", async () => {
  const root = await createFromHome();
  await confirmDialog().getByRole("button", { name: "取消", exact: true }).click();
  await expectOriginalPage();
  await reopenFromHome();
  await expectOriginalPage();
  await expect(page.getByText(/工程已创建/)).toBeVisible();
  await expect(confirmDialog()).toHaveCount(0);
  await page.screenshot({ animations: "disabled", path: "test-results/pdf-creation/recovery.png" });
  expect(await query({ type: "corePdfTasks", root })).toEqual([]);
  await page.getByRole("button", { name: "继续导入", exact: true }).click();
  await expect(confirmDialog()).toBeVisible();
  expect(counts.posts).toBe(0);
  await page.screenshot({ animations: "disabled", path: "test-results/pdf-creation/confirm.png" });
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  await expect(page.locator(".full-reader")).toContainText("First page paragraph");
  expect(counts).toEqual({ posts: 1, queries: 1, downloads: 1 });
  await stopServer();
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText("Second page text");
  await page.screenshot({ animations: "disabled", path: "test-results/pdf-creation/reader.png" });
  const manifest = JSON.parse(await fs.readFile(path.join(root, "paper30min.json"), "utf8"));
  expect(manifest.paper.currentRevision).toEqual(expect.any(String));
  await page.getByText("原始 PDF", { exact: true }).click();
  await expectOriginalPage();
});

test("pdf-import 读者对照 PDF 选区后确认，修订与重开保留原范围和失效提示", async () => {
  const root = await createFromHome();
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  const reader = page.locator(".full-reader");
  await expect(reader).toContainText("First page paragraph");
  const { currentRevision } = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  if (!currentRevision) throw new Error("未发布正文");
  const revisionId = currentRevision.revisionId;
  const records = (id: string) =>
    query<VerificationRecord[]>({ type: "corePdfReadVerification", root, revisionId: id });
  const dialog = page.getByRole("dialog", { name: "登记 PDF 核验" });
  const select = async () => {
    await reader
      .locator("[data-start]")
      .filter({ hasText: "First page paragraph" })
      .first()
      .evaluate((node) => {
        const text = node.firstChild!;
        window.getSelection()!.setBaseAndExtent(text, 6, text, 10);
      });
    await reader.getByRole("button", { name: "登记核验" }).click();
    await expect(dialog).toContainText("sample_paper.pdf");
    await expect(dialog).toContainText(revisionId);
    await expect(dialog).toContainText("第 1 页，仅页级定位");
    await expect(dialog.locator("blockquote")).toHaveText("page");
  };
  await select();
  await dialog.getByRole("button", { name: "取消" }).click();
  expect(await records(revisionId)).toEqual([]);
  await select();
  await dialog.getByRole("button", { name: "我已对照此范围" }).click();
  await expect(dialog).toContainText("已登记为读者核验");
  await dialog.getByRole("button", { name: "完成" }).click();
  const [record] = await records(revisionId);
  expect(record).toMatchObject({
    verifiedRevisionId: revisionId,
    actor: { kind: "user", confirmed: true },
    pages: [1],
    coverage: [{ quote: "page", range: { start: 6, end: 10 }, validity: "verified" }],
  });
  await select();
  const revised = await commitLocalCorrection(root, currentRevision, "First page paragraph corrected");
  await expect(
    invoke({
      type: "corePdfVerify",
      root,
      expectedRevisionId: revisionId,
      anchor: record.anchor,
      actor: { kind: "user", confirmed: true },
    }),
  ).rejects.toThrow(/正文版本已变化/);
  await expect(reader).toHaveAttribute("data-revision-id", revised.revisionId);
  await expect(dialog).toContainText("正文版本已变化");
  await dialog.getByRole("button", { name: "重新核对" }).click();
  await expect(dialog).toContainText("正文版本已变化");
  await dialog.getByRole("button", { name: "取消" }).click();
  expect(await records(revisionId)).toEqual([record]);
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText("First page paragraph corrected");
  await readerAction(page, "来源与诊断");
  await page.getByRole("button", { name: /查看核验详情/ }).click();
  const details = page.locator(".source-verification-records");
  for (const fact of ["读者核验", revisionId, record.pdfSnapshotId, "第 1 页，仅页级定位", "内容已变化，未重新核验"])
    await expect(details).toContainText(fact);
  await expect(details.locator("blockquote").first()).toHaveText("page");
  expect(await records(revised.revisionId)).toMatchObject([
    {
      verificationId: record.verificationId,
      verifiedRevisionId: revisionId,
      coverage: [{ validity: "modified-unreviewed" }],
    },
  ]);
  expect(counts.posts).toBe(1);
});

test("pdf-import 根据正文与选区定位原页，窄窗翻页、缩放和旋转后可返回正文", async () => {
  const root = await createFromHome();
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  const reader = page.locator(".full-reader");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(reader).toContainText("Second page text");
  await readerAction(page, "来源与诊断");
  await expect(page.locator(".source-panel")).toContainText("sample_paper.pdf");
  await page.keyboard.press("Escape");
  await readerAction(page, "定位原页");
  await expectOriginalPage();
  await expect(page.getByText(/原页第 1 页.*仅页级定位/)).toBeVisible();
  await expect(button("改名或移动")).toHaveCount(0);
  await button("返回正文").click();
  const second = reader.locator("[data-start]").filter({ hasText: "Second page text" }).first();
  await second.evaluate((node) => {
    const text = node.firstChild!;
    window.getSelection()!.setBaseAndExtent(text, 0, text, text.textContent!.length);
  });
  await button("定位原页").click();
  await expectOriginalPage();
  const current = page.locator('[data-overlay-id="page-controls"] input');
  await expect(current).toHaveValue("2");
  await expect(page.getByText(/原页第 2 页.*仅页级定位/)).toBeVisible();
  await page.setViewportSize({ width: 560, height: 730 });
  const saved = async () => {
    const workspace = JSON.parse(await fs.readFile(path.join(root, ".paper30min-reading.json"), "utf8"));
    return Object.values<{ page: number; zoom: number; rotation: number }>(workspace.pdf)[0];
  };
  await button("PDF 上一页").click();
  await expect.poll(async () => (await saved())?.page).toBe(1);
  await button("PDF 下一页").click();
  await expect.poll(async () => (await saved())?.page).toBe(2);
  const zoom = (await saved()).zoom;
  await button("放大 PDF").click();
  await expect.poll(async () => (await saved()).zoom).toBeGreaterThan(zoom);
  await button("顺时针旋转 PDF").click();
  await expect.poll(async () => (await saved()).rotation).toBe(1);
  await page.screenshot({ animations: "disabled", path: "test-results/pdf-creation/comparison-narrow.png" });
  await button("返回正文").click();
  await expect(second).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
  await page.getByRole("tab", { name: "paper.pdf" }).click();
  await expectOriginalPage();
  await expect(page.getByText(/仅页级定位/)).toHaveCount(0);
  await expect(current).toHaveValue("2");
  expect(counts.posts).toBe(1);
});

test(
  "pdf-import 已打开的受管原页被同尺寸文件替换后不可用，正文仍可读，恢复原件后可重试",
  { tag: "@good" },
  async () => {
    const root = await createFromHome();
    await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
    await expect(page.locator(".full-reader")).toContainText("First page paragraph");
    const original = (await listProjectFiles(root)).find((file) => /^sources\/[^/]+\/paper\.pdf$/.test(file));
    if (!original) throw new Error("未找到受管原页");
    const file = path.join(root, original);
    const bytes = await fs.readFile(file);
    await page.getByRole("button", { name: "原始 PDF", exact: true }).click();
    await expectOriginalPage();
    const replacement = Buffer.from(bytes);
    replacement[replacement.length - 1] ^= 1;
    await fs.writeFile(file, replacement);
    const refresh = page.getByRole("button", { name: "刷新工程", exact: true });
    await refresh.click();
    const error = page.getByRole("region", { name: "PDF 查看器" }).getByRole("alert");
    await expect(error).toContainText("摘要不符");
    await expect(page.locator(".pdf-reader")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "返回正文" })).toBeVisible();
    await page.getByRole("tab", { name: "原始论文", exact: true }).click();
    await expect(page.locator(".full-reader")).toContainText("Second page text");
    await page.getByRole("tab", { name: "paper.pdf", exact: true }).click();
    await expect(error).toContainText("原页不可用");
    await fs.writeFile(file, bytes);
    await refresh.click();
    await expectOriginalPage();
    await expect(error).toHaveCount(0);
    expect(counts.posts).toBe(1);
  },
);

test("pdf-import 远端失败后窄窗重开，取消重试不上传，确认后才提交新任务", async () => {
  failRemote = true;
  await createFromHome();
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  await expect(page.getByRole("button", { name: "重试导入" })).toBeEnabled();
  await reopenFromHome();
  await page.setViewportSize({ width: 560, height: 700 });
  const retry = page.getByRole("button", { name: "重试导入" });
  await expectOriginalPage();
  await expect(page.locator(".pdf-recovery")).toContainText(/云端|远端/);
  await retry.click();
  await confirmDialog().getByRole("button", { name: "取消", exact: true }).click();
  await expect(retry).toBeEnabled();
  expect(counts.posts).toBe(1);
  failRemote = false;
  results.push(() => parseResponse("Retry succeeded"));
  await retry.click();
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  await expect(page.locator(".full-reader")).toContainText("Retry succeeded");
  expect(counts.posts).toBe(2);
});

test("pdf-import 首页确认后回执缺少任务号，重开不再上传", async () => {
  failReceipt = true;
  const root = await createFromHome();
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  const tasks = () => query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root });
  await expect.poll(tasks).toMatchObject([{ phase: "unknown", diagnostic: { code: "baidu-submit-receipt-invalid" } }]);
  await reopenFromHome();
  await expectOriginalPage();
  const job = page.getByLabel("原任务号", { exact: true });
  await expect(job).toBeVisible();
  await expect(confirmDialog()).toHaveCount(0);
  expect(await tasks()).toMatchObject([{ phase: "unknown" }]);
  expect(counts).toEqual({ posts: 1, queries: 0, downloads: 0 });
  await job.fill("job-electron-0");
  await page.getByRole("button", { name: "恢复导入" }).click();
  await expect(page.locator(".full-reader")).toContainText("First page paragraph");
  expect(counts).toEqual({ posts: 1, queries: 1, downloads: 1 });
});

test("pdf-import 首页确认后查询中退出，重开沿用已受理任务", async () => {
  await createFromHome();
  holdQueries = true;
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  await expect.poll(() => heldQueries.length).toBe(1);
  await reopenFromHome();
  holdQueries = false;
  for (const release of heldQueries.splice(0)) release();
  await page.getByRole("button", { name: "恢复导入" }).click();
  await expect(page.locator(".full-reader")).toContainText("Second page text");
  expect(counts).toEqual({ posts: 1, queries: 2, downloads: 1 });
});

test("pdf-import 真实 Electron 显式确认上传，全文发布后断网重开阅读", async () => {
  const root = await createCoreProject("确认导入");
  const snapshot = await snapshotPdf(root);
  const { run } = startImport(root, snapshot.sourceSnapshotId);

  // 确认前不得发起 POST：对话框出现时受控服务计数仍为零。
  await expect(confirmDialog()).toBeVisible();
  expect(counts.posts).toBe(0);
  await expect(confirmDialog()).toContainText("sample_paper.pdf");
  await page.getByRole("button", { name: "确认上传并解析" }).click();

  const result = await run;
  expect(result.outcome).toBe("published");
  if (result.outcome !== "published") throw new Error("import did not publish");
  expect(counts).toEqual({ posts: 1, queries: 1, downloads: 1 });
  const tree = await readTree(root, result.revision.revisionId);
  expect(projectSentenceText(tree, firstSentence(tree))).toBe("First page paragraph");

  // 工程与 IPC 结果不携带 Token、签名 URL 或原始错误正文。
  const serialized = JSON.stringify(result);
  expect(serialized).not.toContain(TOKEN);
  expect(serialized).not.toContain("Authorization");

  const files = await listProjectFiles(root);
  for (const file of files.filter((entry) => /\.(json|jsonl|md)$/.test(entry))) {
    const content = await fs.readFile(path.join(root, file), "utf8");
    expect(content).not.toContain(TOKEN);
  }

  // 关闭网络与应用后重开：正文来自本地 current revision。
  const requestsBefore = counts.posts + counts.queries + counts.downloads;
  await stopServer();
  await closeDesktopForCleanup();
  await launch();
  const reopened = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  expect(reopened.manifest.paper.currentRevision).toBe(result.revision.revisionId);
  const offlineTree = await readTree(root, result.revision.revisionId);
  expect(offlineTree).toEqual(tree);
  expect(counts.posts + counts.queries + counts.downloads).toBe(requestsBefore);
});

test("pdf-import 确认中按操作身份停止，迟到同意也不上传", async () => {
  await captureConfirmations();
  const root = await createCoreProject("停止确认");
  const snapshot = await snapshotPdf(root);
  const alias = path.join(path.dirname(root), "确认别名");
  await fs.symlink(root, alias, process.platform === "win32" ? "junction" : "dir");
  const { run, operationId } = startImport(alias, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  const status = () => query({ type: "coreTaskStatus", operationId });
  expect(await query({ type: "coreTasks", root: alias })).toMatchObject([{ operationId, root, phase: "confirming" }]);
  await fs.unlink(alias);
  expect(await query({ type: "coreTasks", root })).toMatchObject([{ operationId, phase: "confirming" }]);
  expect(await status()).toMatchObject({ operationId, phase: "confirming" });
  await expect(
    invoke({ type: "corePdfImport", root, operationId, sourceSnapshotId: snapshot.sourceSnapshotId }),
  ).rejects.toThrow();
  expect(await invoke({ type: "coreTaskCancel", operationId })).toEqual({ cancelled: true });
  expect(await run).toMatchObject({ outcome: "cancelled" });
  await expect(confirmDialog()).toHaveCount(0);
  const [late] = await readCapturedConfirmations();
  await replyConfirmation(operationId, late.confirmationId, true);
  expect(await status()).toMatchObject({ phase: "cancelled" });
  expect(await query({ type: "corePdfTasks", root })).toEqual([]);
  expect(counts.posts).toBe(0);
});

test("pdf-import 真实 Electron 拒绝上传确认：零 POST、零任务记录", async () => {
  const root = await createCoreProject("拒绝上传");
  const snapshot = await snapshotPdf(root);
  const { run } = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(confirmDialog()).toBeVisible();
  expect(counts.posts).toBe(0);
  await page.getByRole("button", { name: "取消", exact: true }).click();
  const result = await run;
  expect(result.outcome).toBe("cancelled");
  expect(counts.posts).toBe(0);
  const tasks = await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root });
  expect(tasks).toEqual([]);
});

test("pdf-import 真实 Electron 受理后停止，重开应用恢复沿用原任务号", async () => {
  const root = await createCoreProject("停止恢复");
  const snapshot = await snapshotPdf(root);
  const { operationId, run } = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  // 受控服务扣住查询响应：受理后任务停在 querying，停止确定命中本机等待。
  holdQueries = true;
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  await expect
    .poll(async () => {
      const tasks = await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root });
      return tasks[0]?.jobId ?? "";
    })
    .not.toBe("");
  const stopped = await invoke<{ stopped: boolean }>({
    type: "corePdfStop",
    root,
    parseBatchId: (await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root }))[0].parseBatchId,
  });
  expect(stopped.stopped).toBe(true);
  const first = await run;
  expect(first.outcome === "stopped" || first.outcome === "incomplete").toBe(true);
  if (first.outcome !== "stopped" && first.outcome !== "incomplete") throw new Error("expected stopped task");
  expect(first.task.phase).toBe("stopped");
  const postsAfterStop = counts.posts;

  // 重开应用后经生产通道恢复：沿用原 jobId，不重复 POST。
  holdQueries = false;
  for (const release of heldQueries.splice(0)) release();
  await closeDesktopForCleanup();
  await launch();
  await saveParsingSettings();
  const resumed = await invoke<PdfImportCommandResult>({
    type: "corePdfResume",
    root,
    parseBatchId: first.task.parseBatchId,
    operationId: nextOperation(),
  });
  expect(resumed.outcome).toBe("published");
  if (resumed.outcome !== "published") throw new Error("resume did not publish");
  expect(counts.posts).toBe(postsAfterStop);
  expect(resumed.task.jobId).toBe(first.task.jobId);
  const tree = await readTree(root, resumed.revision.revisionId);
  expect(projectSentenceText(tree, firstSentence(tree))).toBe("First page paragraph");
  expect(await query({ type: "coreTaskStatus", operationId })).toBeNull();
});

test("pdf-import 真实 Electron 重解析提交结果不明：人工关联任务号恢复，绝不重传", async () => {
  const root = await createCoreProject("结果不明");
  const snapshot = await snapshotPdf(root);
  const first = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const published = await first.run;
  expect(published.outcome).toBe("published");
  if (published.outcome !== "published") throw new Error("seed import did not publish");

  // 重解析：受控服务返回无 jobId 回执，任务进入 unknown；首次导入任务已结束不阻塞。
  failReceipt = true;
  results.push(() => parseResponse("Second page text v2"));
  const operationId = nextOperation();
  const reparse = invoke<PdfReparseCommandResult>({
    type: "corePdfReparse",
    root,
    sourceSnapshotId: snapshot.sourceSnapshotId,
    baseRevision: published.revision.revisionId,
    operationId,
  });
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const unknown = await reparse;
  expect(unknown.outcome).toBe("incomplete");
  if (unknown.outcome !== "incomplete") throw new Error("expected unknown submission");
  expect(unknown.task.phase).toBe("unknown");
  expect(await query({ type: "coreTaskStatus", operationId })).toMatchObject({ phase: "recovery-required" });
  expect(unknown.diagnostic.code).toBe("baidu-submit-receipt-invalid");
  const postsBefore = counts.posts;

  // 人工关联原任务号恢复：只查询下载形成候选，不再 POST，current 不变。
  const resumed = await invoke<PdfReparseCommandResult>({
    type: "corePdfResumeReparse",
    root,
    parseBatchId: unknown.task.parseBatchId,
    operationId: nextOperation(),
    jobId: "job-electron-1",
  });
  expect(resumed.outcome).toBe("candidate");
  if (resumed.outcome !== "candidate") throw new Error("resume did not form candidate");
  expect(counts.posts).toBe(postsBefore);
  expect(resumed.candidate.baseRevision).toBe(published.revision.revisionId);
  const opened = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  expect(opened.manifest.paper.currentRevision).toBe(published.revision.revisionId);
  expect(JSON.stringify(resumed)).not.toContain(TOKEN);
});

async function publishedPdf() {
  const root = await createFromHome();
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  await expect(page.locator(".full-reader")).toContainText("First page paragraph");
  const current = async () => {
    const { currentRevision } = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
    if (!currentRevision) throw new Error("未发布 PDF 正文");
    return currentRevision;
  };
  const tasks = () => query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root });
  const [initial] = await tasks();
  expect(counts).toEqual({ posts: 1, queries: 1, downloads: 1 });
  return { root, tasks, current, initial, revision: await current() };
}

const pdfHistory = () => page.getByRole("dialog", { name: "PDF 解析记录" });
const pdfPreview = () => page.getByRole("dialog", { name: "预览来源更新" });
const publishPdf = () => pdfPreview().getByRole("button", { name: "发布候选为新 current" });

async function confirmReparse() {
  await readerAction(page, "重新上传 PDF 解析");
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
}

test("pdf-import 读者重解析先确认文件与费用，拒绝零上传，离线重转不请求服务", async () => {
  const { root, initial, tasks, current, revision } = await publishedPdf();
  await readerAction(page, "重新上传 PDF 解析");
  for (const fact of ["sample_paper.pdf", "2 页", "百度 AI Studio", initial.model, endpoint, "可能产生费用"])
    await expect(confirmDialog()).toContainText(fact);
  expect(counts.posts).toBe(1);
  await confirmDialog().getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.locator(".reader-update-status")).toContainText("已取消上传");
  expect(await tasks()).toHaveLength(1);
  expect(await current()).toEqual(revision);
  await readerAction(page, "PDF 解析记录与离线重转");
  await expect(pdfHistory()).toContainText("当前来源");
  await expect(pdfHistory()).toContainText("job-electron-0");
  await pdfHistory().getByRole("button", { name: "离线重转此批次" }).click();
  await expect(pdfPreview()).toContainText("离线重转");
  expect(await current()).toEqual(revision);
  await pdfPreview().getByRole("button", { name: "返回阅读" }).click();
  await expect(page.locator(".full-reader")).toContainText("Second page text");
  expect(counts).toEqual({ posts: 1, queries: 1, downloads: 1 });
  await stopServer();
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText("First page paragraph");
  await readerAction(page, "PDF 解析记录与离线重转");
  await pdfHistory().getByRole("button", { name: "离线重转此批次" }).click();
  await publishPdf().click();
  await expect(pdfPreview()).toHaveCount(0);
  await expect.poll(async () => (await current()).baseRevision).toBe(revision.revisionId);
  expect(await tasks()).toHaveLength(1);
  const files = (await listProjectFiles(root)).filter((file) => file.endsWith("/paper.pdf"));
  expect(files).toEqual([`sources/${initial.parentSourceSnapshotId}/paper.pdf`]);
  expect(await fs.readFile(path.join(root, files[0]))).toEqual(await fs.readFile(SAMPLE));
});

test("pdf-import 读者重解析结果不明且原件丢失时仍可查记录，找回原件才可继续", async () => {
  const { root, initial, current, revision, tasks } = await publishedPdf();
  failReceipt = true;
  await confirmReparse();
  await expect(pdfHistory()).toContainText("提交结果不明");
  const file = path.join(root, "sources", initial.parentSourceSnapshotId, "paper.pdf");
  const bytes = await fs.readFile(file);
  await fs.unlink(file);
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText("Second page text");
  await expect(page.locator(".reader-update-status")).toContainText("重开不会重新上传");
  await page.getByRole("toolbar", { name: "内容操作" }).getByRole("button", { name: "更多操作" }).click();
  await expect(page.getByRole("menuitem", { name: "重新上传 PDF 解析" })).toBeDisabled();
  await page.getByRole("menuitem", { name: "PDF 解析记录与离线重转" }).click();
  await expect(pdfHistory()).toContainText("提交结果不明");
  await expect(pdfHistory()).toContainText("避免重复付费");
  await expect(pdfHistory()).toContainText("恢复原始 PDF");
  await expect(pdfHistory().getByLabel("原任务号")).toBeDisabled();
  await expect(pdfHistory().getByRole("button", { name: "离线重转此批次" })).toBeDisabled();
  await expect(pdfHistory().getByRole("button", { name: "继续查询原任务" })).toBeDisabled();
  expect((await tasks()).find((task) => task.baseRevision)).toMatchObject({ phase: "unknown" });
  await page.keyboard.press("Escape");
  await expect(pdfHistory()).toHaveCount(0);
  await fs.writeFile(file, bytes);
  await page.getByRole("button", { name: "刷新工程", exact: true }).click();
  await page.getByRole("button", { name: "查看解析记录" }).click();
  await expect(pdfHistory().getByLabel("原任务号")).toBeEnabled();
  await expect(pdfHistory()).not.toContainText("恢复原始 PDF");
  await page.keyboard.press("Escape");
  await expect(pdfHistory()).toHaveCount(0);
  const changed = Buffer.from(bytes);
  changed[changed.length - 1] ^= 1;
  await fs.writeFile(file, changed);
  await page.getByRole("button", { name: "刷新工程", exact: true }).click();
  await page.getByRole("button", { name: "查看解析记录" }).click();
  await expect(pdfHistory().getByLabel("原任务号")).toBeDisabled();
  await expect(pdfHistory()).toContainText("恢复原始 PDF");
  await fs.writeFile(file, bytes);
  await reopenFromHome();
  await page.getByRole("button", { name: "查看解析记录" }).click();
  await pdfHistory().getByLabel("原任务号").fill("job-electron-1");
  await expect(pdfHistory().getByRole("button", { name: "继续查询原任务" })).toBeEnabled();
  await expect(pdfHistory().getByRole("button", { name: "离线重转此批次" })).toBeEnabled();
  expect(await current()).toEqual(revision);
  expect(counts).toEqual({ posts: 2, queries: 1, downloads: 1 });
});

test("pdf-import 读者重解析提交不明，重开关联原任务号，停止等待后只查询原任务", async () => {
  const { revision, current, tasks } = await publishedPdf();
  failReceipt = true;
  results.push(() => parseResponse("Updated after reconnect"));
  await confirmReparse();
  await expect(pdfHistory()).toContainText("提交结果不明");
  await expect(pdfHistory()).toContainText("避免重复付费");
  expect(counts).toEqual({ posts: 2, queries: 1, downloads: 1 });
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText("Second page text");
  await expect(page.locator(".reader-update-status")).toContainText("重开不会重新上传");
  await page.getByRole("button", { name: "查看解析记录" }).click();
  await expect(pdfHistory().getByRole("button", { name: "继续查询原任务" })).toBeDisabled();
  failReceipt = false;
  holdQueries = true;
  await pdfHistory().getByLabel("原任务号").fill("job-electron-1");
  await pdfHistory().getByRole("button", { name: "继续查询原任务" }).click();
  await expect.poll(() => heldQueries.length).toBe(1);
  await page.getByRole("button", { name: "停止本机等待" }).click();
  await expect(page.locator(".reader-update-status")).toContainText("云端可能仍在处理");
  expect((await tasks()).find((task) => task.baseRevision)).toMatchObject({
    phase: "stopped",
    jobId: "job-electron-1",
  });
  expect(await current()).toEqual(revision);
  holdQueries = false;
  for (const release of heldQueries.splice(0)) release();
  await reopenFromHome();
  await page.getByRole("button", { name: "查看解析记录" }).click();
  await expect(pdfHistory()).toContainText("任务号 job-electron-1");
  await expect(pdfHistory()).toContainText("本机已停止");
  expect(counts).toEqual({ posts: 2, queries: 2, downloads: 1 });
  await pdfHistory().getByRole("button", { name: "继续查询原任务" }).click();
  await expect(pdfPreview()).toContainText("Updated after reconnect");
  expect(counts).toEqual({ posts: 2, queries: 3, downloads: 2 });
  expect(await current()).toEqual(revision);
  await publishPdf().click();
  await expect(pdfPreview()).toHaveCount(0);
  await expect(page.locator(".full-reader")).not.toHaveAttribute("data-revision-id", revision.revisionId);
  await expect(page.locator(".full-reader")).toContainText("Updated after reconnect");
  expect((await current()).baseRevision).toBe(revision.revisionId);
});

test("pdf-import 读者重解析冲突保留选择，断网重开后确认，能再重转本次批次", async () => {
  const { root, revision, current, tasks, initial } = await publishedPdf();
  const local = "First page paragraph corrected locally";
  const corrected = await commitLocalCorrection(root, revision, local);
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText(local);
  results.push(() =>
    parseResponse("Second page text v2", {
      pages: [
        vendorPage([block(0, "First page paragraph cloud rewrite"), block(1, "Figure 1: caption")]),
        vendorPage([block(0, "Second page text v2")]),
      ],
    }),
  );
  await confirmReparse();
  await expect(pdfPreview()).toContainText(local);
  await expect(pdfPreview()).toContainText("First page paragraph cloud rewrite");
  await expect(publishPdf()).toBeDisabled();
  await pdfPreview().getByRole("button", { name: "保留 current" }).first().click();
  await expect(pdfPreview().locator(".conflict-state").first()).toContainText("已选择");
  expect(await current()).toEqual(corrected);
  const reparse = (await tasks()).find((task) => task.baseRevision)!;
  expect(reparse).toMatchObject({
    phase: "candidate-complete",
    jobId: "job-electron-1",
    parentSourceSnapshotId: initial.parentSourceSnapshotId,
  });
  expect(counts).toEqual({ posts: 2, queries: 2, downloads: 2 });
  await stopServer();
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText(local);
  await readerAction(page, "PDF 解析记录与离线重转");
  await pdfHistory().getByRole("button", { name: "继续处理候选" }).click();
  await expect(pdfPreview().locator(".conflict-state").first()).toContainText("保留 current");
  await expect(pdfPreview()).toContainText(reparse.candidateRevisionId!.slice(0, 8));
  const conflictId = await pdfPreview().locator(".conflict-item").first().getAttribute("data-conflict-id");
  await invoke({
    type: "coreCandidateResolve",
    root,
    revisionId: reparse.candidateRevisionId!,
    conflictId: conflictId!,
    choice: "candidate",
  });
  await publishPdf().click();
  await expect(pdfPreview()).toHaveCount(0);
  await expect(page.locator(".full-reader")).toContainText(local);
  await expect(page.locator(".full-reader")).toContainText("Second page text v2");
  expect((await current()).revisionId).toBe(reparse.candidateRevisionId);
  await readerAction(page, "PDF 解析记录与离线重转");
  const batch = pdfHistory().getByRole("region", { name: "解析批次 " + reparse.parseBatchId.slice(0, 8) });
  await expect(batch).toContainText("当前来源");
  await batch.getByRole("button", { name: "离线重转此批次" }).click();
  await expect(pdfPreview()).toContainText("离线重转");
  await publishPdf().click();
  await expect(pdfPreview()).toHaveCount(0);
  expect((await current()).baseRevision).toBe(reparse.candidateRevisionId);
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText(local);
  await expect(page.locator(".full-reader")).toContainText("Second page text v2");
  expect(await tasks()).toHaveLength(2);
  expect(await fs.readFile(path.join(root, "sources", initial.parentSourceSnapshotId, "paper.pdf"))).toEqual(
    await fs.readFile(SAMPLE),
  );
});

test("pdf-import 读者重解析预览后另一修订先发布，旧候选不得覆盖", async () => {
  const { root, revision, current } = await publishedPdf();
  results.push(() => parseResponse("Second page updated remotely"));
  await confirmReparse();
  await expect(pdfPreview()).toContainText("Second page updated remotely");
  const corrected = await commitLocalCorrection(root, revision, "First page newer local text");
  await publishPdf().click();
  await expect(pdfPreview()).toContainText("不能套用到新基线");
  await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", corrected.revisionId);
  await expect(publishPdf()).toBeDisabled();
  expect(await current()).toEqual(corrected);
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText("First page newer local text");
  await expect(page.locator(".full-reader")).toContainText("Second page text");
  expect(counts).toEqual({ posts: 2, queries: 2, downloads: 2 });
});

test("pdf-import 读者快照关联中断且基线推进，清除配置后离线恢复候选及选择", async () => {
  const { root, revision, current, tasks } = await publishedPdf();
  results.push(() =>
    parseResponse("Second page text v2", {
      pages: [
        vendorPage([block(0, "First page paragraph cloud rewrite"), block(1, "Figure 1: caption")]),
        vendorPage([block(0, "Second page text v2")]),
      ],
    }),
  );
  await confirmReparse();
  await expect(pdfPreview()).toContainText("First page paragraph cloud rewrite");
  const reparse = (await tasks()).find((task) => task.baseRevision)!;
  const local = "First page paragraph corrected locally";
  const corrected = await commitLocalCorrection(root, revision, local);
  const interrupted: PdfParseTaskRecord = { ...reparse, phase: "downloaded" };
  delete interrupted.parseSourceSnapshotId;
  delete interrupted.sanitizedSha256;
  delete interrupted.candidateRevisionId;
  await fs.writeFile(
    path.join(root, ".paper30min", "parsing", reparse.parseBatchId, "task.json"),
    JSON.stringify(interrupted),
  );
  await page.evaluate(async () => {
    const settings = await window.desktop.parsing<{ endpoint: string; model: string; hasKey: boolean }>({
      type: "settings",
    });
    await window.desktop.parsing({ type: "saveSettings", settings, clearKey: true });
  });
  expect(await page.evaluate(() => window.desktop.parsing({ type: "settings" }))).toMatchObject({ hasKey: false });
  expect(counts).toEqual({ posts: 2, queries: 2, downloads: 2 });
  await stopServer();
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText(local);
  await page.getByRole("button", { name: "查看解析记录" }).click();
  await expect(pdfHistory()).toContainText("可复用已保存的解析结果");
  await pdfHistory().getByRole("button", { name: "继续本地转换" }).click();
  await expect(pdfPreview()).toContainText(local);
  await expect(pdfPreview()).toContainText("First page paragraph cloud rewrite");
  await pdfPreview().getByRole("button", { name: "保留 current" }).first().click();
  await expect(pdfPreview().locator(".conflict-state").first()).toContainText("已选择");
  expect(await current()).toEqual(corrected);
  const restored = (await tasks()).find((task) => task.parseBatchId === reparse.parseBatchId)!;
  expect(restored).toMatchObject({
    phase: "candidate-complete",
    baseRevision: corrected.revisionId,
    parseSourceSnapshotId: reparse.parseSourceSnapshotId,
  });
  await reopenFromHome();
  await readerAction(page, "PDF 解析记录与离线重转");
  await pdfHistory().getByRole("button", { name: "继续处理候选" }).click();
  await expect(pdfPreview().locator(".conflict-state").first()).toContainText("保留 current");
  await expect(pdfPreview()).toContainText(restored.candidateRevisionId!.slice(0, 8));
  await publishPdf().click();
  await expect(pdfPreview()).toHaveCount(0);
  await expect(page.locator(".full-reader")).toContainText(local);
  await expect(page.locator(".full-reader")).toContainText("Second page text v2");
  expect((await current()).revisionId).toBe(restored.candidateRevisionId);
});

test("pdf-import 读者重解析缺页时保留可读记录，重开后重试仍须确认且可拒绝", async () => {
  const { current, tasks, revision } = await publishedPdf();
  results.push(() => parseResponse("", { pages: [vendorPage([block(0, "Incomplete")])] }));
  await confirmReparse();
  await expect(pdfHistory()).toContainText("解析页数与原件不符");
  const failed = (await tasks()).find((task) => task.baseRevision)!;
  expect(failed).toMatchObject({ phase: "failed", jobId: "job-electron-1" });
  expect(failed.parseSourceSnapshotId).toBeUndefined();
  expect(failed.candidateRevisionId).toBeUndefined();
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText("Second page text");
  await readerAction(page, "PDF 解析记录与离线重转");
  await expect(pdfHistory()).toContainText("解析页数与原件不符");
  await pdfHistory().getByRole("button", { name: "再次确认上传" }).click();
  await expect(confirmDialog()).toContainText("可能产生费用");
  await confirmDialog().getByRole("button", { name: "取消", exact: true }).click();
  await expect(page.locator(".reader-update-status")).toContainText("已取消上传");
  expect(counts).toEqual({ posts: 2, queries: 2, downloads: 2 });
  expect(await current()).toEqual(revision);
  expect(await tasks()).toHaveLength(2);
});

test("pdf-import 首页工程修正后更新来源，发布失败仍可读，恢复发布后离线重开", { tag: "@good" }, async () => {
  const root = await createFromHome();
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  const reader = page.locator(".full-reader");
  await expect(reader).toContainText("First page paragraph");
  const current = async () => {
    const opened = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
    if (!opened.currentRevision) throw new Error("未发布正文");
    return opened.currentRevision;
  };
  const initial = await current();
  const tree = await readTree(root, initial.revisionId);
  const sentenceId = firstSentence(tree);
  const unitId = tree.sentences[sentenceId].unitId;
  const record = await invoke<VerificationRecord>({
    type: "corePdfVerify",
    root,
    expectedRevisionId: initial.revisionId,
    anchor: { kind: "sentence", unitId, sentenceId },
    actor: { kind: "user", confirmed: true },
  });
  await openCorrection(page, unitId);
  const host = reader.locator(".correction-host");
  const local = "First page paragraph corrected locally";
  await host.locator(".correction-text").fill(local);
  await host.getByRole("button", { name: "预览修正" }).click();
  await expect(host.locator(".correction-preview")).toContainText("核验记录 1 条");
  await host.getByRole("button", { name: "确认发布" }).click();
  await expect(host).toHaveCount(0);
  await expect(reader).toContainText(local);
  await expect.poll(async () => (await current()).revisionId).not.toBe(initial.revisionId);
  const corrected = await current();
  expect(corrected.baseRevision).toBe(initial.revisionId);
  expect(corrected.sourceSnapshotId).toBe(initial.sourceSnapshotId);

  results.push(() => parseResponse("Second page updated"));
  const reparse = invoke<PdfReparseCommandResult>({
    type: "corePdfReparse",
    root,
    sourceSnapshotId: record.pdfSnapshotId,
    baseRevision: corrected.revisionId,
    operationId: nextOperation(),
  });
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  const result = await reparse;
  if (result.outcome !== "candidate") throw new Error("未生成重解析候选");
  const publish = () =>
    invoke<ProjectRevisionRecord>({
      type: "corePdfPublishCandidate",
      root,
      parseBatchId: result.task.parseBatchId,
      revisionId: result.candidate.revisionId,
      baseRevision: corrected.revisionId,
    });
  const source = path.join(root, "sources", result.candidate.sourceSnapshotId);
  const unavailable = path.join(sandbox, "unavailable");
  await fs.rename(source, unavailable);
  await expect(publish()).rejects.toThrow(/来源快照/);
  expect(await current()).toEqual(corrected);
  await reopenFromHome();
  await expect(page.locator(".full-reader")).toContainText(local);
  await fs.rename(unavailable, source);
  const merged = await publish();
  expect(merged.sourceSnapshotId).toBe(result.candidate.sourceSnapshotId);
  expect(merged.sourceSnapshotId).not.toBe(initial.sourceSnapshotId);
  await expect(publish()).rejects.toThrow(/baseRevision/);
  await stopServer();
  await reopenFromHome();
  const offline = page.locator(".full-reader");
  await expect(offline).toContainText(local);
  await expect(offline).toContainText("Second page updated");
  expect(await current()).toEqual(merged);
  const revisionId = merged.revisionId;
  const context = await query<ProjectRevisionContext>({ type: "coreReadRevisionContext", root, revisionId });
  expect(context.changeset).toEqual(result.candidate.changeset);
  const records = await query<VerificationRecord[]>({ type: "corePdfReadVerification", root, revisionId });
  expect(records).toMatchObject([{ verificationId: record.verificationId, verifiedRevisionId: initial.revisionId }]);
  expect(records[0].coverage.find((entry) => entry.nodeId === sentenceId)?.validity).toBe("modified-unreviewed");
  expect(counts.posts).toBe(2);
});

test("pdf-import 真实 Electron 同 PDF 重解析形成候选，发布保留本地修正", async () => {
  const root = await createCoreProject("重解析候选");
  const snapshot = await snapshotPdf(root);
  const first = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const published = await first.run;
  expect(published.outcome).toBe("published");
  if (published.outcome !== "published") throw new Error("seed import did not publish");

  // 真实本地修正：经 coreCommit 发布新 current，重解析以新 current 为基线。
  const corrected = await commitLocalCorrection(root, published.revision, "First page paragraph corrected locally");
  expect(corrected.revisionId).not.toBe(published.revision.revisionId);
  const correctedTree = await readTree(root, corrected.revisionId);
  const correctedSentence = Object.values(correctedTree.units).find(
    (entry) =>
      entry.kind === "paragraph" &&
      entry.sentenceIds.length === 1 &&
      projectSentenceText(correctedTree, entry.sentenceIds[0]) === "First page paragraph corrected locally",
  );
  expect(correctedSentence).toBeDefined();

  results.push(() => parseResponse("Second page text v2"));
  const reparse = invoke<PdfReparseCommandResult>({
    type: "corePdfReparse",
    root,
    sourceSnapshotId: snapshot.sourceSnapshotId,
    baseRevision: corrected.revisionId,
    operationId: nextOperation(),
  });
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const candidate = await reparse;
  expect(candidate.outcome).toBe("candidate");
  if (candidate.outcome !== "candidate") throw new Error("reparse did not form candidate");
  // 候选不推进 current；本地修正与候选改动不在同一句，无冲突。
  const opened = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  expect(opened.manifest.paper.currentRevision).toBe(corrected.revisionId);
  expect(candidate.candidate.baseRevision).toBe(corrected.revisionId);
  expect(candidate.candidate.conflicts).toEqual([]);
  expect(JSON.stringify(candidate)).not.toContain(TOKEN);

  const merged = await invoke<ProjectRevisionRecord>({
    type: "corePdfPublishCandidate",
    root,
    parseBatchId: candidate.task.parseBatchId,
    revisionId: candidate.candidate.revisionId,
    baseRevision: corrected.revisionId,
  });
  expect(merged.revisionId).toBe(candidate.candidate.revisionId);
  const tree = await readTree(root, merged.revisionId);
  const texts = Object.values(tree.units).flatMap((unit) =>
    unit.sentenceIds.map((id) => projectSentenceText(tree, id)),
  );
  // 发布后本地修正保留，候选的第二页更新同时生效。
  expect(texts).toContain("First page paragraph corrected locally");
  expect(texts).toContain("Second page text v2");
  expect(texts).not.toContain("First page paragraph");
});

test("pdf-import 真实 Electron 本地修正与候选冲突：未选择拒绝发布，显式选择后按所选发布", async () => {
  const root = await createCoreProject("冲突候选");
  const snapshot = await snapshotPdf(root);
  const first = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const published = await first.run;
  expect(published.outcome).toBe("published");
  if (published.outcome !== "published") throw new Error("seed import did not publish");
  const corrected = await commitLocalCorrection(root, published.revision, "First page paragraph corrected locally");

  // 候选改写同一句：与本地修正形成内容冲突。
  results.push(() =>
    parseResponse("Second page text v2", {
      pages: [
        vendorPage([block(0, "First page paragraph cloud rewrite"), block(1, "Figure 1: caption")]),
        vendorPage([block(0, "Second page text v2")]),
      ],
    }),
  );
  const reparse = invoke<PdfReparseCommandResult>({
    type: "corePdfReparse",
    root,
    sourceSnapshotId: snapshot.sourceSnapshotId,
    baseRevision: corrected.revisionId,
    operationId: nextOperation(),
  });
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const candidate = await reparse;
  expect(candidate.outcome).toBe("candidate");
  if (candidate.outcome !== "candidate") throw new Error("reparse did not form candidate");
  expect(candidate.candidate.conflicts.length).toBeGreaterThan(0);
  const conflictId = candidate.candidate.conflicts[0].id;

  // 未解决冲突不得发布，current 不变。
  await expect(
    invoke({
      type: "corePdfPublishCandidate",
      root,
      parseBatchId: candidate.task.parseBatchId,
      revisionId: candidate.candidate.revisionId,
      baseRevision: corrected.revisionId,
    }),
  ).rejects.toThrow(/冲突/);
  expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).manifest.paper.currentRevision).toBe(
    corrected.revisionId,
  );

  // 显式选择 candidate 后发布：冲突句取云端改写，其余本地修正不受影响。
  const merged = await invoke<ProjectRevisionRecord>({
    type: "corePdfPublishCandidate",
    root,
    parseBatchId: candidate.task.parseBatchId,
    revisionId: candidate.candidate.revisionId,
    baseRevision: corrected.revisionId,
    resolutions: [{ conflictId, choice: "candidate" }],
  });
  const tree = await readTree(root, merged.revisionId);
  const texts = Object.values(tree.units).flatMap((unit) =>
    unit.sentenceIds.map((id) => projectSentenceText(tree, id)),
  );
  expect(texts).toContain("First page paragraph cloud rewrite");
  expect(texts).not.toContain("First page paragraph corrected locally");
});

test("pdf-import 真实 Electron 发布前基线变化：候选发布拒绝，current 保持新基线", async () => {
  const root = await createCoreProject("基线变化");
  const snapshot = await snapshotPdf(root);
  const first = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const published = await first.run;
  expect(published.outcome).toBe("published");
  if (published.outcome !== "published") throw new Error("seed import did not publish");

  results.push(() => parseResponse("Second page text v2"));
  const reparse = invoke<PdfReparseCommandResult>({
    type: "corePdfReparse",
    root,
    sourceSnapshotId: snapshot.sourceSnapshotId,
    baseRevision: published.revision.revisionId,
    operationId: nextOperation(),
  });
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const candidate = await reparse;
  expect(candidate.outcome).toBe("candidate");
  if (candidate.outcome !== "candidate") throw new Error("reparse did not form candidate");

  // 候选形成后 current 又前进：旧基线的发布必须拒绝。
  const advanced = await commitLocalCorrection(root, published.revision, "First page paragraph advanced baseline");
  await expect(
    invoke({
      type: "corePdfPublishCandidate",
      root,
      parseBatchId: candidate.task.parseBatchId,
      revisionId: candidate.candidate.revisionId,
      baseRevision: published.revision.revisionId,
    }),
  ).rejects.toThrow(/baseRevision/);
  const opened = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  expect(opened.manifest.paper.currentRevision).toBe(advanced.revisionId);
});

test("pdf-import 真实 Electron 确认应答 fail-closed：truthy 非布尔按拒绝，显式 true 才上传", async () => {
  await captureConfirmations();
  const root = await createCoreProject("应答校验");
  const snapshot = await snapshotPdf(root);
  const { operationId, run } = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await expect.poll(async () => (await readCapturedConfirmations()).length).toBe(1);
  const [confirmation] = await readCapturedConfirmations();
  expect(confirmation.operationId).toBe(operationId);
  expect(confirmation.confirmationId).toBeTruthy();

  // 字符串 "false"、数字 1 等 truthy 值都不是显式确认：按拒绝落定，零 POST。
  await replyConfirmation(operationId, confirmation.confirmationId, "false");
  const rejected = await run;
  expect(rejected.outcome).toBe("cancelled");
  expect(counts.posts).toBe(0);

  const second = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await expect.poll(async () => (await readCapturedConfirmations()).length).toBe(2);
  const [, next] = await readCapturedConfirmations();
  expect(next.confirmationId).not.toBe(confirmation.confirmationId);
  await replyConfirmation(second.operationId, next.confirmationId, 1);
  expect((await second.run).outcome).toBe("cancelled");
  expect(counts.posts).toBe(0);

  // 显式 true 正常上传发布。
  const third = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await expect.poll(async () => (await readCapturedConfirmations()).length).toBe(3);
  const [, , explicit] = await readCapturedConfirmations();
  await replyConfirmation(third.operationId, explicit.confirmationId, true);
  expect((await third.run).outcome).toBe("published");
  expect(counts.posts).toBe(1);
  const tasks = await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root });
  expect(tasks).toHaveLength(1);
});

test("pdf-import 真实 Electron 错误 operationId、confirmationId 与重复应答不命中，旧应答不命中复用 ID 的新操作", async () => {
  await captureConfirmations();
  const root = await createCoreProject("应答身份");
  const snapshot = await snapshotPdf(root);
  const operationId = nextOperation();
  const first = invoke<PdfImportCommandResult>({
    type: "corePdfImport",
    root,
    sourceSnapshotId: snapshot.sourceSnapshotId,
    operationId,
  });
  await expect(confirmDialog()).toBeVisible();
  await expect.poll(async () => (await readCapturedConfirmations()).length).toBe(1);
  const [confirmation] = await readCapturedConfirmations();

  await replyConfirmation("wrong-operation", confirmation.confirmationId, true);
  expect(counts.posts).toBe(0);
  await expect(confirmDialog()).toBeVisible();

  // 错误 confirmationId：不命中当前确认，零 POST，对话框仍在。
  await replyConfirmation(operationId, "not-the-confirmation-id", true);
  expect(counts.posts).toBe(0);
  await expect(confirmDialog()).toBeVisible();

  // 正确应答后重复投递同一应答：被忽略，不影响结果。
  await replyConfirmation(operationId, confirmation.confirmationId, true);
  await replyConfirmation(operationId, confirmation.confirmationId, true);
  const published = await first;
  expect(published.outcome).toBe("published");
  expect(counts.posts).toBe(1);

  // 操作结束后复用同一 operationId：旧 confirmationId 的迟到 true 不得命中新确认。
  results.push(() => parseResponse("Second page text v2"));
  const second = invoke<PdfImportCommandResult>({
    type: "corePdfImport",
    root,
    sourceSnapshotId: snapshot.sourceSnapshotId,
    operationId,
  });
  await expect(confirmDialog()).toBeVisible();
  await expect.poll(async () => (await readCapturedConfirmations()).length).toBe(2);
  const [, next] = await readCapturedConfirmations();
  expect(next.confirmationId).not.toBe(confirmation.confirmationId);
  await replyConfirmation(operationId, confirmation.confirmationId, true);
  expect(counts.posts).toBe(1);
  await expect(confirmDialog()).toBeVisible();
  await replyConfirmation(operationId, next.confirmationId, false);
  expect((await second).outcome).toBe("cancelled");
  expect(counts.posts).toBe(1);
});

test("pdf-import 真实 Electron 两工程并发确认排队不覆盖，各自 settle", async () => {
  await captureConfirmations();
  const rootA = await createCoreProject("并发甲");
  const rootB = await createCoreProject("并发乙");
  const snapshotA = await snapshotPdf(rootA);
  const snapshotB = await snapshotPdf(rootB);
  const importA = startImport(rootA, snapshotA.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await expect.poll(async () => (await readCapturedConfirmations()).length).toBe(1);
  const importB = startImport(rootB, snapshotB.sourceSnapshotId);
  // 第二个请求到达后第一个对话框不被覆盖：队首仍是甲的确认。
  await expect.poll(async () => (await readCapturedConfirmations()).length).toBe(2);
  const [first, second] = await readCapturedConfirmations();
  expect(first.operationId).toBe(importA.operationId);
  expect(second.operationId).toBe(importB.operationId);
  await expect(confirmDialog()).toBeVisible();
  expect(counts.posts).toBe(0);

  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const publishedA = await importA.run;
  expect(publishedA.outcome).toBe("published");
  // 乙的确认排队浮现，独立应答。
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  expect((await importB.run).outcome).toBe("cancelled");
  expect(counts.posts).toBe(1);
  expect(await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root: rootB })).toEqual([]);
});

test("pdf-import 真实 Electron 确认期间重载 renderer：操作被拒绝不挂起，零 POST", async () => {
  const root = await createCoreProject("重载拒绝");
  const snapshot = await snapshotPdf(root);
  const { run } = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Paper30Min" })).toBeVisible({ timeout: 30000 });
  const result = await run;
  expect(result.outcome).toBe("cancelled");
  expect(counts.posts).toBe(0);
  expect(await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root })).toEqual([]);
  // 重载后新导入不受影响。
  const retry = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  expect((await retry.run).outcome).toBe("published");
});

test("pdf-import 真实 Electron 等待确认时退出：shutdown 拒绝确认并等待落定，零 POST", async () => {
  const root = await createCoreProject("确认中退出");
  const snapshot = await snapshotPdf(root);
  const { run } = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  const settled = run.then(
    (result) => ({ ok: true as const, result }),
    (error: Error) => ({ ok: false as const, message: error.message }),
  );
  await quitDesktop();
  // 操作必须先落定（拒绝或进程退出错误），不得永久挂起；零 POST。
  const outcome = await settled;
  if (outcome.ok) expect(outcome.result.outcome).toBe("cancelled");
  else expect(outcome.message).toMatch(/工程进程|closed/);
  expect(counts.posts).toBe(0);

  await launch();
  const opened = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  expect(opened.manifest.paper.currentRevision).toBeNull();
  expect(await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root })).toEqual([]);
});

test("pdf-import 真实 Electron 查询中退出：任务保留 querying 可恢复，退出零新增 POST", async () => {
  const root = await createCoreProject("查询中退出");
  const snapshot = await snapshotPdf(root);
  const { run } = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  holdQueries = true;
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  await expect
    .poll(async () => {
      const tasks = await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root });
      return tasks[0]?.phase ?? "";
    })
    .toBe("querying");
  const postsBefore = counts.posts;
  const settled = run.then(
    (result) => ({ ok: true as const, result }),
    (error: Error) => ({ ok: false as const, message: error.message }),
  );
  await quitDesktop();
  const outcome = await settled;
  if (outcome.ok) {
    expect(outcome.result.outcome === "stopped" || outcome.result.outcome === "incomplete").toBe(true);
    if (outcome.result.outcome === "stopped" || outcome.result.outcome === "incomplete")
      expect(outcome.result.task.phase).toBe("stopped");
  } else expect(outcome.message).toMatch(/工程进程|closed/);
  expect(counts.posts).toBe(postsBefore);

  // 重开恢复：沿用原任务号，只查询下载，不重传。
  holdQueries = false;
  for (const release of heldQueries.splice(0)) release();
  await launch();
  await saveParsingSettings();
  const tasks = await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root });
  expect(tasks).toHaveLength(1);
  const resumed = await invoke<PdfImportCommandResult>({
    type: "corePdfResume",
    root,
    parseBatchId: tasks[0].parseBatchId,
    operationId: nextOperation(),
  });
  expect(resumed.outcome).toBe("published");
  expect(counts.posts).toBe(postsBefore);
});

test("pdf-import 真实 Electron 下载中退出：任务保留可恢复，退出零新增 POST", async () => {
  const root = await createCoreProject("下载中退出");
  const snapshot = await snapshotPdf(root);
  const { run } = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  holdDownloads = true;
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  await expect.poll(async () => counts.downloads).toBe(1);
  const postsBefore = counts.posts;
  const settled = run.then(
    (result) => ({ ok: true as const, result }),
    (error: Error) => ({ ok: false as const, message: error.message }),
  );
  await quitDesktop();
  const outcome = await settled;
  if (outcome.ok) {
    expect(outcome.result.outcome === "stopped" || outcome.result.outcome === "incomplete").toBe(true);
    if (outcome.result.outcome === "stopped" || outcome.result.outcome === "incomplete")
      expect(["stopped", "querying", "downloading"]).toContain(outcome.result.task.phase);
  } else expect(outcome.message).toMatch(/工程进程|closed/);
  expect(counts.posts).toBe(postsBefore);

  holdDownloads = false;
  for (const release of heldDownloads.splice(0)) release();
  await launch();
  await saveParsingSettings();
  const tasks = await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root });
  expect(tasks).toHaveLength(1);
  const resumed = await invoke<PdfImportCommandResult>({
    type: "corePdfResume",
    root,
    parseBatchId: tasks[0].parseBatchId,
    operationId: nextOperation(),
  });
  expect(resumed.outcome).toBe("published");
  expect(counts.posts).toBe(postsBefore);
});

test("pdf-import 真实 Electron 缺失图片仍发布并携带 warning；缺页拒绝且 current 不推进", async () => {
  const root = await createCoreProject("缺图缺页");
  const snapshot = await snapshotPdf(root);
  // 正文引用图片但资源 404：成为可读占位，局部失败不阻断全文发布，warnings 非空。
  results[0] = () =>
    parseResponse("Second page text", {
      pages: [
        vendorPage([block(0, "First page paragraph"), block(1, "Before ![Figure B](imgs/lost.png) after.")], {
          images: { "imgs/lost.png": `${endpoint}/missing-asset` },
        }),
        vendorPage([block(0, "Second page text")]),
      ],
    });
  const first = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const published = await first.run;
  expect(published.outcome).toBe("published");
  if (published.outcome !== "published") throw new Error("missing image blocked publication");
  expect(published.warnings.some((warning) => warning.code === "pdf-convert-figure-missing")).toBe(true);

  // 缺页（响应只含 1 页，父 PDF 为 2 页）：incomplete，current 不推进。
  results.push(() =>
    parseResponse("Second page text v2", {
      pages: [vendorPage([block(0, "Only page text")])],
    }),
  );
  const reparse = invoke<PdfReparseCommandResult>({
    type: "corePdfReparse",
    root,
    sourceSnapshotId: snapshot.sourceSnapshotId,
    baseRevision: published.revision.revisionId,
    operationId: nextOperation(),
  });
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const incomplete = await reparse;
  expect(incomplete.outcome).toBe("incomplete");
  if (incomplete.outcome !== "incomplete") throw new Error("page mismatch did not fail");
  expect(incomplete.diagnostic.code).toBe("parse-page-count-mismatch");
  const opened = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  expect(opened.manifest.paper.currentRevision).toBe(published.revision.revisionId);
});

test("pdf-import 真实 Electron 用户核验：未确认拒绝，显式确认后建立并读回记录", async () => {
  const root = await createCoreProject("用户核验");
  const snapshot = await snapshotPdf(root);
  const first = startImport(root, snapshot.sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  await page.getByRole("button", { name: "确认上传并解析" }).click();
  const published = await first.run;
  expect(published.outcome).toBe("published");
  if (published.outcome !== "published") throw new Error("seed import did not publish");
  const tree = await readTree(root, published.revision.revisionId);
  const sentenceId = firstSentence(tree);
  const anchor = {
    kind: "sentence",
    unitId: tree.sentences[sentenceId].unitId,
    sentenceId,
  };
  await expect(
    invoke({
      type: "corePdfVerify",
      root,
      expectedRevisionId: published.revision.revisionId,
      anchor,
      actor: { kind: "user", confirmed: false },
    }),
  ).rejects.toThrow(/确认/);
  expect(
    await query({
      type: "corePdfReadVerification",
      root,
      revisionId: published.revision.revisionId,
    }),
  ).toEqual([]);

  const record = await invoke<VerificationRecord>({
    type: "corePdfVerify",
    root,
    expectedRevisionId: published.revision.revisionId,
    anchor,
    actor: { kind: "user", confirmed: true },
  });
  expect(record.coverage.length).toBeGreaterThan(0);
  expect(record.coverage.every((entry) => entry.validity === "verified")).toBe(true);
  const records = await query<VerificationRecord[]>({
    type: "corePdfReadVerification",
    root,
    revisionId: published.revision.revisionId,
  });
  expect(records).toHaveLength(1);
  expect(records[0].verificationId).toBe(record.verificationId);
});

test("pdf-import R3 close 等待确认时关闭工程，迟到同意不上传，重开仍可恢复", async () => {
  await captureConfirmations();
  const root = await createFromHome();
  const [{ operationId, confirmationId }] = await readCapturedConfirmations();
  const status = () => query<{ phase: string }>({ type: "coreTaskStatus", operationId });
  expect(await status()).toMatchObject({ phase: "confirming" });
  const claim = () => withProjectWriteLock(root, async () => true, "operation");
  await expect(claim()).rejects.toThrow(/占用/);
  const started = performance.now();
  await invoke({ type: "closeProject", root });
  const elapsedMs = performance.now() - started;
  const phase = (await status()).phase;
  const pending = Number(
    ["preparing", "confirming", "running", "committing", "cancelling", "recovering"].includes(phase),
  );
  await expect(claim()).resolves.toBe(true);
  const postsAtClose = counts.posts;
  const reopened = await invoke({ type: "open", root });
  expect(reopened).toMatchObject({ session: { state: "recovery" }, pdfSourceSnapshotId: expect.any(String) });
  await replyConfirmation(operationId, confirmationId, true);
  const parsed = await query<PdfParseTaskRecord[]>({ type: "corePdfTasks", root });
  console.log(
    "R3_CLOSE",
    JSON.stringify({ scenario: "pdf", elapsedMs, pending, reopenPosts: counts.posts - postsAtClose, phase }),
  );
  expect(phase).toBe("cancelled");
  expect(parsed).toEqual([]);
  expect(counts.posts).toBe(0);

  await page.getByRole("button", { name: "所有工程", exact: true }).click();
  const warning = page.getByRole("dialog", { name: "工作区未能保存" });
  await expect(warning).toContainText("尚未保存的更改");
  await warning.getByRole("button", { name: "仍然离开" }).click();
  await expect(page.getByRole("heading", { name: "Paper30Min" })).toBeVisible();
  expect(counts.posts).toBe(0);
});

test("pdf-import 关闭队首工程只撤销它的上传确认，第二个工程仍可单独同意", async () => {
  await captureConfirmations();
  const a = await createCoreProject("关闭甲");
  const b = await createCoreProject("保留乙");
  const first = startImport(a, (await snapshotPdf(a)).sourceSnapshotId);
  await expect(confirmDialog()).toBeVisible();
  const second = startImport(b, (await snapshotPdf(b)).sourceSnapshotId);
  await expect.poll(async () => (await readCapturedConfirmations()).length).toBe(2);
  await invoke({ type: "closeProject", root: a });
  expect((await first.run).outcome).toBe("cancelled");
  expect(counts.posts).toBe(0);
  await expect(confirmDialog()).toBeVisible();
  await confirmDialog().getByRole("button", { name: "确认上传并解析" }).click();
  await expect(confirmDialog()).toHaveCount(0);
  expect((await second.run).outcome).toBe("published");
  expect(counts.posts).toBe(1);
});
