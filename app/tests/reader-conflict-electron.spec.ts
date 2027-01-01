import { readerAction } from "./reader-actions";
// 来源候选冲突宿主真实 Electron 回归（SPEC-reader §9，paper-30min-qa3.4）：
// 受控 fixture 端点（回环 http）驱动检查更新→候选→逐项解决→发布全链路；
// 未解决不能发布，解决状态落盘，基线被推进时拒绝发布且保留解决结果；
// 发布成功后 reader 按新 revision 恢复正文。渲染进程零远端请求。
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
import { createServer, type Server } from "node:http";
import type {
  ArxivImportCommandResult,
  ProjectCommand,
  ProjectCoreSnapshot,
  ProjectQuery,
  ProjectRevisionRecord,
  SourceSnapshotRecord,
} from "../src/shared/contracts";
import type { DocumentTree } from "../src/shared/document/tree";
import { openWorkspace } from "../src/main/workspace-store";
import { absHtml } from "./fixtures/arxiv-abs";
import { latexmlDocument } from "./fixtures/arxiv-latexml";

const ID = "2401.01234";
const ABS_PATH = `/abs/${ID}v1`;
const HTML_PATH = `/html/${ID}v1`;
const FIG1_PATH = `/html/extracted/6543210/figures/overview.png`;
const FIG2_PATH = `/html/x2.png`;
const PNG1 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const PNG2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 4, 5, 6]);

let sandbox: string;
let desktop: ElectronApplication;
let desktopProcess: ReturnType<ElectronApplication["process"]>;
let page: Page;
let errors: string[];
let remotePageRequests: string[];
let server: Server | null = null;
let baseUrl = "";
let routes: Map<string, { bytes: Buffer; mime: string }>;
const requests: string[] = [];

function fullRoutes(): Map<string, { bytes: Buffer; mime: string }> {
  return new Map([
    [`/abs/${ID}`, { bytes: Buffer.from(absHtml({ id: ID, versions: [1, 2], latest: 2 })), mime: "text/html" }],
    [ABS_PATH, { bytes: Buffer.from(absHtml({ id: ID, versions: [1, 2], latest: 1 })), mime: "text/html" }],
    [`/abs/${ID}v2`, { bytes: Buffer.from(absHtml({ id: ID, versions: [1, 2], latest: 2 })), mime: "text/html" }],
    [HTML_PATH, { bytes: Buffer.from(latexmlDocument()), mime: "text/html" }],
    [
      `/html/${ID}v2`,
      {
        bytes: Buffer.from(
          latexmlDocument()
            .replace('content="2401.01234v1"', 'content="2401.01234v2"')
            .replace("We study energy and mass.", "We study energy and mass. source rewrite"),
        ),
        mime: "text/html",
      },
    ],
    [FIG1_PATH, { bytes: PNG1, mime: "image/png" }],
    [FIG2_PATH, { bytes: PNG2, mime: "image/png" }],
  ]);
}

async function startServer() {
  routes = fullRoutes();
  requests.length = 0;
  server = createServer((req, res) => {
    requests.push(req.url ?? "");
    const route = routes.get(req.url ?? "");
    if (!route) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, { "content-type": route.mime });
    res.end(route.bytes);
  });
  const listening = Promise.withResolvers<void>();
  server!.listen(0, "127.0.0.1", listening.resolve);
  await listening.promise;
  const address = server!.address();
  if (address === null || typeof address === "string") throw new Error("fixture 服务未监听端口");
  baseUrl = `http://127.0.0.1:${address.port}`;
}

async function stopServer() {
  if (!server) return;
  const closing = server;
  server = null;
  closing.closeAllConnections();
  const closed = Promise.withResolvers<void>();
  closing.close((error) => (error ? closed.reject(error) : closed.resolve()));
  await closed.promise;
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

test.beforeEach(async () => {
  errors = [];
  remotePageRequests = [];
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-reader-conflict-"));
  await startServer();
  await launch();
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

function invoke<T>(command: ProjectCommand): Promise<T> {
  return page.evaluate((c) => window.desktop.invoke(c), command) as Promise<T>;
}

function query<T>(request: ProjectQuery): Promise<T> {
  return page.evaluate((q) => window.desktop.query(q), request) as Promise<T>;
}

/** 导入 v1 并制造本地修正：摘要句被本地改写，与 v2 来源改写形成 content 冲突。 */
async function conflictedProject(name: string) {
  const imported = await invoke<ArxivImportCommandResult>({
    type: "coreArxivImport",
    parent: sandbox,
    name,
    input: `${ID}v1`,
    operationId: `op-${name}`,
    baseUrl,
  });
  expect(imported.ok, imported.ok ? "" : JSON.stringify(imported.diagnostic)).toBe(true);
  if (!imported.ok) throw new Error(imported.diagnostic.messageKey);
  const root = imported.root;
  const revision = imported.revision;
  const tree = await query<DocumentTree>({
    type: "coreReadDocument",
    root,
    revisionId: revision.revisionId,
    tree: "document",
  });
  const sourceBase = await query<DocumentTree>({
    type: "coreReadDocument",
    root,
    revisionId: revision.revisionId,
    tree: "source-base",
  });
  const unit = Object.values(tree.units).find((candidate) =>
    candidate.sentenceIds.some((id) =>
      tree.sentences[id].content.some((part) => part.kind === "text" && part.text.includes("We study energy")),
    ),
  )!;
  const sentenceId = unit.sentenceIds[0];
  tree.sentences[sentenceId].content = [{ kind: "text", text: "We study energy and mass. local rewrite" }];
  // 编辑提交携带基线全部受管资产。
  const revisionRecord = await query<ProjectRevisionRecord>({
    type: "coreReadRevision",
    root,
    revisionId: revision.revisionId,
  });
  const files: Record<string, Uint8Array> = {
    "document.json": new TextEncoder().encode(JSON.stringify(tree)),
    "source-base.json": new TextEncoder().encode(JSON.stringify(sourceBase)),
    "tombstones.json": new TextEncoder().encode("[]"),
    "changeset.json": new TextEncoder().encode(JSON.stringify({ baseRevision: revision.revisionId })),
  };
  for (const file of revisionRecord.files) {
    if (!file.path.startsWith("assets/")) continue;
    files[file.path] = new Uint8Array(await fs.readFile(path.join(root, revisionRecord.path, file.path)));
  }
  const edited = await page.evaluate<
    ProjectRevisionRecord,
    { root: string; baseRevision: string; sourceSnapshotId: string; files: Record<string, Uint8Array> }
  >(
    ({ root, baseRevision, sourceSnapshotId, files }) =>
      window.desktop.invoke({ type: "coreCommit", root, baseRevision, sourceSnapshotId, files }),
    { root, baseRevision: revision.revisionId, sourceSnapshotId: revision.sourceSnapshotId, files },
  );
  return { root, imported, edited };
}

async function openFolder(root: string) {
  await desktop.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, root);
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
}

async function conflictCount(host: Locator): Promise<number> {
  let count = 0;
  await expect
    .poll(async () => (count = await host.locator(".conflict-item").count()), { timeout: 30000 })
    .toBeGreaterThan(0);
  return count;
}

async function getUpdate(scope: Page | Locator = page) {
  const before = requests.length;
  await scope.getByRole("toolbar", { name: "内容操作" }).getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name: "检查来源更新" }).click();
  const result = scope.locator(".reader-update-status");
  await expect(result).toContainText(`${ID}v1`);
  const get = result.getByRole("button", { name: `获取 ${ID}v2` });
  await expect(get).toBeEnabled();
  expect(requests.slice(before)).toEqual([`/abs/${ID}`]);
  await expect(page.locator(".conflict-host")).toHaveCount(0);
  await get.click();
  await expect.poll(() => requests.slice(before)).toContain(`/html/${ID}v2`);
}

test("reader 冲突宿主：逐项解决前不能发布，采用 candidate 后发布并恢复新正文", async () => {
  const { root, edited } = await conflictedProject("冲突解决");
  await openFolder(root);
  const reader = page.locator(".full-reader");
  await expect(reader).toBeVisible();
  await expect(reader).toContainText("local rewrite");
  await getUpdate();
  const host = reader.locator(".conflict-host");
  await expect(host).toBeVisible({ timeout: 30000 });
  await expect(host.locator(".conflict-count")).toContainText("未解决");
  await expect(host).toContainText(`${ID}v2`);
  for (const [label, text] of [
    ["本地修正", "local rewrite"],
    ["来源变化", "source rewrite"],
  ]) {
    const details = host.locator("details").filter({ hasText: label });
    await details.locator("summary").click();
    await expect(details.getByText(text, { exact: false }).first()).toBeVisible();
    await details.locator("summary").click();
  }
  const items = host.locator(".conflict-item");
  const count = await conflictCount(host);
  // 冲突呈现 base/current/candidate 三方内容。
  const first = items.first();
  await expect(first).toContainText("内容冲突");
  await expect(first.locator(".conflict-sides")).toContainText("local rewrite");
  await expect(first.locator(".conflict-sides")).toContainText("source rewrite");
  // 未解决时发布按钮禁用。
  const publishButton = host.getByRole("button", { name: "发布候选为新 current" });
  await expect(publishButton).toBeDisabled();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 780 });
  await expect.poll(() => host.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect
    .poll(() => first.locator(".conflict-sides").evaluate((el) => el.scrollWidth <= el.clientWidth))
    .toBe(true);
  // 逐项解决：全部采用 candidate。
  for (let index = 0; index < count; index++) {
    const item = items.nth(index);
    await item.getByRole("button", { name: "采用 candidate" }).click();
    await expect(item.getByRole("button", { name: "采用 candidate", pressed: true })).toBeDisabled();
    await expect(item.getByRole("button", { name: "保留 current", pressed: false })).toBeEnabled();
    await expect(item.locator(".conflict-state")).toHaveText("已选择：采用 candidate");
  }
  await expect(host.locator(".conflict-count")).toContainText("未解决 0");
  await expect(publishButton).toBeEnabled();
  await page.screenshot({ path: "test-results/reader-conflict-narrow.png" });
  await page.setViewportSize({ width: 1440, height: 960 });
  // 解决期间 current 未被推进。
  const during = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  expect(during.currentRevision?.revisionId).toBe(edited.revisionId);
  // 阅读流预览可见。
  await host.getByRole("button", { name: "预览发布后阅读流" }).click();
  await expect(host.locator(".conflict-order-preview")).toBeVisible();
  await publishButton.click();
  await expect(host).toHaveCount(0);
  // 发布后正文恢复为 candidate 内容，本地改写被显式替换。
  await expect(reader).toContainText("source rewrite", { timeout: 30000 });
  await expect(reader).not.toContainText("local rewrite");
  const after = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  expect(after.currentRevision?.revisionId).not.toBe(edited.revisionId);
  const published = await query<SourceSnapshotRecord>({
    type: "coreReadSource",
    root,
    sourceSnapshotId: after.currentRevision!.sourceSnapshotId,
  });
  expect(published).toMatchObject({ kind: "arxiv", baseId: ID, version: 2 });
  await page.screenshot({ path: "test-results/reader-conflict-published.png", fullPage: false });
});

test("reader 冲突宿主：保留 current 的解决落盘，重开候选后状态仍在", async () => {
  const { root, edited } = await conflictedProject("解决保留");
  await openFolder(root);
  const reader = page.locator(".full-reader");
  await getUpdate();
  const host = reader.locator(".conflict-host");
  await expect(host).toBeVisible({ timeout: 30000 });
  await conflictCount(host);
  const first = host.locator(".conflict-item").first();
  const conflictId = await first.getAttribute("data-conflict-id");
  await first.getByRole("button", { name: "保留 current" }).click();
  await expect(first.getByRole("button", { name: "保留 current", pressed: true })).toBeDisabled();
  await expect(first.locator(".conflict-state")).toContainText("保留 current");
  await host.getByRole("button", { name: "返回阅读" }).click();
  await expect(host).toHaveCount(0);
  await getUpdate();
  await expect(host.locator(`[data-conflict-id="${conflictId}"] .conflict-state`)).toContainText("保留 current");
  await host.getByRole("button", { name: "返回阅读" }).click();
  await closeDesktopForCleanup();
  await launch();
  await openFolder(root);
  await expect(page.locator(".full-reader")).toContainText("local rewrite");
  const before = requests.length;
  await readerAction(page, "离线重转快照");
  const dialog = page.getByRole("dialog", { name: "离线重转快照" });
  await expect(dialog).toContainText(`${ID}v1`);
  await dialog.getByRole("button", { name: new RegExp(`${ID}v2`) }).click();
  const reopened = page.locator(".conflict-host");
  await expect(reopened).toBeVisible({ timeout: 30000 });
  expect(requests).toHaveLength(before);
  const same = reopened.locator(`[data-conflict-id="${conflictId}"]`);
  await expect(same.getByRole("button", { name: "保留 current", pressed: true })).toBeDisabled();
  await expect(same.locator(".conflict-state")).toContainText("保留 current");
  // current 仍是本地修正版本。
  const current = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  expect(current.currentRevision?.revisionId).toBe(edited.revisionId);
});

test("reader 获取拒绝混版，重试只取选定的版本，断网后仍可重转", async () => {
  const { root, edited } = await conflictedProject("锁定版本");
  await openFolder(root);
  await expect(page.locator(".full-reader")).toContainText("local rewrite");
  const html = `/html/${ID}v2`;
  const expected = routes.get(html)!;
  routes.set(html, routes.get(HTML_PATH)!);
  await getUpdate();
  const status = page.locator(".reader-update-status");
  await expect(status).toContainText("与指定版本不符");
  await expect(page.locator(".conflict-host")).toHaveCount(0);
  routes.set(html, expected);
  routes.set(`/abs/${ID}`, { bytes: Buffer.from(absHtml({ id: ID, versions: [1, 2, 3] })), mime: "text/html" });
  const before = requests.length;
  await status.getByRole("button", { name: "重试更新" }).click();
  const host = page.locator(".conflict-host");
  await expect(host).toContainText("source rewrite");
  expect(requests.slice(before).filter((url) => url.startsWith("/abs/") || url.startsWith("/html/" + ID))).toEqual([
    `/abs/${ID}v2`,
    html,
  ]);
  await host.getByRole("button", { name: "返回阅读" }).click();
  await stopServer();
  await readerAction(page, "离线重转快照");
  await page
    .getByRole("dialog", { name: "离线重转快照" })
    .getByRole("button", { name: new RegExp(`${ID}v2`) })
    .click();
  await expect(host).toContainText("source rewrite");
  expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).currentRevision?.revisionId).toBe(
    edited.revisionId,
  );
});

test("reader 撤稿只读版本信息，同版刷新复用快照，来源变化后可再取同一候选", async () => {
  const { root, edited } = await conflictedProject("刷新同版");
  await openFolder(root);
  await expect(page.locator(".full-reader")).toContainText("local rewrite");
  routes.set(`/abs/${ID}`, {
    bytes: Buffer.from(absHtml({ id: ID, versions: [1, 2], withdrawn: [2] })),
    mime: "text/html",
  });
  const start = requests.length;
  await readerAction(page, "检查来源更新");
  const status = page.locator(".reader-update-status");
  await expect(status).toContainText(`${ID}v2 已撤稿`);
  await expect(status.getByRole("button", { name: /获取/ })).toHaveCount(0);
  expect(requests.slice(start)).toEqual([`/abs/${ID}`]);
  const snapshots = () => fs.readdir(path.join(root, "sources"));
  const initial = await snapshots();
  await readerAction(page, "联网刷新当前版本");
  await expect(status).toContainText("来源内容未变化");
  expect(await snapshots()).toEqual(initial);
  expect(requests.slice(start)).toContain(HTML_PATH);
  routes.set(HTML_PATH, {
    bytes: Buffer.from(latexmlDocument().replace("We study energy and mass.", "Changed at same version.")),
    mime: "text/html",
  });
  const host = page.locator(".conflict-host");
  for (let attempt = 0; attempt < 2; attempt++) {
    await readerAction(page, "联网刷新当前版本");
    await expect(host).toContainText(`${ID}v1`);
    await expect(host).toContainText("Changed at same version.");
    await expect(host).toContainText("local rewrite");
    expect(await snapshots()).toHaveLength(initial.length + 1);
    await host.getByRole("button", { name: "返回阅读" }).click();
  }
  expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).currentRevision?.revisionId).toBe(
    edited.revisionId,
  );
  expect(requests.slice(start).filter((url) => url.startsWith("/html/" + ID))).toEqual([
    HTML_PATH,
    HTML_PATH,
    HTML_PATH,
  ]);
  expect(requests.some((url) => url.includes("/pdf/"))).toBe(false);
});

test("reader 冲突宿主：发布前 current 被推进时拒绝，解决结果保留，正文仍可读", async () => {
  const { root, edited } = await conflictedProject("基线拒绝");
  await openFolder(root);
  const reader = page.locator(".full-reader");
  await getUpdate();
  await expect(reader).toBeVisible({ timeout: 30000 });
  const host = reader.locator(".conflict-host");
  await expect(host).toBeVisible({ timeout: 30000 });
  const items = host.locator(".conflict-item");
  await expect(items.first()).toBeVisible();
  const count = await conflictCount(host);
  // 逐项解决并等待落盘呈现：慢 runner 上不得把未消费的点击当成已解决。
  for (let index = 0; index < count; index++) {
    await items.nth(index).getByRole("button", { name: "保留 current" }).click();
    await expect(items.nth(index).getByRole("button", { name: "保留 current", pressed: true })).toBeDisabled();
  }
  await expect(host.getByRole("button", { name: "发布候选为新 current" })).toBeEnabled();
  // 另一操作经 IPC 推进 current。
  const tree = await query<DocumentTree>({
    type: "coreReadDocument",
    root,
    revisionId: edited.revisionId,
    tree: "document",
  });
  const sourceBase = await query<DocumentTree>({
    type: "coreReadDocument",
    root,
    revisionId: edited.revisionId,
    tree: "source-base",
  });
  const revisionRecord = await query<ProjectRevisionRecord>({
    type: "coreReadRevision",
    root,
    revisionId: edited.revisionId,
  });
  const files: Record<string, Uint8Array> = {
    "document.json": new TextEncoder().encode(JSON.stringify(tree)),
    "source-base.json": new TextEncoder().encode(JSON.stringify(sourceBase)),
    "tombstones.json": new TextEncoder().encode("[]"),
    "changeset.json": new TextEncoder().encode(JSON.stringify({ baseRevision: edited.revisionId })),
  };
  for (const file of revisionRecord.files) {
    if (!file.path.startsWith("assets/")) continue;
    files[file.path] = new Uint8Array(await fs.readFile(path.join(root, revisionRecord.path, file.path)));
  }
  const advanced = await page.evaluate<
    ProjectRevisionRecord,
    { root: string; baseRevision: string; sourceSnapshotId: string; files: Record<string, Uint8Array> }
  >(
    ({ root, baseRevision, sourceSnapshotId, files }) =>
      window.desktop.invoke({ type: "coreCommit", root, baseRevision, sourceSnapshotId, files }),
    { root, baseRevision: edited.revisionId, sourceSnapshotId: revisionRecord.sourceSnapshotId, files },
  );
  await expect(reader).toHaveAttribute("data-revision-id", advanced.revisionId, { timeout: 15000 });
  await expect(host.getByRole("button", { name: "发布候选为新 current" })).toBeEnabled();
  await host.getByRole("button", { name: "发布候选为新 current" }).click();
  await expect(host.locator(".conflict-error").filter({ hasText: "已被另一操作推进" })).toBeVisible();
  await expect(host.locator(".conflict-error").filter({ hasText: "baseMismatch" })).toBeVisible();
  await expect(host.getByRole("button", { name: "保留 current", pressed: true })).toHaveCount(count);
  // current 是外部推进结果，正文仍可读。
  const current = await query<ProjectCoreSnapshot>({ type: "coreOpen", root });
  expect(current.currentRevision?.revisionId).toBe(advanced.revisionId);
  await expect(reader).toContainText("local rewrite");
  await desktop.close();
  await launch();
  await openFolder(root);
  await page.getByRole("button", { name: /继续处理来源冲突/ }).click();
  const stale = page.getByRole("dialog", { name: "来源冲突草稿无法直接恢复" });
  await expect(stale).toContainText("保留本地正文");
  await expect(stale.getByLabel("原来源候选").first()).toHaveValue(/source rewrite/);
  await expect(page.getByRole("button", { name: "发布候选为新 current" })).toHaveCount(0);
  expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).currentRevision?.revisionId).toBe(
    advanced.revisionId,
  );
});

test("B7 来源冲突取消、保留、重开与明确放弃，均不改当前正文", async () => {
  const { root, edited } = await conflictedProject("来源草稿");
  await openFolder(root);
  await getUpdate();
  const host = () => page.locator(".conflict-host");
  await host().getByRole("button", { name: "采用 candidate" }).first().click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "继续编辑" }).click();
  await expect(host().getByRole("button", { name: "采用 candidate", pressed: true }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "保留并关闭" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(host()).toHaveCount(0);
  await desktop.close();
  await launch();
  await openFolder(root);
  const resume = page.getByRole("button", { name: /继续处理来源冲突/ });
  await resume.click();
  await expect(host().getByRole("button", { name: "采用 candidate", pressed: true }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "放弃并关闭" }).click();
  await expect(resume).toHaveCount(0);
  await getUpdate();
  await expect(host().locator(".conflict-state").first()).toHaveText("未解决");
  expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).currentRevision?.revisionId).toBe(
    edited.revisionId,
  );
});

for (const closeWith of ["返回阅读", "保留并关闭", "放弃并关闭"]) {
  test(`B7 来源冲突${closeWith}保存失败时保留本视图选择供取回和重试`, async () => {
    const { root, edited } = await conflictedProject("来源草稿保存失败");
    await openFolder(root);
    await getUpdate();
    const host = page.locator(".conflict-host");
    const item = host.locator(".conflict-item").first();
    const current = item.getByRole("button", { name: "保留 current" });
    const candidate = item.getByRole("button", { name: "采用 candidate" });
    const conflictId = await item.getAttribute("data-conflict-id");
    if (!conflictId) throw new Error("没有可解决的冲突");
    async function recordedChoice() {
      const { recovery } = await openWorkspace(root, edited.projectId);
      if (recovery.status !== "ready") return "not-ready";
      const draft = recovery.layout.drafts?.find(({ kind }) => kind === "source");
      return draft && (JSON.parse(draft.payload) as { resolutions: Record<string, string> }).resolutions[conflictId!];
    }
    async function closePreview() {
      if (closeWith !== "返回阅读") await page.keyboard.press("Escape");
      await page.getByRole("button", { name: closeWith, exact: true }).click();
    }

    await current.click();
    await expect(current).toHaveAttribute("aria-pressed", "true");
    await expect.poll(recordedChoice).toBe("current");
    const workspace = path.join(root, ".paper30min/workspace");
    const pointer = path.join(workspace, "current.json");
    const sessions = path.join(workspace, "sessions");
    const backup = path.join(workspace, "sessions-backup");
    const previous = await fs.readFile(pointer, "utf8");
    await fs.rename(sessions, backup);
    await fs.writeFile(sessions, "workspace blocked");
    try {
      await candidate.click();
      await expect(candidate).toHaveAttribute("aria-pressed", "true");
      await closePreview();
      await expect(host).toBeVisible();
      await expect(host.getByRole("alert")).toContainText("保存来源冲突草稿失败");
      await expect(candidate).toHaveAttribute("aria-pressed", "true");
      const payload = host.getByLabel("来源冲突草稿");
      await expect(payload).toHaveValue(/source rewrite/);
      expect(JSON.parse(await payload.inputValue())).toMatchObject({ resolutions: { [conflictId]: "candidate" } });
      await expect(host.getByRole("button", { name: "复制草稿" })).toBeEnabled();
      expect(await fs.readFile(pointer, "utf8")).toBe(previous);
    } finally {
      await fs.unlink(sessions);
      await fs.rename(backup, sessions);
    }
    if (closeWith !== "放弃并关闭") expect(await recordedChoice()).toBe("current");
    await closePreview();
    await expect(host).toHaveCount(0);
    await expect.poll(recordedChoice).toBe(closeWith === "放弃并关闭" ? undefined : "candidate");
    await desktop.close();
    await launch();
    await openFolder(root);
    if (closeWith === "放弃并关闭") {
      await expect(page.getByRole("button", { name: /继续处理来源冲突/ })).toHaveCount(0);
      await getUpdate();
    } else await page.getByRole("button", { name: /继续处理来源冲突/ }).click();
    const reopened = page.locator(".conflict-host");
    await expect(reopened).toBeVisible({ timeout: 30000 });
    await expect(
      reopened.locator(`[data-conflict-id="${conflictId}"]`).getByRole("button", { name: "采用 candidate" }),
    ).toHaveAttribute("aria-pressed", closeWith === "放弃并关闭" ? "false" : "true");
    expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).currentRevision?.revisionId).toBe(
      edited.revisionId,
    );
  });
}

test("B7 双视图独立保留来源选择，明确放弃一份后重启仍可恢复另一份", async () => {
  const { root, edited } = await conflictedProject("双视图来源草稿");
  await openFolder(root);
  const left = () => page.getByRole("region", { name: "左侧窗格" });
  const right = () => page.getByRole("region", { name: "右侧窗格" });
  const resume = (pane: Locator) => pane.getByRole("button", { name: /继续处理来源冲突/ });
  const host = page.locator(".conflict-host");
  await getUpdate();
  await host.getByRole("button", { name: "保留 current" }).first().click();
  await expect(host.getByRole("button", { name: "保留 current", pressed: true }).first()).toBeVisible();
  await host.getByRole("button", { name: "返回阅读" }).click();
  await expect(host).toHaveCount(0);
  await left().getByRole("toolbar", { name: "内容操作" }).getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name: "在新视图中打开" }).click();
  await expect(right().locator(".full-reader")).toContainText("local rewrite");
  await expect(resume(right())).toHaveCount(0);
  await getUpdate(right());
  await expect(host.locator(".conflict-state").first()).toHaveText("未解决");
  await host.getByRole("button", { name: "采用 candidate" }).first().click();
  await expect(host.getByRole("button", { name: "采用 candidate", pressed: true }).first()).toBeVisible();
  async function choices() {
    const { recovery } = await openWorkspace(root, edited.projectId);
    return recovery.status === "ready"
      ? recovery.layout.drafts
          ?.filter(({ kind }) => kind === "source")
          .map(({ payload }) =>
            Object.values((JSON.parse(payload) as { resolutions: Record<string, string> }).resolutions).join(","),
          )
          .sort()
      : null;
  }
  await expect.poll(choices).toEqual(["candidate", "current"]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "放弃并关闭" }).click();
  await expect(host).toHaveCount(0);
  await expect(resume(right())).toHaveCount(0);
  await expect(resume(left())).toBeVisible();
  await expect.poll(choices).toEqual(["current"]);
  await desktop.close();
  await launch();
  await openFolder(root);
  await expect(resume(right())).toHaveCount(0);
  await resume(left()).click();
  await expect(
    page.locator(".conflict-host").getByRole("button", { name: "保留 current", pressed: true }).first(),
  ).toBeVisible();
  expect((await query<ProjectCoreSnapshot>({ type: "coreOpen", root })).currentRevision?.revisionId).toBe(
    edited.revisionId,
  );
});
