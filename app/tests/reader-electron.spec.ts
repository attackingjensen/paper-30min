import { readerAction, selectCorrectionUnit } from "./reader-actions";
// 真实 Electron Full 阅读器回归（SPEC-reader Testing Strategy，paper-30min-qa3.1）：
// 正文只来自 current revision 的 document.json，资产经 paper30min 协议受管读取。
// 恶意内容用例记录全部网络请求与 pageerror，断言零远端副作用。
import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import type {
  ProjectCommand,
  ProjectCoreSnapshot,
  ProjectQuery,
  ProjectRevisionRecord,
  SourceSnapshotRecord,
} from "../src/shared/contracts";
import type { DocumentTree } from "../src/shared/document/tree";
import { complexFiles, sha256 } from "./fixtures/reader/complex-files";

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
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-reader-electron-"));
  await launch();
});

test.afterEach(async () => {
  try {
    expect(errors).toEqual([]);
  } finally {
    await closeDesktopForCleanup();
    // The sandbox is an exclusively created test directory, never a user-selected path.
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

function invoke<T>(command: ProjectCommand): Promise<T> {
  return page.evaluate((c) => window.desktop.invoke(c), command) as Promise<T>;
}

function query<T>(request: ProjectQuery): Promise<T> {
  return page.evaluate((q) => window.desktop.query(q), request) as Promise<T>;
}

const create = (name: string) => invoke<ProjectCoreSnapshot>({ type: "coreCreate", parent: sandbox, name });

async function publishSource(root: string, files: Record<string, Uint8Array>, metadata?: Record<string, unknown>) {
  return page.evaluate(
    ({ root, files, metadata }) => window.desktop.invoke({ type: "corePublishSource", root, files, metadata }),
    { root, files, metadata },
  ) as Promise<SourceSnapshotRecord>;
}

async function commit(
  root: string,
  baseRevision: string | null,
  sourceSnapshotId: string,
  files: Record<string, Uint8Array>,
) {
  return page.evaluate(
    ({ root, baseRevision, sourceSnapshotId, files }) =>
      window.desktop.invoke({ type: "coreCommit", root, baseRevision, sourceSnapshotId, files }),
    { root, baseRevision, sourceSnapshotId, files },
  ) as Promise<ProjectRevisionRecord>;
}

async function complexProject(name: string, paragraphs = 0) {
  const created = await create(name);
  const paperId = created.manifest.paper.id;
  const source = await publishSource(
    created.root,
    {
      "document.html": new TextEncoder().encode("<html>paper</html>"),
    },
    { kind: "arxiv", canonicalId: "2401.00001v1", title: "Reading Energy", authors: ["Author, A."] },
  );
  const { tree, ids, files } = complexFiles(paperId, paragraphs);
  const revision = await commit(created.root, null, source.sourceSnapshotId, files);
  return { created, revision, tree, ids, files };
}

async function openFolder(root: string) {
  await desktop.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, root);
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
}

test("双开正文在副本中跳到脚注，原页仍停在引文处，普通打开复用当前栏", async () => {
  const { created, ids } = await complexProject("并排脚注");
  await page.setViewportSize({ width: 1660, height: 730 });
  await openFolder(created.root);
  const left = page.getByRole("region", { name: "左侧窗格" });
  const right = page.getByRole("region", { name: "右侧窗格" });
  const intro = left.locator(`[data-unit-id="${ids.intro}"]`);
  await intro.evaluate((node) => {
    const container = node.closest("main")!;
    const top = container.querySelector('[role="toolbar"]')!.getBoundingClientRect().bottom;
    container.scrollTop += node.getBoundingClientRect().top - top;
  });
  const top = () => intro.evaluate((node) => Math.round(node.getBoundingClientRect().top));
  const before = await top();
  await expect(left.getByRole("button", { name: "脚注 1" })).toBeInViewport();
  await left.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name: "在新视图中打开" }).press("Enter");
  await expect(right.getByRole("main")).toBeFocused();
  await expect.poll(top).toBe(before);
  await right.getByRole("button", { name: "脚注 1" }).click();
  const note = right.locator(`[data-unit-id="${ids.footnote}"]`);
  await expect(note).toBeFocused();
  await expect(note).toBeInViewport();
  await expect(left.locator(`[data-unit-id="${ids.footnote}"]`)).not.toBeInViewport();
  await page.getByRole("button", { name: "原始论文", exact: true }).click();
  await expect(right.getByRole("main")).toBeFocused();
  await expect(note).toBeInViewport();
  await expect.poll(top).toBe(before);
  await expect(page.getByRole("tab", { name: "原始论文" })).toHaveCount(2);
});

test("reader Full 正文经真实 Electron 渲染全部章节、公式、表格、图片、脚注与参考文献", async () => {
  const { created, ids } = await complexProject("全文工程");
  await openFolder(created.root);

  const reader = page.locator(".full-reader");
  await expect(reader).toBeVisible();
  // 来源标题与作者来自已验证快照元数据。
  await expect(reader.getByRole("heading", { level: 1 })).toHaveText("Reading Energy");
  await expect(reader.locator(".reader-authors")).toContainText("Author, A.");
  // 章节与附录标题全部出现，顺序正确。
  await expect(reader.getByRole("heading", { name: "2 方法" })).toBeVisible();
  await expect(reader.getByRole("heading", { name: "附录 A 证明" })).toBeVisible();
  // 摘要、脚注、参考文献单元按稳定 ID 锚定。
  await expect(reader.locator(`[data-unit-id="${ids.abstract}"]`)).toContainText("We study reading.");
  await expect(reader.locator(`[data-unit-id="${ids.footnote}"]`)).toContainText("Footnote body");
  await expect(reader.locator(`[data-unit-id="${ids.reference}"]`)).toContainText("Journal of Reading");
  // 行内与独立公式经 KaTeX 渲染；失败公式保留来源与诊断，不留空白。
  await expect(reader.locator(`[data-atom-id="${ids.inlineMath}"] .katex`)).toBeVisible();
  await expect(reader.locator(`[data-block-id="${ids.displayFormula}"] .katex`)).toBeVisible();
  const failed = reader.locator(`[data-block-id="${ids.failedFormula}"]`);
  await expect(failed.locator(".reader-formula-source")).toContainText("\\frac{1{");
  await expect(failed.locator(".reader-warning")).toBeVisible();
  // MathML 公式按消毒内容渲染。
  await expect(reader.locator(`[data-block-id="${ids.mathmlFormula}"] math`)).toBeVisible();
  // 表格：caption、跨度与单元锚点。
  const table = reader.locator(`[data-block-id="${ids.table}"]`);
  await expect(table.locator("caption")).toContainText("Table 1");
  await expect(table.locator(`[data-unit-id="${ids.cellSpan}"]`)).toHaveAttribute("rowspan", "2");
  await expect(table.locator(`[data-unit-id="${ids.cellValue}"]`)).toHaveAttribute("colspan", "2");
  // 图片：本地资产真实加载；缺图保留警告占位。
  const figure = reader.locator(`[data-block-id="${ids.figure}"] img`);
  await expect(figure).toBeVisible();
  await expect.poll(() => figure.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(reader.locator(`[data-block-id="${ids.figure}"] figcaption`)).toContainText("Figure 1");
  await expect(reader.locator(`[data-block-id="${ids.missingFigure}"] .reader-warning`)).toContainText(
    "来源图片未随快照保存",
  );
  // raw block：消毒 HTML、文本与结构限制可见。
  const raw = reader.locator(`[data-block-id="${ids.rawBlock}"]`);
  await expect(raw.locator("blockquote")).toContainText("Quoted source line.");
  await expect(raw.locator(".reader-raw-limit")).toContainText("白名单投影");
  // 代码样 raw 保留空白与顺序。
  await expect(reader.locator(`[data-block-id="${ids.codeRaw}"] pre`)).toContainText("return x + 1");
  await page.screenshot({ path: "test-results/reader-full.png", fullPage: false });
});

test("reader UI 保持正文排版并复用来源与修正控件语义基线", async () => {
  const { created } = await complexProject("阅读器 UI 基线工程");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  await expect(reader).toBeVisible();

  const toolbar = page.getByRole("toolbar", { name: "内容操作" });
  const language = toolbar.getByRole("button", { name: "中文", exact: true });
  await expect(language).toHaveAttribute("aria-pressed", "false");
  await expect(toolbar.getByRole("button", { name: "原文", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(toolbar.getByRole("button", { name: /高亮与批注/ })).toBeVisible();
  await expect(reader.getByRole("button", { name: /修正单元|修正原文/ })).toHaveCount(0);
  const tokens = await page.evaluate(() => {
    const probe = document.createElement("div");
    document.body.append(probe);
    const resolve = (token: string) => {
      probe.style.color = `var(${token})`;
      const value = getComputedStyle(probe).color;
      probe.style.color = "";
      return value;
    };
    const result = { text: resolve("--text"), borderStrong: resolve("--border-strong") };
    probe.remove();
    return result;
  });
  await expect
    .poll(() =>
      reader.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          color: style.color,
          fontSize: style.fontSize,
          lineHeight: style.lineHeight,
          maxWidth: style.maxWidth,
        };
      }),
    )
    .toEqual({ color: tokens.text, fontSize: "15px", lineHeight: "26.25px", maxWidth: "860px" });

  const more = toolbar.getByRole("button", { name: "更多操作" });
  await more.click();
  const menu = page.getByRole("menu", { name: "更多操作" });
  await expect(menu.getByRole("menuitem").first()).toHaveAccessibleName("修正原文");
  await expect(menu.getByRole("menuitem", { name: "检查来源更新" })).toBeEnabled();
  await menu.getByRole("menuitem", { name: /来源与诊断/ }).click();
  const allFilter = page.getByRole("button", { name: /^全部 \d+$/ });
  await expect(allFilter).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".source-panel")).toBeVisible();
  const inactiveFilter = page.getByRole("group", { name: "诊断筛选" }).getByRole("button", { pressed: false }).first();
  await expect
    .poll(() => inactiveFilter.evaluate((element) => getComputedStyle(element).borderTopColor))
    .toBe(tokens.borderStrong);

  await page.getByRole("button", { name: "关闭弹窗" }).click();
  await readerAction(page, "修正原文");
  const correction = page.locator(".correction-host");
  await expect(correction).toBeVisible();
  await expect(correction.locator(".correction-text")).toBeEditable();
  await expect(correction.getByRole("button", { name: "预览修正", exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/ou7-reader-controls.png", animations: "disabled" });
});

test("reader 内部引用点击定位目标并聚焦；未解析引用保留文本与警告；外链走受控入口", async () => {
  const { created, ids } = await complexProject("引用工程");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");

  // 脚注引用 → 脚注单元：滚动进入视口并获得可辨识焦点。
  await reader.locator(`[data-atom-id="${ids.footnoteRef}"]`).click();
  const footnote = reader.locator(`[data-unit-id="${ids.footnote}"]`);
  await expect(footnote).toBeInViewport();
  await expect(footnote).toHaveAttribute("data-reader-jump-target", "true");
  await expect(footnote).toBeFocused();
  // 交叉引用 → 目标段落。
  await reader.locator(`[data-atom-id="${ids.resolvedRef}"]`).click();
  await expect(reader.locator(`[data-unit-id="${ids.target}"]`)).toBeInViewport();
  // 引文 → 参考文献。
  await reader.locator(`[data-atom-id="${ids.citation}"]`).click();
  await expect(reader.locator(`[data-unit-id="${ids.reference}"]`)).toBeInViewport();
  // 未解析引用：不可跳转，保留显示文本与警告。
  const unresolved = reader.locator(`[data-atom-id="${ids.unresolvedRef}"]`);
  await expect(unresolved).toContainText("Eq. (9)");
  await expect(unresolved.locator(".reader-warning")).toContainText("S3.E9");
  expect(await unresolved.evaluate((el) => el.tagName)).not.toBe("BUTTON");
  // 外链：受控系统打开入口，不在正文内嵌网页。
  let opened = "";
  await desktop.evaluate(({ shell }) => {
    shell.openExternal = async (url: string) => {
      (globalThis as Record<string, unknown>).__opened = url;
    };
  });
  await reader.locator(`[data-atom-id="${ids.safeLink}"]`).click();
  opened = await desktop.evaluate(() => ((globalThis as Record<string, unknown>).__opened as string) ?? "");
  expect(opened).toBe("https://example.org/project");
});

test("reader 恶意内容零网络零脚本：危险链接、raw 注入与远端资源全部被隔离", async () => {
  const created = await create("恶意工程");
  const paperId = created.manifest.paper.id;
  const source = await publishSource(created.root, {
    "document.html": new TextEncoder().encode("<html>paper</html>"),
  });
  // 受损 current：磁盘 document.json 含危险协议 href，主进程读取校验拒绝。
  // 契约要求显示损坏/恢复状态，不渲染伪正文，也不执行任何内容。
  const sectionId = randomUUID();
  const unitId = randomUUID();
  const sentenceId = randomUUID();
  const linkAtom = randomUUID();
  const rawBlock = randomUUID();
  const tree: DocumentTree = {
    documentFormatVersion: 1,
    paperId,
    sections: {
      [sectionId]: { id: sectionId, parentSectionId: null, title: "", childSectionIds: [], unitIds: [unitId] },
    },
    units: { [unitId]: { id: unitId, sectionId, kind: "paragraph", sentenceIds: [sentenceId] } },
    sentences: {
      [sentenceId]: {
        id: sentenceId,
        unitId,
        content: [
          { kind: "text", text: "危险 " },
          { kind: "atom", atomId: linkAtom },
        ],
      },
    },
    atoms: {
      [linkAtom]: { id: linkAtom, unitId, kind: "link", text: "点我", href: "https://example.org/safe" },
    },
    blocks: [
      { id: randomUUID(), sectionId, kind: "unit", unitId },
      {
        id: rawBlock,
        sectionId,
        kind: "raw",
        html: "<p>safe</p>",
        text: "safe",
        limitations: ["受控投影"],
      },
    ],
  };
  const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  const revision = await commit(created.root, null, source.sourceSnapshotId, {
    "document.json": json(tree),
    "source-base.json": json(tree),
    "tombstones.json": json([]),
    "changeset.json": json({ baseRevision: null }),
  });
  const evil = structuredClone(tree) as DocumentTree;
  const atom = evil.atoms[linkAtom];
  if (atom.kind !== "link") throw new Error("fixture 链接原子类型错误");
  atom.href = "javascript:window.__pwned=1";
  const evilBytes = Buffer.from(JSON.stringify(evil));
  const documentFile = path.join(created.root, revision.path, "document.json");
  await fs.writeFile(documentFile, evilBytes);
  const metaFile = path.join(created.root, ".paper30min", "revisions", revision.revisionId, "revision.json");
  const meta = JSON.parse(await fs.readFile(metaFile, "utf8"));
  const record = meta.files.find((file: { path: string }) => file.path === "document.json");
  record.sha256 = sha256(evilBytes);
  record.size = evilBytes.byteLength;
  await fs.writeFile(metaFile, JSON.stringify(meta));

  await openFolder(created.root);
  // 损坏状态可见，不渲染正文；零远端请求、零脚本执行。
  await expect(page.locator(".full-reader-empty[role='alert']")).toContainText("正文不可读");
  expect(await page.locator(".full-reader [data-block-id]").count()).toBe(0);
  expect(await page.evaluate(() => "__pwned" in window)).toBe(false);
  expect(remoteRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test("reader 受损 raw HTML 不渲染不执行：白名单拒绝后显示恢复状态，零网络零脚本", async () => {
  const { created, revision, ids } = await complexProject("消毒工程");
  // 受损字节绕过提交校验到达磁盘：raw html 换成脚本＋事件＋远端资源变体，
  // 重算登记摘要使字节校验通过；document-core 读取白名单必须拒绝，
  // 阅读器显示恢复状态而不是渲染或执行任何恶意内容。
  const documentFile = path.join(created.root, revision.path, "document.json");
  const tree = JSON.parse(await fs.readFile(documentFile, "utf8")) as DocumentTree;
  const raw = tree.blocks.find((block) => block.id === ids.rawBlock);
  if (raw?.kind !== "raw") throw new Error("fixture raw 块缺失");
  raw.html =
    "<p>safe</p><script>window.__pwned=1</script>" +
    '<img src="https://evil.example.org/track.png">' +
    '<iframe src="https://evil.example.org/frame"></iframe>' +
    '<p onclick="window.__pwned=2">click</p>';
  const evilBytes = Buffer.from(JSON.stringify(tree));
  await fs.writeFile(documentFile, evilBytes);
  const metaFile = path.join(created.root, ".paper30min", "revisions", revision.revisionId, "revision.json");
  const meta = JSON.parse(await fs.readFile(metaFile, "utf8"));
  const record = meta.files.find((file: { path: string }) => file.path === "document.json");
  record.sha256 = sha256(evilBytes);
  record.size = evilBytes.byteLength;
  await fs.writeFile(metaFile, JSON.stringify(meta));

  await openFolder(created.root);
  await expect(page.locator(".full-reader-empty[role='alert']")).toContainText("正文不可读");
  expect(await page.locator(".full-reader [data-block-id]").count()).toBe(0);
  expect(await page.evaluate(() => "__pwned" in window)).toBe(false);
  expect(remoteRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test("reader 长文跨段复制和批注，迟到图片与字体不改变阅读锚点", { tag: "@good" }, async () => {
  const { created, ids } = await complexProject("长文阅读", 80);
  const gate = await desktop.evaluateHandle(({ session }) => {
    const pending = Promise.withResolvers<void>();
    const state = {
      held: false,
      release() {
        session.defaultSession.webRequest.onBeforeRequest(null);
        pending.resolve();
      },
    };
    session.defaultSession.webRequest.onBeforeRequest((request, respond) => {
      if (!request.url.startsWith("paper30min://project/image?") && request.resourceType !== "font") return respond({});
      if (request.resourceType === "image") state.held = true;
      void pending.promise.then(() => respond({}));
    });
    return state;
  });
  const reader = page.locator(".full-reader");
  const target = reader.locator(".reader-unit-paragraph").filter({ hasText: /^Sample 40\./ });
  let before: number;
  try {
    await openFolder(created.root);
    await reader.locator(`[data-block-id="${ids.figure}"] img`).scrollIntoViewIfNeeded();
    await expect.poll(() => gate.evaluate((state) => state.held)).toBe(true);
    await target.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await expect(target).toBeInViewport();
    before = await target.evaluate((el) => el.getBoundingClientRect().top);
  } finally {
    await gate.evaluate((state) => state.release());
    await gate.dispose();
  }
  await reader.locator("img").evaluateAll(async (images) => {
    await document.fonts.ready;
    await Promise.all(
      images.map((img) => {
        if (!(img instanceof HTMLImageElement)) throw new Error("图片节点不可用");
        return img.decode();
      }),
    );
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  const after = await target.evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(after - before)).toBeLessThan(40);
  await target.evaluate((el) => {
    const range = document.createRange();
    range.setStart(el.querySelector("[data-start]")!.firstChild!, 0);
    range.setEnd(el.nextElementSibling!.querySelector("[data-start]")!.firstChild!, 10);
    const selection = getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  });
  const toolbar = reader.getByRole("toolbar", { name: "选区操作" });
  await expect(toolbar).toBeVisible();
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.copy());
  await expect
    .poll(() => desktop.evaluate(({ clipboard }) => clipboard.readText()))
    .toMatch(/Sample 40\..+[\s\S]*Sample 41\./);
  await toolbar.getByRole("button", { name: "批注", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "添加批注" });
  await expect(editor.getByLabel("批注内容")).toBeInViewport();
  await expect(editor.getByLabel("批注内容")).toBeFocused();
  await expect(editor).toContainText(/Sample 40\.[\s\S]*Sample 41\./);
  await page.getByLabel("批注内容").fill("跨段记录");
  await page.getByRole("button", { name: "保存批注" }).click();
  await expect(editor).toBeHidden();
  expect(Math.abs((await target.evaluate((el) => el.getBoundingClientRect().top)) - after)).toBeLessThan(2);
  await page.getByRole("button", { name: "高亮与批注（1）" }).click();
  await expect(reader.getByRole("region", { name: "高亮与批注" })).toContainText("跨段记录");
  await page.getByRole("button", { name: "定位正文", exact: true }).click();
  await expect(target.locator("[data-sentence-id]").first()).toBeFocused();
  await expect(target).toBeInViewport();
  await reader.locator(`[data-atom-id="${ids.resolvedRef}"]`).click();
  await expect(reader.locator(`[data-unit-id="${ids.target}"]`)).toBeInViewport();
});

test("reader 切换版本后旧图片失败不覆盖当前版本同一图块", async () => {
  const { created, revision, ids, files, tree } = await complexProject("图片版本");
  await openFolder(created.root);
  const figure = page.locator(`[data-block-id="${ids.figure}"] img`);
  const old = await figure.elementHandle();
  if (!old) throw new Error("首版图片未挂载");
  const block = tree.blocks.find((entry) => entry.id === ids.figure);
  if (block?.kind !== "figure" || !block.asset) throw new Error("缺少图块");
  const svg = tree.blocks.find((entry) => entry.kind === "figure" && entry.asset?.mime === "image/svg+xml");
  if (svg?.kind !== "figure" || !svg.asset) throw new Error("缺少 SVG");
  const png = block.asset;
  block.asset = svg.asset;
  svg.asset = png;
  const next = await commit(created.root, revision.revisionId, revision.sourceSnapshotId, {
    ...files,
    "document.json": new TextEncoder().encode(JSON.stringify(tree)),
    "changeset.json": new TextEncoder().encode(JSON.stringify({ baseRevision: revision.revisionId })),
  });
  await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", next.revisionId);
  await figure.scrollIntoViewIfNeeded();
  await figure.evaluate((img: HTMLImageElement) => img.decode());
  await old.dispatchEvent("error");
  await expect.poll(() => figure.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(120);
  await expect(figure).toHaveAttribute("src", new RegExp(next.revisionId));
});

test("reader 宽表与长公式在自身容器滚动，窄窗格不产生整页横向溢出", async () => {
  const { created, ids } = await complexProject("溢出工程");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  await expect(reader.locator(`[data-block-id="${ids.table}"]`)).toBeVisible();

  // 窄窗格：收起两侧栏并缩小窗口，正文容器不得横向溢出。
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "收起左侧栏", exact: true }).click();
  await page.getByRole("button", { name: "收起 Agent", exact: true }).click();
  await desktop.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setBounds({ width: 560, height: 780 }),
  );
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const mainOverflow = await page.locator(".main").evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
  expect(mainOverflow).toBe(true);
  // 长英文/CJK/组合字符段落完整可见（换行而非裁切）。
  await expect(reader.locator(`[data-unit-id="${ids.longUnit}"]`)).toContainText("代理对 𝒜");
  await page.screenshot({ path: "test-results/reader-narrow.png" });
});

test("project-session 返回首页后拒绝旧工程写入，搬迁重开后在新目录恢复写入", { tag: "@good" }, async () => {
  const { created } = await complexProject("搬迁前");
  const readable = page.locator(".full-reader").getByRole("heading", { name: "2 方法" });
  await openFolder(created.root);
  await expect(readable).toBeVisible();
  await page.getByRole("button", { name: "所有工程", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Paper30Min" })).toBeVisible();
  const note = (root: string) =>
    page.evaluate((root) => window.desktop.invoke<string>({ type: "createNote", root, name: "会话" }), root);
  await expect(note(created.root)).rejects.toThrow(/关闭/);
  await expect(publishSource(created.root, { "document.html": new TextEncoder().encode("late") })).rejects.toThrow(
    /关闭/,
  );
  const destination = path.join(sandbox, "搬迁后");
  await fs.rename(created.root, destination);
  const moved = await fs.realpath(destination);
  await openFolder(destination);
  await expect(readable).toBeVisible();
  const file = await note(moved);
  expect((await fs.stat(path.join(moved, file))).isFile()).toBe(true);
  const reopened = await query<ProjectCoreSnapshot>({ type: "coreOpen", root: moved });
  expect(reopened.root).toBe(moved);
  expect(reopened.manifest.id).toBe(created.manifest.id);
});

test("reader current 为空显示导入恢复状态；重开后正文与阅读入口仍在", async () => {
  const created = await create("空工程");
  await openFolder(created.root);
  // current 为空：不渲染伪正文，显示导入状态。
  await expect(page.locator(".full-reader-empty")).toBeVisible();
  await expect(page.locator(".full-reader-empty")).toContainText("尚未");
  expect(await page.locator(".full-reader [data-block-id]").count()).toBe(0);

  // 提交 current 后刷新，正文可读。
  const paperId = created.manifest.paper.id;
  const source = await publishSource(created.root, {
    "document.html": new TextEncoder().encode("<html>paper</html>"),
  });
  const { files } = complexFiles(paperId);
  await commit(created.root, null, source.sourceSnapshotId, files);
  await page.getByRole("button", { name: "刷新工程", exact: true }).click();
  await expect(page.locator(".full-reader")).toBeVisible();

  // 关闭重开：同一工程正文仍从 current 渲染。
  await desktop.close();
  await launch();
  await page.getByRole("button", { name: /^空工程/ }).click();
  await expect(page.locator(".full-reader")).toBeVisible();
  await expect(page.locator(".full-reader").getByRole("heading", { name: "2 方法" })).toBeVisible();
});

test("reader 长文跨段选区复制成果回链，双向定位同一引用并隔离失效项", async () => {
  const { created } = await complexProject("长文成果", 80);
  await fs.mkdir(path.join(created.root, "notes"), { recursive: true });
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  const target = reader.locator(".reader-unit-paragraph").filter({ hasText: /^Sample 40\./ });
  await target.scrollIntoViewIfNeeded();
  await target.evaluate((element) => {
    const range = document.createRange();
    range.setStart(element.querySelector("[data-start]")!.firstChild!, 0);
    range.setEnd(element.nextElementSibling!.querySelector("[data-start]")!.firstChild!, 10);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
  });
  const copyLink = reader.getByRole("button", { name: "复制链接", exact: true });
  await copyLink.click();
  await expect(copyLink).toBeHidden();
  const clipboard = () => desktop.evaluate(({ clipboard }) => clipboard.readText());
  await expect.poll(clipboard).toMatch(/^paper:\/\/anchor\/v1\//);
  const link = await clipboard();
  await fs.writeFile(
    path.join(created.root, "notes", "evidence.md"),
    [
      "# Evidence",
      "",
      "[错误](paper://anchor/v9/invalid)",
      "",
      `第一处 [甲](${link})`,
      "",
      "第二处 [乙][ref]",
      "",
      `[ref]: ${link}`,
    ].join("\n"),
  );
  await page.getByRole("button", { name: "刷新工程", exact: true }).click();
  const card = reader.getByRole("complementary", { name: "关联成果" });
  await expect(card).toContainText("第一处 甲");
  await expect(card).toContainText("notes/evidence.md");
  const besideParagraph = () =>
    target.evaluate((el) => {
      const paragraph = el.getBoundingClientRect();
      const result = el.nextElementSibling!.getBoundingClientRect();
      return result.left >= paragraph.right && Math.abs(result.top - paragraph.top) < 2;
    });
  await page.setViewportSize({ width: 1800, height: 900 });
  await expect.poll(besideParagraph).toBe(true);
  await page.setViewportSize({ width: 680, height: 760 });
  await expect.poll(besideParagraph).toBe(false);
  await reader.getByText("无法定位的成果引用（1）").click();
  await expect(reader).toContainText("链接格式或版本无效");
  await card.getByRole("button", { name: /Evidence/ }).click();
  await expect(target.locator("[data-sentence-id]").first()).toBeFocused();
  await card.getByRole("button", { name: "打开成果 2/2" }).click();
  const preview = page.getByRole("article", { name: "Markdown 阅读" });
  await expect(preview.getByRole("link", { name: "乙" })).toBeFocused();
  await preview.getByRole("link", { name: "错误" }).click();
  await expect(page.locator(".markdown-document")).toContainText("链接格式或版本无效");
  await preview.getByRole("link", { name: "乙" }).click();
  await expect(target).toBeInViewport();
  await expect(card).toBeVisible();
  expect(remoteRequests).toEqual([]);
});

test("reader 从译文段中进入修正页，切段和返回阅读保留两份草稿、原语言和位置", async () => {
  const { created, revision } = await complexProject("译文修正往返", 80);
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  const paragraph = (n: number) =>
    reader.locator(".reader-unit-paragraph").filter({ hasText: new RegExp("^Sample " + n + "\\.") });
  const target = paragraph(40);
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(target.locator("[data-translation-status]").first()).toHaveAttribute("data-translation-status", "gap");
  const current = await target.getAttribute("data-unit-id");
  const other = await paragraph(41).getAttribute("data-unit-id");
  const offset = () =>
    target.evaluate(
      (element) =>
        document.querySelector(".main > .toolbar")!.getBoundingClientRect().bottom -
        element.getBoundingClientRect().top,
    );
  await target.evaluate((element) => {
    const main = document.querySelector(".main")!;
    main.scrollTop +=
      element.getBoundingClientRect().top - main.querySelector(".toolbar")!.getBoundingClientRect().bottom + 16;
  });
  await expect.poll(async () => Math.abs((await offset()) - 16)).toBeLessThan(2);
  await readerAction(page, "修正原文");
  const selected = page.locator(`button[data-correction-unit="${current}"]`);
  await expect(selected).toHaveAttribute("aria-current", "true");
  await expect(selected).toBeInViewport();
  await expect(target).toHaveCount(0);
  const input = reader.locator(".correction-text");
  await expect(input).toHaveValue(/^Sample 40\./);
  expect((await selected.boundingBox())!.x).toBeLessThan((await input.boundingBox())!.x);
  await input.fill("Draft 40.");
  await selectCorrectionUnit(page, other!);
  await input.fill("Draft 41.");
  const back = page.getByRole("button", { name: "返回阅读", exact: true });
  await back.click();
  await expect(reader).toHaveAttribute("data-language-view", "zh");
  await expect(target).toContainText("Sample 40.");
  await expect.poll(async () => Math.abs((await offset()) - 16)).toBeLessThan(2);
  await readerAction(page, "修正原文");
  await expect(input).toHaveValue("Draft 40.");
  await selectCorrectionUnit(page, other!);
  await expect(input).toHaveValue("Draft 41.");
  await back.click();
  const project = await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root });
  expect(project.currentRevision?.revisionId).toBe(revision.revisionId);
});

test("reader 在正文丢弃后台笔记的冲突草稿后，成果卡恢复磁盘版本", async () => {
  const { created, revision, ids } = await complexProject("成果草稿工程");
  const { root } = created;
  await openFolder(root);
  const link = await query<string>({
    type: "coreCreateAnchorLink",
    root,
    selection: {
      baseRevision: revision.revisionId,
      originalAnchors: [{ kind: "unit", unitId: ids.abstract }],
      view: { kind: "source" },
    },
  });
  const note = path.join(root, "notes/result.md");
  const external = `外部版本 [出处](${link})`;
  await fs.mkdir(path.dirname(note), { recursive: true });
  await fs.writeFile(note, `笔记 [出处](${link})`);
  const cards = page.getByRole("complementary", { name: "关联成果" });
  const open = cards.getByRole("button", { name: "打开成果" });
  await open.click();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "Markdown 源码" });
  await editor.press("Control+Home");
  await page.keyboard.insertText("草稿");
  await fs.writeFile(note, external);
  await page.getByRole("button", { name: "查看双方内容" }).click();
  await expect(page.getByLabel("我的未保存内容")).toHaveValue(`草稿笔记 [出处](${link})`);
  await expect(page.getByLabel("当前磁盘内容")).toHaveValue(external);
  await page.getByRole("button", { name: "返回编辑器" }).click();

  await page.getByRole("tab", { name: "原始论文" }).click();
  await expect(cards).toContainText("草稿笔记 出处");
  await expect(open).toHaveCount(1);
  await page.getByRole("button", { name: "关闭 result.md" }).click();
  await page.getByRole("button", { name: "放弃并离开" }).click();
  await expect(cards).toContainText("外部版本 出处");
  await expect(open).toHaveCount(1);
  expect(await fs.readFile(note, "utf8")).toBe(external);
});
