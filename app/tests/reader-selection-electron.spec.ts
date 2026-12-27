import { measureWorkspace } from "./workspace-sample";
// Full 原文精确选区与工具条（SPEC-reader §3，paper-30min-qa3.2）：
// 真实 Electron DOM 选区 → 投影逻辑 range（UTF-16，atom 占一位，半开区间）；
// KaTeX/MathML 辅助节点不破坏偏移；跨句/跨单元完整展开；
// 解释/提问进入右侧持续对话草稿，不生成问答卡、不自动发送模型请求。
import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { createServer } from "node:http";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import type {
  AgentSettings,
  ProjectCommand,
  ProjectCoreSnapshot,
  ProjectRevisionRecord,
  SourceSnapshotRecord,
} from "../src/shared/contracts";
import type { DocumentTree } from "../src/shared/document/tree";
import { complexReaderTree } from "./fixtures/reader/complex-document";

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
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-reader-selection-"));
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

/** 确定性选区树：相邻单元、句内混合文本/atom、组合字符与代理对。 */
function selectionTree(paperId: string) {
  const sectionId = randomUUID();
  const unitA = randomUUID();
  const unitB = randomUUID();
  const sentenceA1 = randomUUID();
  const sentenceA2 = randomUUID();
  const sentenceB1 = randomUUID();
  const mathAtom = randomUUID();
  const linkAtom = randomUUID();
  const tree: DocumentTree = {
    documentFormatVersion: 1,
    paperId,
    sections: {
      [sectionId]: { id: sectionId, parentSectionId: null, title: "", childSectionIds: [], unitIds: [unitA, unitB] },
    },
    units: {
      [unitA]: { id: unitA, sectionId, kind: "paragraph", sentenceIds: [sentenceA1, sentenceA2] },
      [unitB]: { id: unitB, sectionId, kind: "paragraph", sentenceIds: [sentenceB1] },
    },
    sentences: {
      [sentenceA1]: {
        id: sentenceA1,
        unitId: unitA,
        content: [
          { kind: "text", text: "Energy " },
          { kind: "atom", atomId: mathAtom },
          { kind: "text", text: " stays." },
        ],
      },
      [sentenceA2]: {
        id: sentenceA2,
        unitId: unitA,
        content: [
          { kind: "text", text: "See " },
          { kind: "atom", atomId: linkAtom },
          { kind: "text", text: " now." },
        ],
      },
      [sentenceB1]: {
        id: sentenceB1,
        unitId: unitB,
        content: [{ kind: "text", text: "Café e\u0301 𝒜 tail." }],
      },
    },
    atoms: {
      [mathAtom]: {
        id: mathAtom,
        unitId: unitA,
        kind: "math",
        text: "$E=mc^2$",
        source: { format: "latex", value: "E=mc^2" },
      },
      [linkAtom]: {
        id: linkAtom,
        unitId: unitA,
        kind: "link",
        text: "主页",
        href: "https://example.org/",
      },
    },
    blocks: [
      { id: randomUUID(), sectionId, kind: "unit", unitId: unitA },
      { id: randomUUID(), sectionId, kind: "unit", unitId: unitB },
    ],
  };
  return { tree, ids: { unitA, unitB, sentenceA1, sentenceA2, sentenceB1, mathAtom, linkAtom } };
}

async function publishTree(
  name: string,
  build: (paperId: string) => { tree: DocumentTree; ids: Record<string, string> },
) {
  const created = await invoke<ProjectCoreSnapshot>({ type: "coreCreate", parent: sandbox, name });
  const { tree, ids } = build(created.manifest.paper.id);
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
  await desktop.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, created.root);
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
  await expect(page.locator(".full-reader [data-sentence-id]").first()).toBeVisible();
  return { created, revision, tree, ids };
}

/** 在真实 DOM 上设置选区：句子内文本片段按逻辑偏移定位，atom 内部节点可指定。 */
async function selectRange(
  from: { sentenceId: string; start: number; offset: number },
  to: { sentenceId: string; start: number; offset: number; insideAtom?: string },
) {
  await expect(page.locator(".full-reader")).toBeVisible({ timeout: 30000 });
  await expect(page.locator(`[data-sentence-id="${from.sentenceId}"]`)).toBeAttached();
  await expect(page.locator(`[data-sentence-id="${to.sentenceId}"]`)).toBeAttached();
  await page.locator(`[data-sentence-id="${from.sentenceId}"]`).scrollIntoViewIfNeeded();
  await page.evaluate(
    ({ from, to }) => {
      const locate = (point: { sentenceId: string; start: number; offset: number; insideAtom?: string }) => {
        const sentence = document.querySelector(`[data-sentence-id="${point.sentenceId}"]`);
        if (!sentence) throw new Error(`句子不存在：${point.sentenceId}`);
        if (point.insideAtom) {
          const atom = sentence.querySelector(`[data-atom-id="${point.insideAtom}"]`);
          const target = atom?.querySelector("annotation") ?? atom?.querySelector(".mord");
          if (!target?.firstChild) throw new Error("atom 内部节点不存在");
          return { node: target.firstChild, offset: point.offset };
        }
        const span = sentence.querySelector(`[data-start="${point.start}"]`);
        if (!span?.firstChild) throw new Error(`文本片段不存在：${point.start}`);
        return { node: span.firstChild, offset: point.offset };
      };
      const start = locate(from);
      const end = locate(to);
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      document.querySelector(".full-reader")!.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    },
    { from, to },
  );
}

test("reader 原文选区按 UTF-16 半开区间映射，组合字符与代理对计数正确；工具条出现", async () => {
  const { ids } = await publishTree("选区工程", selectionTree);
  // "Café e\u0301 𝒜 tail."：offset 5→10 覆盖 e+组合符+空格+代理对。
  await selectRange(
    { sentenceId: ids.sentenceB1, start: 0, offset: 5 },
    { sentenceId: ids.sentenceB1, start: 0, offset: 10 },
  );
  const toolbar = page.locator(".reader-selection-toolbar");
  await expect(toolbar).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "解释" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "提问" })).toBeVisible();
  await toolbar.getByRole("button", { name: "提问" }).click();
  const composer = page.getByRole("textbox", { name: "Agent 消息" });
  await expect(composer).toContainText("e\u0301 𝒜");
  const value = await composer.inputValue();
  expect(value.split("\n").find((line) => line.startsWith("> "))).toBe("> e\u0301 𝒜");
});

test("reader 从选区创建高亮与批注并管理原生记录", async () => {
  const { ids } = await publishTree("批注工程", selectionTree);
  await selectRange(
    { sentenceId: ids.sentenceB1, start: 0, offset: 0 },
    { sentenceId: ids.sentenceB1, start: 0, offset: 4 },
  );
  const toolbar = page.getByRole("toolbar", { name: "选区操作" });
  await toolbar.getByRole("button", { name: "高亮", exact: true }).click();
  await page.getByRole("button", { name: /高亮与批注（1）/ }).click();
  const panel = page.getByRole("region", { name: "高亮与批注" });
  await expect(panel).toContainText("高亮");
  await expect(panel.getByRole("blockquote")).toHaveText("Café");
  await panel.getByRole("button", { name: "编辑批注" }).click();
  await page.getByLabel("批注内容").fill("阅读时的记录");
  await page.getByRole("button", { name: "保存批注" }).click();
  await expect(panel).toContainText("阅读时的记录");
  await panel.getByRole("button", { name: "删除此记录" }).click();
  await expect(panel).toContainText("暂无高亮或批注");
});

test("reader 选区端点落在 KaTeX 辅助层内整原子纳入，annotation 不重复计偏移", async () => {
  const { ids } = await publishTree("公式选区工程", selectionTree);
  // 从 "Energy " 第 2 字符选进 KaTeX 视觉层：atom 整位纳入。
  await selectRange(
    { sentenceId: ids.sentenceA1, start: 0, offset: 2 },
    { sentenceId: ids.sentenceA1, start: 0, offset: 1, insideAtom: ids.mathAtom },
  );
  const toolbar = page.locator(".reader-selection-toolbar");
  await expect(toolbar).toBeVisible();
  // 经解释入口进入对话草稿，quote 必须是逻辑文本（含 atom 原文表示），
  // 不含 KaTeX 辅助层重复字符。
  await toolbar.getByRole("button", { name: "解释" }).click();
  const composer = page.getByRole("textbox", { name: "Agent 消息" });
  await expect(composer).toContainText("ergy $E=mc^2$");
  const value = await composer.inputValue();
  // quote 行内 atom 原文表示只出现一次（上下文段重复整段属正常引用）。
  const quoteLine = value.split("\n").find((line) => line.startsWith("> "))!;
  expect(quoteLine).toBe("> ergy $E=mc^2$");
});

test("reader 跨句跨单元选区完整展开中间句子；解释进入右侧持续对话不自动发送", async () => {
  const { ids } = await publishTree("跨单元工程", selectionTree);
  await selectRange(
    { sentenceId: ids.sentenceA1, start: 8, offset: 2 },
    { sentenceId: ids.sentenceB1, start: 0, offset: 4 },
  );
  const toolbar = page.locator(".reader-selection-toolbar");
  await expect(toolbar).toBeVisible();
  await toolbar.getByRole("button", { name: "提问" }).click();
  const composer = page.getByRole("textbox", { name: "Agent 消息" });
  await expect(composer).toContainText("Café");
  const value = await composer.inputValue();
  // 中间句子（含 link atom）完整出现在上下文，不以首尾两点猜内容。
  expect(value).toContain("ays.");
  expect(value).toContain("Café");
  expect(value.match(/^> See 主页 now\.$/gm)).toHaveLength(1);
  await expect(toolbar).toHaveCount(0);
  await page.evaluate(() => document.dispatchEvent(new Event("selectionchange")));
  await expect(toolbar).toHaveCount(0);
  await expect(composer).toHaveValue(value);
  // 不自动发送：没有用户消息气泡，没有模型请求。
  expect(await page.locator(".chat-message.user").count()).toBe(0);
  expect(remoteRequests).toEqual([]);
});

test("reader 表格单元选区映射到 cell unit；折叠选区关闭工具条", async () => {
  const { tree, ids } = await publishTree("表格选区工程", (paperId) => {
    const fixture = complexReaderTree(paperId);
    // 本用例只验证文本结构选区：图片资产置空并保留明确警告（树契约要求）。
    for (const block of fixture.tree.blocks)
      if (block.kind === "figure") {
        block.asset = null;
        block.warning = "选区用例不登记图片资产。";
      }
    return fixture;
  });
  const cellSentence = tree.units[ids.cellSpan].sentenceIds[0];
  await selectRange(
    { sentenceId: cellSentence, start: 0, offset: 7 },
    { sentenceId: cellSentence, start: 0, offset: 13 },
  );
  const toolbar = page.locator(".reader-selection-toolbar");
  await expect(toolbar).toBeVisible();
  await toolbar.getByRole("button", { name: "解释" }).click();
  const composer = page.getByRole("textbox", { name: "Agent 消息" });
  await expect(composer).toContainText("across");
  // 折叠选区：工具条安全关闭。
  await page.evaluate(() => window.getSelection()!.removeAllRanges());
  await page.locator(".full-reader").click({ position: { x: 5, y: 5 } });
  await expect(toolbar).toHaveCount(0);
});

test("reader 选区工具条保持在可视区域内；revision 刷新后不残留旧选区工具条", async () => {
  await page.setViewportSize({ width: 330, height: 400 });
  const { created, revision, tree, ids } = await publishTree("工具条工程", selectionTree);
  await selectRange(
    { sentenceId: ids.sentenceB1, start: 0, offset: 0 },
    { sentenceId: ids.sentenceB1, start: 0, offset: 4 },
  );
  const toolbar = page.locator(".reader-selection-toolbar");
  await expect(toolbar).toBeVisible();
  const box = (await toolbar.boundingBox())!;
  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  await page.keyboard.press("Escape");
  await expect(toolbar).toHaveCount(0);
  await selectRange(
    { sentenceId: ids.sentenceB1, start: 0, offset: 0 },
    { sentenceId: ids.sentenceB1, start: 0, offset: 4 },
  );
  await expect(toolbar).toBeVisible();
  const next = await invoke<ProjectRevisionRecord>({
    type: "coreCommit",
    root: created.root,
    sourceSnapshotId: revision.sourceSnapshotId,
    baseRevision: revision.revisionId,
    files: {
      "document.json": json(tree),
      "source-base.json": json(tree),
      "tombstones.json": json([]),
      "changeset.json": json({ baseRevision: revision.revisionId }),
    },
  });
  await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", next.revisionId);
  await expect(page.locator(".full-reader")).toBeVisible();
  await expect(toolbar).toHaveCount(0);
});

test("R0 audit 选区提问往返设置只追加一次，清空后打开 B 不回放", { tag: "@good" }, async () => {
  let requests = 0;
  const server = createServer((_request, response) => {
    requests++;
    response.writeHead(400).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await page.evaluate(
      async (port) => {
        const settings = await window.desktop.agent<AgentSettings>({
          type: "settings",
        });
        settings.services[0].baseUrl = `http://127.0.0.1:${port}/v1`;
        settings.models[0].model = "reading-model";
        await window.desktop.agent({
          type: "saveSettings",
          settings,
          apiKey: "controlled-test-key",
        });
      },
      (server.address() as { port: number }).port,
    );
    const { ids } = await publishTree("选区工程A", selectionTree);
    const composer = page.getByRole("textbox", { name: "Agent 消息" });
    await composer.fill("已有问题");
    await selectRange(
      { sentenceId: ids.sentenceB1, start: 0, offset: 0 },
      { sentenceId: ids.sentenceB1, start: 0, offset: 4 },
    );
    await measureWorkspace(page, "ask", async () => {
      await page.locator(".reader-selection-toolbar").getByRole("button", { name: "提问" }).click();
      await expect(composer).toHaveValue(/^已有问题[\s\S]*Café/);
    });
    const once = await composer.inputValue();
    expect(once.match(/^> Café$/gm)).toHaveLength(1);
    await expect(page.locator(".chat-message.user")).toHaveCount(0);
    await page.getByRole("button", { name: "设置", exact: true }).click();
    await page.getByRole("button", { name: "返回工作台", exact: true }).click();
    await expect(composer).toBeVisible();
    expect.soft(await composer.inputValue(), "返回工作台后 A 的输入").toBe(once);
    await expect(page.locator(".chat-message.user")).toHaveCount(0);
    await composer.fill(once + "我的补充");
    await page.getByRole("button", { name: "预览选区" }).click();
    const preview = page.getByRole("region", { name: "选区预览" });
    await expect(preview).toContainText("Café");
    await expect(preview).not.toContainText("已有问题");
    await expect(preview).not.toContainText("我的补充");
    await page.getByRole("button", { name: "移除选区" }).click();
    await expect(preview).toBeHidden();
    await expect(composer).toHaveValue(/^已有问题\s*我的补充$/);
    await composer.fill("");
    await expect(composer).toHaveValue("");
    await page.getByRole("button", { name: "所有工程", exact: true }).click();
    await publishTree("选区工程B", selectionTree);
    await expect(composer).toBeVisible();
    expect.soft(await composer.inputValue(), "B 的输入应为空").toBe("");
    await expect(page.locator(".chat-message.user")).toHaveCount(0);
    await page.getByRole("button", { name: "所有工程", exact: true }).click();
    await page.getByRole("button", { name: /选区工程A/ }).click();
    await expect(page.locator(".full-reader")).toBeVisible();
    await expect(composer).toHaveValue("");
    await expect(page.locator(".chat-message.user")).toHaveCount(0);
    expect(requests).toBe(0);
  } finally {
    server.close();
  }
});

test("选区提问跟随会话，切换后各自保留未发送的输入", async () => {
  const { ids } = await publishTree("切换会话", selectionTree);
  const create = page.getByRole("button", { name: "新会话", exact: true });
  const sessions = page.getByLabel("会话", { exact: true });
  const composer = page.getByLabel("Agent 消息");
  await create.click();
  const a = await sessions.inputValue();
  await selectRange(
    { sentenceId: ids.sentenceB1, start: 0, offset: 0 },
    { sentenceId: ids.sentenceB1, start: 0, offset: 4 },
  );
  await page.locator(".reader-selection-toolbar").getByRole("button", { name: "提问" }).click();
  await expect(composer).toHaveValue(/Café/);
  const once = await composer.inputValue();
  await create.click();
  await expect(sessions).not.toHaveValue(a);
  const b = await sessions.inputValue();
  await expect(composer).toHaveValue("");
  await composer.fill("另一个会话");
  await sessions.selectOption(a);
  await expect(composer).toHaveValue(once);
  await composer.fill("");
  await sessions.selectOption(b);
  await expect(composer).toHaveValue("另一个会话");
  await sessions.selectOption(a);
  await expect(composer).toHaveValue("");
  await page.getByRole("button", { name: "所有工程", exact: true }).click();
  await page.getByRole("button", { name: /切换会话/ }).click();
  await expect(page.locator(".full-reader")).toBeVisible();
  await sessions.selectOption(b);
  await expect(composer).toHaveValue("另一个会话");
  await expect(page.locator(".chat-message.user")).toHaveCount(0);
});
