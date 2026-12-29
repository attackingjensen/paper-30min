import { expect, test } from "@playwright/test";
import { parseSessionEntries } from "@earendil-works/pi-coding-agent";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { PNG } from "pngjs";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import { commitRevision, createProject, openProject, publishSourceSnapshot } from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import type { AgentSettings, ChatSession } from "../src/shared/contracts";
import type { SourceReadEvidence } from "../src/shared/source-evidence";
import type { DocumentTree } from "../src/shared/document/tree";
import { choose, create, desktop, fixture, launch, page, registerDesktopFixture, sandbox } from "./desktop-fixture";
import { complexReaderTree } from "./fixtures/reader/complex-document";
import { selectionIds, testSelectionTree } from "./fixtures/document-selection";
import { openCorrection } from "./reader-actions";

registerDesktopFixture();

const discussionTools = [
  "fetch_content",
  "get_search_content",
  "read",
  "read_document",
  "read_source_asset",
  "read_source_html",
  "read_source_pdf",
  "web_search",
];

interface Request {
  messages: { role: string; content: string | { text: string }[] }[];
  tools: { function: { name: string } }[];
}

type ToolCall =
  | { targetId?: string; revisionId: string; offset?: number }
  | { path: string; page?: number }
  | { tool: "read_source_html" | "read_source_asset" | "read_source_pdf"; args: Record<string, unknown> };

function messageText({ content }: Request["messages"][number]) {
  return typeof content === "string" ? content : content.map((part) => part.text).join("");
}

function translate(request: Request, prefix: string) {
  const input = JSON.parse(messageText(request.messages.find((message) => message.role === "user")!));
  if (input.unit)
    return JSON.stringify({
      unitId: input.unit.unitId,
      sentences: input.unit.sentences.map((sentence: { sentenceId: string; content: string }) => ({
        ...sentence,
        content: prefix + sentence.content,
      })),
    });
  return JSON.stringify({ paperTitle: input.paperTitle, sections: input.sections, rawBlocks: input.rawBlocks });
}

async function model(answers: (ToolCall | undefined)[] = [], hold?: Promise<void>) {
  const requests: Request[] = [];
  const translations: Request[] = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const part of request) raw += part;
    const payload: Request & { model: string } = JSON.parse(raw);
    const chat = !!payload.tools?.length;
    (chat ? requests : translations).push(payload);
    const call = chat ? answers.shift() : undefined;
    const delta = call
      ? {
          tool_calls: [
            {
              index: 0,
              id: "read-" + requests.length,
              type: "function",
              function: {
                name:
                  "tool" in call ? call.tool : "page" in call ? "read_pdf" : "path" in call ? "read" : "read_document",
                arguments: JSON.stringify("tool" in call ? call.args : call),
              },
            },
          ],
        }
      : { content: chat ? "已完成讨论" : translate(payload, payload.model === "controlled" ? "受控译文" : "修订译文") };
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const chunk = (delta: object, finish_reason: string | null) =>
      "data: " +
      JSON.stringify({ id: "reading", model: "controlled", choices: [{ index: 0, delta, finish_reason }] }) +
      "\n\n";
    response.write(chunk(delta, null));
    if (chat && hold) await hold;
    response.end(chunk({}, call ? "tool_calls" : "stop") + "data: [DONE]\n\n");
  });
  const ready = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", ready.resolve);
  await ready.promise;
  const port = (server.address() as { port: number }).port;
  await page.evaluate(async (port) => {
    const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
    settings.services[0].baseUrl = `http://127.0.0.1:${port}/v1`;
    settings.models[0].model = "controlled";
    settings.models[0].vision = true;
    await window.desktop.agent({ type: "saveSettings", settings, apiKey: "controlled-chat" });
  }, port);
  return {
    requests,
    translations,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function paper(kind: "html" | "pdf" | "bilingual", withFormula = false) {
  const { root, manifest } = await createProject({ parent: sandbox, name: "讨论" + kind });
  const built = complexReaderTree(manifest.paper.id);
  const { ids } = built;
  const tree = kind === "bilingual" ? testSelectionTree(manifest.paper.id) : built.tree;
  if (kind === "html") {
    tree.sections[ids.body].childSectionIds = [ids.method];
    tree.sections[ids.appendix].parentSectionId = null;
    tree.sections = Object.fromEntries(Object.entries(tree.sections).reverse());
  }
  if (kind === "bilingual") {
    tree.atoms = {};
    if (withFormula)
      tree.blocks.splice(1, 0, {
        id: ids.displayFormula,
        sectionId: selectionIds.section,
        kind: "formula",
        source: { format: "latex", value: "x^2" },
        text: "x²",
      });
    tree.sections[selectionIds.section].title = "Study results";
    tree.sentences[selectionIds.sentence].content = [{ kind: "text", text: "Reading papers requires context." }];
    tree.sentences[selectionIds.secondSentence].content = [
      { kind: "text", text: "The second result improves precision." },
    ];
    tree.sentences[selectionIds.thirdSentence].content = [
      { kind: "text", text: "The third result confirms our hypothesis." },
    ];
  }
  for (const block of tree.blocks) {
    if (block.kind === "figure") {
      block.asset = null;
      block.warning = "未保存图片，仅提供图注。";
    }
  }
  const longId = tree.units[ids.longUnit]?.sentenceIds[0];
  if (longId) tree.sentences[longId].content = [{ kind: "text", text: "未请求的长句".repeat(2400) + "末尾校验词" }];
  let sourceSnapshotId;
  if (kind === "pdf") {
    const pdf = await snapshotLocalPdf({ root, source: fixture });
    if (!pdf.ok) throw new Error(pdf.diagnostic.code);
    sourceSnapshotId = pdf.snapshot.sourceSnapshotId;
  } else {
    const snapshot = await publishSourceSnapshot({
      root,
      files: { "document.html": Buffer.from("<p>仅限上游原件</p>") },
    });
    sourceSnapshotId = snapshot.sourceSnapshotId;
  }
  const revisionId = await publish(root, sourceSnapshotId, tree);
  return { root, revisionId, ids, longId, tree, sourceSnapshotId };
}

async function publish(root: string, sourceSnapshotId: string, tree: DocumentTree) {
  const document = Buffer.from(JSON.stringify(tree));
  const { revisionId } = await commitRevision({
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
  await releaseProjectWriter(root);
  return revisionId;
}

async function open(root: string) {
  await choose(root);
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
  await expect(page.locator(".full-reader [data-sentence-id]").first()).toBeVisible();
}

function button(name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function ask(selector: string, start: number, end: number) {
  await page.locator(".full-reader " + selector).scrollIntoViewIfNeeded();
  await page.locator(".full-reader " + selector).evaluate(
    (element, { start, end }) => {
      const text = element.firstChild!;
      window.getSelection()!.setBaseAndExtent(text, start, text, end);
    },
    { start, end },
  );
  await page.getByRole("toolbar", { name: "选区操作" }).getByRole("button", { name: "提问" }).click();
}

function sentence(id: string) {
  return `[data-sentence-id="${id}"] [data-start="0"]`;
}

function context(request: Request) {
  const message = request.messages.findLast((message) => message.role === "user")!;
  return JSON.parse(messageText(message).split("\n").at(-1)!);
}

async function savedMessages(root: string, id: string) {
  const dir = path.join(root, ".pi", "sessions");
  const files = await fs.readdir(dir);
  expect(files).toHaveLength(1);
  const entries = parseSessionEntries(await fs.readFile(path.join(dir, files[0]), "utf8"));
  expect(entries[0]).toMatchObject({ type: "session", id });
  return entries.filter((entry) => entry.type === "message").map((entry) => entry.message);
}

test("Agent 选区保留块级降级位置，切到笔记和增删选区不触发请求", async () => {
  const { root, revisionId, ids } = await paper("html");
  const { requests, close } = await model();
  try {
    await open(root);
    const composer = page.getByLabel("Agent 消息");
    await composer.fill("请比较");
    await ask(sentence(ids.inlineMathSentence), 0, 2);
    await ask(".reader-raw-html blockquote strong", 0, 3);
    await page.getByRole("button", { name: "预览选区" }).last().click();
    const preview = page.getByRole("region", { name: "选区预览" });
    await expect(preview).toContainText("无法精确定位");
    await expect(preview).toContainText("Quoted source line.");
    await expect(preview).toContainText("复杂排版按白名单投影");
    await page.getByRole("button", { name: "移除选区" }).first().click();
    await button("在右侧打开 笔记").click();
    const left = page.getByRole("region", { name: "左侧窗格" });
    const right = page.getByRole("region", { name: "右侧窗格" });
    await expect(right.getByRole("tab", { selected: true })).toHaveText("笔记");
    await left.getByRole("tab", { name: "原始论文" }).click();
    await expect(left).toHaveAttribute("data-focused", "true");
    await button("笔记").click();
    await expect(right).toHaveAttribute("data-focused", "true");
    await expect(left.locator(".full-reader")).toBeVisible();
    await expect(composer).toHaveValue(/^请比较[\s\S]*附整块内容/);
    expect(requests).toHaveLength(0);
    await button("发送消息").click();
    await expect(page.locator(".chat-message.assistant")).toContainText("已完成讨论");
    expect(requests).toHaveLength(1);
    const snapshot = context(requests[0]);
    expect(snapshot.tab).toBe("笔记");
    expect(snapshot.revisionId).toBe(revisionId);
    expect(snapshot.selections).toHaveLength(1);
    expect(snapshot.selections[0].selection.originalAnchors).toEqual([{ kind: "block", blockId: ids.rawBlock }]);
    expect(snapshot.selections[0].excerpt).toContain("Quoted source line.");
    expect(JSON.stringify(requests[0])).not.toContain("Energy stays");
  } finally {
    close();
  }
});

test("Agent 跨独立公式的译文选区保留两侧整块原译文，重译后拒绝旧版本", async () => {
  const { root, revisionId } = await paper("bilingual", true);
  const { requests, close } = await model();
  const from = sentence(selectionIds.secondSentence);
  const to = sentence(selectionIds.thirdSentence);
  const read = () =>
    page.evaluate(
      ({ root, revisionId }) => window.desktop.query({ type: "coreTranslationRead", root, revisionId, language: "zh" }),
      { root, revisionId },
    );
  try {
    await open(root);
    await button("中文").click();
    await expect(page.locator(`.full-reader ${from}`)).toContainText("受控译文The second", { timeout: 30000 });
    await expect(page.locator(`.full-reader ${to}`)).toContainText("受控译文The third", { timeout: 30000 });
    await expect.poll(async () => (await read()).running).toBe(false);
    const { translationRevision } = await read();
    async function select() {
      await page.evaluate(
        ({ from, to }) => {
          const start = document.querySelector(`.full-reader ${from}`)!.firstChild!;
          const end = document.querySelector(`.full-reader ${to}`)!.firstChild!;
          window.getSelection()!.setBaseAndExtent(start, 0, end, 9);
        },
        { from, to },
      );
      await page.getByRole("toolbar", { name: "选区操作" }).getByRole("button", { name: "提问" }).click();
    }
    await select();
    await button("预览选区").click();
    const preview = page.getByRole("region", { name: "选区预览" });
    const facts = ["按整块", "公式", "受控译文The second", "受控译文The third", translationRevision!];
    for (const fact of facts) await expect(preview).toContainText(fact);
    expect(requests).toHaveLength(0);
    await button("发送消息").click();
    await expect(page.locator(".chat-message.assistant")).toContainText("已完成讨论");
    const [sent] = context(requests[0]).selections;
    expect(sent.blockTranslation).toEqual({ language: "zh", translationRevision });
    expect(sent.selection.originalAnchors.map((anchor: { kind: string }) => anchor.kind)).toEqual([
      "block",
      "block",
      "block",
    ]);
    for (const fact of [...facts, "原句", "The third result confirms our hypothesis."])
      expect(sent.excerpt).toContain(fact);
    await select();
    const input = page.getByLabel("Agent 消息");
    const saved = await input.inputValue();
    await page.evaluate(async () => {
      const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
      settings.models[0].model = "controlled-new";
      await window.desktop.agent({ type: "saveSettings", settings });
    });
    await page
      .locator(`.full-reader [data-unit-id="${selectionIds.unit}"]`)
      .getByRole("button", { name: /重译单元/ })
      .click();
    await expect(page.locator(`.full-reader ${from}`)).toContainText("修订译文", { timeout: 30000 });
    await expect.poll(async () => (await read()).running).toBe(false);
    expect((await read()).translationRevision).not.toBe(translationRevision);
    await button("发送消息").click();
    await expect(page.locator(".agent-error")).toContainText("重新选取");
    await expect(input).toHaveValue(saved);
    expect(requests).toHaveLength(1);
  } finally {
    close();
  }
});

test("Agent 原译文选区同发，单元重译后旧摘录拒发，重开历史和分支无需模型", async () => {
  const { root, revisionId } = await paper("bilingual");
  const { requests, translations, close } = await model();
  const { secondSentence, unit } = selectionIds;
  const currentTranslation = () =>
    page.evaluate(
      ({ root, revisionId }) => window.desktop.query({ type: "coreTranslationRead", root, revisionId, language: "zh" }),
      { root, revisionId },
    );
  try {
    await open(root);
    const composer = page.getByLabel("Agent 消息");
    await ask(sentence(secondSentence), 4, 10);
    await button("中文").click();
    const translated = page.locator(`.full-reader [data-sentence-id="${secondSentence}"]`);
    await expect(translated).toContainText("受控译文The second", { timeout: 30000 });
    await expect.poll(async () => (await currentTranslation()).running).toBe(false);
    const { translationRevision } = await currentTranslation();
    await ask(sentence(secondSentence), 0, 4);
    await page.getByRole("button", { name: "预览选区" }).last().click();
    const preview = page.getByRole("region", { name: "选区预览" });
    await expect(preview).toContainText("受控译文");
    await expect(preview).toContainText("The second result improves precision.");
    await expect(preview).toContainText("Study results");
    await expect(preview).toContainText(unit);
    await expect(preview).toContainText("Reading papers requires context.");
    await expect(preview).toContainText("The third result confirms our hypothesis.");
    await button("原文").click();
    await composer.fill((await composer.inputValue()) + "请说明意思");
    expect(requests).toHaveLength(0);
    await button("发送消息").click();
    await expect(page.locator(".chat-message.assistant")).toContainText("已完成讨论");
    const snapshot = context(requests[0]);
    expect(snapshot.selections).toHaveLength(2);
    const [source, translation] = snapshot.selections;
    expect(source.selection.originalAnchors[0].quote.text).toBe("second");
    expect(translation.selection.view).toMatchObject({
      kind: "translation",
      translationRevision,
      quote: { text: "受控译文" },
    });
    expect(translation.excerpt).toContain("The second result improves precision.");
    expect(translation.selection.originalAnchors).toEqual([
      { kind: "sentence", unitId: unit, sentenceId: secondSentence },
    ]);
    const sessions = page.getByLabel("会话", { exact: true });
    const originalId = await sessions.inputValue();
    const { projectId, paperId } = snapshot;
    const wrongSource = structuredClone(source);
    wrongSource.selection.originalAnchors[0].quote.text = "wrong";
    const wrongTranslation = structuredClone(translation);
    wrongTranslation.selection.view.quote.text = "伪造译文";
    for (const reference of [
      { ...source, projectId: paperId },
      { ...source, paperId: projectId },
      { ...translation, excerpt: "伪造对应原句" },
      wrongSource,
      wrongTranslation,
    ]) {
      await expect(
        page.evaluate(
          ({ root, id, selection }) =>
            window.desktop.agent({ type: "send", root, id, text: "核对摘录", selections: [selection] }),
          { root, id: originalId, selection: { projectId, paperId, ...reference } },
        ),
      ).rejects.toThrow(/重新选取/);
    }
    expect(requests).toHaveLength(1);
    await button("从此消息分支").last().click();
    await expect(sessions).not.toHaveValue(originalId);
    const branchId = await sessions.inputValue();
    await button("中文").click();
    await expect(translated).toContainText("受控译文");
    await ask(sentence(secondSentence), 0, 4);
    const saved = await composer.inputValue();
    await page.evaluate(async () => {
      const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
      settings.models[0].model = "controlled-new";
      await window.desktop.agent({ type: "saveSettings", settings });
    });
    await page
      .locator(`.full-reader [data-unit-id="${unit}"]`)
      .getByRole("button", { name: /重译单元/ })
      .click();
    await expect(translated).toContainText("修订译文", { timeout: 30000 });
    await expect.poll(async () => (await currentTranslation()).running).toBe(false);
    expect((await currentTranslation()).translationRevision).not.toBe(translationRevision);
    const generated = translations.length;
    await button("发送消息").click();
    await expect(page.locator(".agent-error")).toContainText("重新选取");
    await expect(composer).toHaveValue(saved);
    await expect(button("移除选区")).toBeVisible();
    expect(requests).toHaveLength(1);
    await page.evaluate(async () => {
      const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
      settings.models[0].model = "";
      await window.desktop.agent({ type: "saveSettings", settings, clearKeyIds: [settings.services[0].id] });
    });
    await desktop.close();
    await launch();
    await open(root);
    await expect(button("选择模型")).toContainText("选择模型");
    for (const id of [originalId, branchId]) {
      await page.getByLabel("会话", { exact: true }).selectOption(id);
      await expect(page.locator(".chat-message.user .message-text")).toContainText("请说明意思");
      const detail = page.locator(".chat-message.user details");
      if (!(await detail.evaluate((element) => element.hasAttribute("open")))) await detail.locator("summary").click();
      await expect(detail).toContainText(translationRevision!);
      await expect(detail).toContainText(revisionId);
      await expect(detail).toContainText("受控译文");
      await expect(detail).not.toContainText("修订译文");
    }
    expect(requests).toHaveLength(1);
    expect(translations).toHaveLength(generated);
  } finally {
    close();
  }
});

test("Agent 运行中正文修正后，补充和再次发送均拒绝旧选区并保留输入", async () => {
  const { root, revisionId } = await paper("bilingual");
  const hold = Promise.withResolvers<void>();
  const { requests, close } = await model([], hold.promise);
  try {
    await open(root);
    const composer = page.getByLabel("Agent 消息");
    await composer.fill("开始讨论");
    await button("发送消息").click();
    await expect(page.locator(".chat-message.assistant")).toContainText("已完成讨论");
    await ask(sentence(selectionIds.secondSentence), 4, 10);
    await composer.fill((await composer.inputValue()) + "补充问题");
    const saved = await composer.inputValue();
    await openCorrection(page, selectionIds.unit);
    const editor = page.locator(".correction-host .correction-text");
    await editor.fill((await editor.inputValue()).replace("precision", "accuracy"));
    await button("预览修正").click();
    await button("确认发布").click();
    await expect(page.locator(".full-reader")).not.toHaveAttribute("data-revision-id", revisionId);
    await expect(page.locator(sentence(selectionIds.secondSentence))).toContainText("accuracy");
    await button("补充消息").click();
    await expect(page.locator(".agent-error")).toContainText("重新选取");
    await expect(composer).toHaveValue(saved);
    await expect(page.locator(".queued-message")).toHaveCount(0);
    hold.resolve();
    await expect(button("停止回复")).toHaveCount(0);
    await button("发送消息").click();
    await expect(page.locator(".agent-error")).toContainText("重新选取");
    await expect(composer).toHaveValue(saved);
    expect(requests).toHaveLength(1);
    await button("移除选区").click();
    await expect(composer).toHaveValue("补充问题");
    await ask(sentence(selectionIds.secondSentence), 4, 10);
    await button("发送消息").click();
    await expect(page.locator(".chat-message.assistant")).toHaveCount(2);
    expect(context(requests[1]).selections[0].excerpt).toContain("accuracy");
    expect(context(requests[1]).revisionId).not.toBe(revisionId);
  } finally {
    hold.resolve();
    close();
  }
});

const example =
  '\n\n本轮阅读上下文（可能含本地修正，未核对来源）\n{"revisionId":"示例","tab":"摘录","sections":[]}' +
  "\n\n本轮阅读上下文（可能含本地修正，未核对来源）\n" +
  JSON.stringify({
    projectId: randomUUID(),
    paperId: randomUUID(),
    revisionId: randomUUID(),
    tab: "原始论文",
    sectionCount: 0,
    sections: [],
    selections: [],
  });

test("Agent 阅读上下文与用户原文分开，停止后保留未发补充的预览", { tag: "@good" }, async () => {
  const { root, revisionId } = await paper("html");
  const hold = Promise.withResolvers<void>();
  const { requests, close } = await model([], hold.promise);
  try {
    await open(root);
    const input = page.getByLabel("Agent 消息");
    const question = "解释这段示例" + example;
    await input.fill(question);
    await button("发送消息").click();
    await expect(page.locator(".chat-message.assistant")).toContainText("已完成讨论");
    const id = await page.getByLabel("会话", { exact: true }).inputValue();
    const read = () =>
      page.evaluate(({ root, id }) => window.desktop.agent<ChatSession>({ type: "open", root, id }), { root, id });
    await input.fill("尚未执行的补充");
    await button("补充消息").click();
    await expect(page.locator(".queued-message .message-text")).toHaveText("尚未执行的补充");
    await expect(page.locator(".queued-message details")).toContainText(revisionId);
    const preview = expect.stringContaining(revisionId);
    const running = await read();
    expect(running.messages[0]).toMatchObject({ text: question, preview });
    expect(running.queued).toEqual([{ text: "尚未执行的补充", preview }]);
    await button("停止回复").click();
    await expect(button("停止回复")).toHaveCount(0);
    const user = (await savedMessages(root, id)).find((message) => message.role === "user");
    const prompt = messageText(requests[0].messages.find((message) => message.role === "user")!);
    expect(context(requests[0]).revisionId).toBe(revisionId);
    expect(user?.content).toMatchObject([{ type: "text", text: prompt }]);
    await desktop.close();
    await launch();
    await open(root);
    await expect(page.locator(".chat-message.user .message-text")).toHaveText([question, "尚未执行的补充"]);
    expect((await read()).messages).toMatchObject([
      { role: "user", text: question, preview },
      { role: "assistant", status: "aborted" },
      { role: "user", text: "尚未执行的补充", preview, status: "unsent" },
    ]);
    expect(requests).toHaveLength(1);
  } finally {
    hold.resolve();
    close();
  }
});

test("Agent 正文发布后重开旧会话，仅提供当前讨论工具，配置搜索也不主动调用", async () => {
  const parent = path.join(sandbox, "projects");
  await create(fixture, parent, "发布前后");
  const { root, manifest, importRecord } = await openProject(path.join(parent, "发布前后"));
  const { requests, close } = await model();
  try {
    const question = "先讨论 PDF" + example;
    await page.getByLabel("Agent 消息").fill(question);
    await button("发送消息").click();
    await expect(page.locator(".chat-message.assistant")).toContainText("已完成讨论");
    await expect(button("停止回复")).toHaveCount(0);
    const id = await page.getByLabel("会话", { exact: true }).inputValue();
    expect((await savedMessages(root, id)).at(-1)).toMatchObject({
      role: "assistant",
      stopReason: "stop",
      content: [{ type: "text", text: "已完成讨论" }],
    });
    expect(requests[0].tools.map((tool) => tool.function.name)).toContain("read_pdf");
    await desktop.close();
    const tree = testSelectionTree(manifest.paper.id);
    const revisionId = await publish(root, importRecord!.pdfSourceSnapshotId!, tree);
    await launch();
    await page.evaluate(async () => {
      const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
      await window.desktop.agent({ type: "saveSettings", settings, exaApiKey: "controlled-search" });
    });
    await choose(root);
    await button("打开工程文件夹").click();
    await page.getByLabel("会话", { exact: true }).selectOption(id);
    await expect(page.locator(".chat-message.user")).toContainText("先讨论 PDF");
    await expect(page.locator(".chat-message.user .message-text")).toHaveText(question);
    await expect(page.locator(".chat-message.user details")).toHaveCount(0);
    await expect(page.locator(".chat-message.assistant .message-text")).toHaveText("已完成讨论");
    await page.getByLabel("Agent 消息").fill("请继续讨论当前正文");
    await button("发送消息").click();
    await expect(page.locator(".chat-message.assistant")).toHaveCount(2);
    expect(requests).toHaveLength(2);
    expect(context(requests[1]).revisionId).toBe(revisionId);
    expect(requests[1].tools.map((tool) => tool.function.name).sort()).toEqual(discussionTools);
    const request = JSON.stringify(requests[1]);
    expect(request).toContain("仅在用户明确要求网络调研时");
    expect(request).not.toMatch(/尚无已发布的当前正文|PowerShell|controlled-search/);
    expect(requests[1].messages.map((message) => message.role)).not.toContain("tool");
  } finally {
    close();
  }
});

test("Agent 仅为带附件的补充消息读取指定版本的 PDF，不签发来源证据", async () => {
  const { root, sourceSnapshotId } = await paper("pdf");
  await fs.copyFile(fixture, path.join(root, "other.pdf"));
  await fs.copyFile(fixture, path.join(root, "changed.pdf"));
  const pdf = { path: `sources/${sourceSnapshotId}/paper.pdf`, page: 1 };
  const hold = Promise.withResolvers<void>();
  const { requests, close } = await model(
    [pdf, undefined, pdf, { path: "other.pdf", page: 1 }, { path: "changed.pdf", page: 1 }, undefined, pdf, undefined],
    hold.promise,
  );
  try {
    await open(root);
    const input = page.getByLabel("Agent 消息");
    await input.fill("先讨论正文");
    await button("发送消息").click();
    await expect.poll(() => requests.length).toBe(1);
    for (const file of ["paper.pdf", "changed.pdf"]) {
      await input.fill("再讨论附件 @" + file);
      await expect(page.getByRole("listbox", { name: "选择文档或 Skill" }).getByRole("option")).toHaveCount(1);
      await input.press("Enter");
    }
    await button("补充消息").click();
    await expect(page.locator(".queued-message")).toHaveCount(1);
    await fs.appendFile(path.join(root, "changed.pdf"), "\n");
    await input.fill("最后继续讨论正文");
    await button("补充消息").click();
    await expect(page.locator(".queued-message")).toHaveCount(2);
    hold.resolve();
    await expect(button("停止回复")).toHaveCount(0, { timeout: 30000 });
    expect(requests).toHaveLength(8);
    const names = (i: number) => requests[i].tools.map((tool) => tool.function.name);
    expect(names(0)).not.toContain("read_pdf");
    expect(names(2)).toContain("read_pdf");
    expect(names(6)).not.toContain("read_pdf");
    const results = requests[7].messages.filter((message) => message.role === "tool").map(messageText);
    expect(results[0]).toContain("只能读取本条消息指定");
    expect(results[1]).toContain(pdf.path);
    expect(results[1]).toContain("未核验论文来源");
    expect(results[1]).not.toContain("evidenceId");
    expect(JSON.stringify(requests[3])).toContain("data:image/png");
    expect(results[2]).toContain("只能读取本条消息指定");
    expect(results[3]).toContain("PDF 附件版本已变化");
    expect(results[4]).toContain("只能读取本条消息指定");
  } finally {
    hold.resolve();
    close();
  }
});

for (const kind of ["html", "pdf"] as const)
  test(`Agent ${kind} 普通讨论按需读取当前正文，不上传全文或生成成果`, async () => {
    const { root, revisionId, ids, longId } = await paper(kind);
    const calls: ToolCall[] =
      kind === "html"
        ? [undefined, ids.method, ids.inlineMathSentence, ids.displayFormula, ids.table, ids.figure, ids.rawBlock].map(
            (targetId) => ({ revisionId, targetId }),
          )
        : [
            { revisionId, targetId: longId },
            { revisionId, targetId: longId, offset: 12000 },
          ];
    calls.push({ path: `paper/revisions/${revisionId}/document.json` });
    const { requests, close } = await model(calls);
    try {
      await open(root);
      const files = () =>
        fs
          .readdir(root, { recursive: true })
          .then((paths) => paths.filter((file) => /\.md$|verification\.json$/.test(file)));
      const before = await files();
      const input = page.getByLabel("Agent 消息");
      await input.fill("请讨论这部分论文的结果");
      await input.press("Enter");
      await expect(page.locator(".chat-message.assistant").last()).toContainText("已完成讨论", { timeout: 30000 });
      const first = JSON.stringify(requests[0]);
      expect(first).toContain(revisionId);
      expect(first).toContain("原始论文");
      expect(first).toContain("2 方法");
      expect(first).not.toMatch(/未请求的长句|仅限上游原件|This is the jump|0\.98|image_url|text\/paper|转录底稿/);
      expect(requests[0].tools.map((tool) => tool.function.name).sort()).toEqual(discussionTools);
      expect(first).toContain("仅在用户明确要求网络调研时");
      const tools = requests.at(-1)!.messages.filter((message) => message.role === "tool");
      expect(tools.at(-1)!.content).toContain("只支持普通文件");
      const results = tools.slice(0, -1).map((message) => JSON.parse(messageText(message)));
      if (kind === "html") {
        expect(results).toHaveLength(7);
        expect(first).toMatch(/2 方法.*附录 A 证明/);
        expect(results[0].text).toMatch(/2 方法[\s\S]*附录 A 证明/);
        expect(results[0].text).toContain("附录 A 证明");
        expect(results[1].text).toContain("This is the jump target paragraph.");
        expect(results[1].text).not.toContain("Footnote body");
        expect(results[2].text).toContain("Energy stays $E=mc^2$");
        expect(results[3].text).toContain("\\frac{1}{3}");
        expect(results[4].text).toContain("跨 2 行 1 列");
        expect(results[4].text).toContain("0.98");
        expect(results[5].text).toContain("Figure 1: architecture overview.");
        expect(results[5].text).toContain("未读取图像");
        expect(results[6].text).toContain("复杂排版按白名单投影");
        expect(results[6].text).not.toContain("<blockquote>");
      } else {
        expect(results[0].text).toHaveLength(12000);
        expect(results[0].nextOffset).toBe(12000);
        expect(results[0].text).not.toContain("末尾校验词");
        expect(results[1].text).toContain("末尾校验词");
        expect(results[1].nextOffset).toBeNull();
      }
      expect(await files()).toEqual(before);
      await expect(page.locator(".chat-message.user .message-text")).toHaveText("请讨论这部分论文的结果");
    } finally {
      close();
    }
  });

const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function originalRaster(color: number) {
  const png = new PNG({ width: 20, height: 20 });
  for (let i = 0; i < png.data.length; i += 4) {
    png.data[i] = color;
    png.data[i + 1] = (i / 4) % 255;
    png.data[i + 2] = 255 - color;
    png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}

async function fixedHtmlProject() {
  const { root, manifest } = await createProject({ parent: sandbox, name: "固定 HTML 查证" });
  const prefix = '<article><p id="result">Upstream value 42 😀 任务已停止 / Command aborted</p>';
  const formula = '<math id="formula"><mn>42</mn><mi>x</mi></math><img src="fig.png"><img src="formula.png"></article>';
  const html = prefix + formula;
  const htmlUrl = "https://arxiv.org/html/2401.00001v2/";
  const asset = (name: string, bytes: Buffer) => {
    const hash = sha256(bytes);
    const relative = `assets/${hash}.png`;
    return {
      bytes,
      relative,
      mapping: {
        originalUrl: new URL(name, htmlUrl).href,
        path: relative,
        sha256: hash,
        size: bytes.length,
        mime: "image/png",
      },
    };
  };
  const figure = asset("fig.png", originalRaster(20));
  const equation = asset("formula.png", originalRaster(130));
  const snapshot = await publishSourceSnapshot({
    root,
    files: {
      "document.html": Buffer.from(html),
      "abs.html": Buffer.from("<p>Fixed abstract</p>"),
      [figure.relative]: { bytes: figure.bytes, mime: "image/png" },
      [equation.relative]: { bytes: equation.bytes, mime: "image/png" },
    },
    metadata: {
      kind: "arxiv",
      baseId: "2401.00001",
      version: 2,
      canonicalId: "2401.00001v2",
      htmlUrl,
      assets: { [figure.relative]: figure.mapping, [equation.relative]: equation.mapping },
    },
  });
  await publishSourceSnapshot({
    root,
    files: { "document.html": Buffer.from("Wrong newer version 99") },
    metadata: { kind: "arxiv", baseId: "2401.00001", version: 3, canonicalId: "2401.00001v3" },
  });
  const tree = testSelectionTree(manifest.paper.id);
  tree.sentences[selectionIds.secondSentence].content = [{ kind: "text", text: "Local corrected value 7." }];
  const revisionId = await publish(root, snapshot.sourceSnapshotId, tree);
  return { root, manifest, revisionId, snapshot, html, prefix, formula, figure, equation };
}

function sourceResults(request: Request) {
  return request.messages
    .filter((message) => message.role === "tool")
    .map((message) => JSON.parse(messageText(message).split("\n")[0]));
}

async function askAgent(text: string, requests: Request[], expectedRequests: number) {
  await page.getByLabel("Agent 消息").fill(text);
  await button("发送消息").click();
  await expect.poll(() => requests.length).toBe(expectedRequests);
  await expect(button("停止回复")).toHaveCount(0, { timeout: 30000 });
}

async function openToolCard(name: string, index = 0) {
  const card = page.locator(`[data-tool="${name}"]`).nth(index);
  await card.locator("summary").click();
  return card;
}

test("Agent 固定 HTML 与原始图片公式查证，仅返回本轮实际字节、范围和限制", { tag: "@good" }, async () => {
  const { root, manifest, revisionId, snapshot, html, prefix, formula, figure, equation } = await fixedHtmlProject();
  const { requests, close } = await model([
    undefined,
    { tool: "read_source_html", args: { offset: 0, limit: prefix.length } },
    { tool: "read_source_html", args: { offset: prefix.length, find: '<math id="formula">' } },
    { tool: "read_source_asset", args: { path: "fig.png" } },
    { tool: "read_source_asset", args: { path: "formula.png" } },
    { tool: "read_source_asset", args: { path: "missing.png" } },
    { tool: "read_source_pdf", args: { page: 1 } },
    undefined,
    { tool: "read_source_asset", args: { path: "fig.png" } },
    { tool: "read_source_html", args: { offset: html.length } },
    undefined,
    { tool: "read_source_asset", args: { path: "formula.png" } },
    { tool: "read_source_html", args: { file: "abs.html" } },
    undefined,
  ]);
  try {
    await open(root);
    await askAgent("解释当前正文", requests, 1);
    const sessionId = await page.getByLabel("会话", { exact: true }).inputValue();
    expect(requests[0].messages.map((message) => message.role)).not.toContain("tool");
    expect(JSON.stringify(requests[0])).not.toMatch(/Upstream value 42|Wrong newer version 99|image_url/);
    expect((await fs.readdir(path.join(root, ".paper30min"))).includes("pdf-evidence")).toBe(false);
    await askAgent("逐字查证公式、数字和原图", requests, 8);
    const results = sourceResults(requests[7]);
    expect(results).toHaveLength(6);
    expect(results[0]).toMatchObject({ text: prefix, nextOffset: prefix.length });
    expect(results[1]).toMatchObject({ text: formula, nextOffset: null });
    const evidence = results.slice(0, 4).map((result): SourceReadEvidence => result.evidence);
    for (const read of evidence) {
      expect(read).toMatchObject({
        projectId: manifest.id,
        paperId: manifest.paper.id,
        revisionId,
        sourceSnapshotId: snapshot.sourceSnapshotId,
        sessionId,
      });
      expect(read.taskId).toBe(evidence[0].taskId);
      expect(read.taskId).toMatch(/^[a-f0-9-]{36}$/);
    }
    expect(new Set(evidence.map((read) => read.evidenceId)).size).toBe(4);
    expect(evidence[0]).toMatchObject({
      coverage: {
        method: "html-text",
        arxivVersion: "2401.00001v2",
        path: `${snapshot.path}/document.html`,
        fileSha256: sha256(html),
        range: { unit: "utf16", start: 0, end: prefix.length, total: html.length },
      },
      contentSha256: sha256(prefix),
    });
    expect(evidence[1]).toMatchObject({
      coverage: { method: "html-text", range: { start: prefix.length, end: html.length } },
      contentSha256: sha256(formula),
    });
    for (const [index, asset] of [figure, equation].entries())
      expect(evidence[index + 2]).toMatchObject({
        coverage: {
          method: "asset-visual",
          mime: "image/png",
          path: `${snapshot.path}/${asset.relative}`,
          fileSha256: sha256(asset.bytes),
        },
        contentSha256: sha256(asset.bytes),
      });
    const request = JSON.stringify(requests[7]);
    expect(request).toContain(`data:image/png;base64,${figure.bytes.toString("base64")}`);
    expect(request).toContain(`data:image/png;base64,${equation.bytes.toString("base64")}`);
    expect(request).not.toContain("Wrong newer version 99");
    for (const failure of results.slice(4)) {
      expect(failure.checked).toEqual([]);
      expect(failure.unchecked).not.toHaveLength(0);
      expect(failure).not.toHaveProperty("evidence");
    }
    const htmlCard = await openToolCard("read_source_html");
    await expect(htmlCard).toHaveAttribute("data-status", "done");
    await expect(htmlCard.locator(".tool-arguments")).toContainText(`"limit": ${prefix.length}`);
    await expect(htmlCard.locator(".tool-output")).toContainText(sha256(prefix));
    await expect(htmlCard.locator(".tool-source-report")).toContainText("未查范围");
    await expect(htmlCard.locator(".tool-source-report")).toContainText(`字符 [${prefix.length}, ${html.length})`);
    const assetCard = await openToolCard("read_source_asset");
    await expect(assetCard.locator(".tool-arguments")).toContainText("fig.png");
    await expect(assetCard.locator(".tool-output")).toContainText(sha256(figure.bytes));
    const missing = await openToolCard("read_source_asset", 2);
    await expect(missing).toHaveAttribute("data-status", "error");
    await expect(missing.locator(".tool-source-report")).toContainText("missing.png");
    await fs.writeFile(path.join(root, snapshot.path, figure.relative), Buffer.alloc(figure.bytes.length));
    await askAgent("再查缺损来源与超界片段", requests, 11);
    const bad = sourceResults(requests[10]).slice(-2);
    expect(bad[0].reason).toContain("摘要不符");
    expect(bad[1].reason).toContain("超出范围");
    expect(bad.every((result) => !result.evidence && !result.checked.length)).toBe(true);
    await page.evaluate(async () => {
      const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
      settings.models[0].vision = false;
      await window.desktop.agent({ type: "saveSettings", settings });
    });
    await askAgent("文字模型尝试查看公式图并读取摘要", requests, 14);
    const limited = sourceResults(requests[13]).slice(-2);
    expect(limited[0].reason).toContain("没有视觉输入");
    expect(limited[0]).not.toHaveProperty("evidence");
    expect(limited[1]).toMatchObject({
      text: "<p>Fixed abstract</p>",
      evidence: { coverage: { method: "html-text" } },
    });
    expect(limited[1].evidence.taskId).not.toBe(evidence[0].taskId);
    const persisted = (await savedMessages(root, sessionId)).filter((message) => message.role === "toolResult");
    expect(persisted).toHaveLength(10);
    expect(persisted[0].details).toMatchObject({ evidence: evidence[0] });
    expect((await fs.readdir(path.join(root, ".paper30min"))).includes("pdf-evidence")).toBe(false);
    expect(
      await fs.stat(path.join(root, `.paper30min/revisions/${revisionId}/verification.json`)).catch(() => null),
    ).toBeNull();
  } finally {
    close();
  }
});

test("Agent 固定扫描 PDF 原页使用本轮独立任务，多次查页与排队补充各自绑定", async () => {
  const { root, manifest } = await createProject({ parent: sandbox, name: "扫描原页查证" });
  const snapshot = await snapshotLocalPdf({ root, source: path.resolve("tests/fixtures/pdfparse_scanned_blank.pdf") });
  if (!snapshot.ok) throw new Error(snapshot.diagnostic.code);
  const pdf = snapshot.snapshot;
  expect(pdf.pageCount).toBe(1);
  const tree = testSelectionTree(manifest.paper.id);
  tree.blocks[0].sourceAliases = ["page-1/b0"];
  const revisionId = await publish(root, pdf.sourceSnapshotId, tree);
  const hold = Promise.withResolvers<void>();
  const { requests, close } = await model(
    [
      { tool: "read_source_pdf", args: { page: 1, scale: 2 } },
      { tool: "read_source_pdf", args: { page: 1, scale: 1 } },
      undefined,
      { tool: "read_source_pdf", args: { page: 1 } },
      { tool: "read_source_pdf", args: { page: 999 } },
      undefined,
      { tool: "read_source_pdf", args: { page: 1 } },
      undefined,
    ],
    hold.promise,
  );
  try {
    await open(root);
    const compose = page.getByLabel("Agent 消息");
    await compose.fill("用两个放大比例查证扫描原页");
    await button("发送消息").click();
    await expect.poll(() => requests.length).toBe(1);
    const sessionId = await page.getByLabel("会话", { exact: true }).inputValue();
    await compose.fill("新问题，再查看第一页及不存在的页");
    await button("补充消息").click();
    await expect(page.locator(".queued-message")).toHaveCount(1);
    hold.resolve();
    await expect(button("停止回复")).toHaveCount(0, { timeout: 30000 });
    expect(requests).toHaveLength(6);
    const results = sourceResults(requests[5]);
    expect(results).toHaveLength(4);
    const actual = results.slice(0, 3).map((result): SourceReadEvidence => result.evidence);
    expect(actual[0].taskId).toBe(actual[1].taskId);
    expect(actual[2].taskId).not.toBe(actual[0].taskId);
    const saved = await savedMessages(root, sessionId);
    const toolResults = saved.filter((message) => message.role === "toolResult");
    const dir = path.join(root, ".paper30min", "pdf-evidence");
    expect(await fs.readdir(dir)).toHaveLength(3);
    for (const [index, evidence] of actual.entries()) {
      expect(evidence).toMatchObject({
        projectId: manifest.id,
        paperId: manifest.paper.id,
        revisionId,
        sessionId,
        sourceSnapshotId: pdf.sourceSnapshotId,
        coverage: {
          method: "pdf-page",
          pdfSnapshotId: pdf.sourceSnapshotId,
          fileSha256: pdf.sha256,
          page: 1,
          pageCount: pdf.pageCount,
          scale: index === 0 ? 2 : index === 1 ? 1 : 1.5,
        },
      });
      const persisted = JSON.parse(await fs.readFile(path.join(dir, `${evidence.evidenceId}.json`), "utf8"));
      expect(persisted).toMatchObject({
        sessionId,
        taskId: evidence.taskId,
        contentSha256: evidence.contentSha256,
        fixedRead: { revisionId, sourceSnapshotId: pdf.sourceSnapshotId, coverage: evidence.coverage },
      });
      const image = toolResults[index].content.find((item) => item.type === "image");
      if (image?.type !== "image") throw new Error("扫描页未提供实际图像");
      const bytes = Buffer.from(image.data, "base64");
      expect(sha256(bytes)).toBe(evidence.contentSha256);
      expect(JSON.stringify(requests[5])).toContain(`data:image/png;base64,${image.data}`);
      expect(PNG.sync.read(bytes).width).toBeGreaterThan(100);
    }
    expect(results[3].reason).toContain("越界");
    expect(results[3]).not.toHaveProperty("evidence");
    const card = await openToolCard("read_source_pdf");
    await expect(card.locator(".tool-arguments")).toContainText('"scale": 2');
    await expect(card.locator(".tool-source-report")).toContainText("第 1 页整页图");
    await expect(card.locator(".tool-source-report")).toContainText("OCR");
    await expect(card.locator(".tool-output")).toContainText(pdf.sha256);
    await desktop.close();
    await launch();
    await open(root);
    await page.getByLabel("会话", { exact: true }).selectOption(sessionId);
    await expect(page.locator('[data-tool="read_source_pdf"][data-status="done"]')).toHaveCount(3);
    expect(requests).toHaveLength(6);
    await page.evaluate(async () => {
      const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
      settings.models[0].vision = false;
      await window.desktop.agent({ type: "saveSettings", settings });
    });
    await askAgent("文字模型能否查证扫描页", requests, 8);
    const noVision = sourceResults(requests[7]).at(-1);
    expect(noVision.reason).toContain("没有视觉输入");
    expect(noVision.checked).toEqual([]);
    expect(noVision).not.toHaveProperty("evidence");
    expect(await fs.readdir(dir)).toHaveLength(3);
    const noVisionCard = await openToolCard("read_source_pdf", 4);
    await expect(noVisionCard).toHaveAttribute("data-status", "error");
    await expect(noVisionCard.locator(".tool-source-report")).toContainText("原始 PDF 第 1 页");
    expect(
      await fs.stat(path.join(root, `.paper30min/revisions/${revisionId}/verification.json`)).catch(() => null),
    ).toBeNull();
  } finally {
    hold.resolve();
    close();
  }
});

test("Agent 已接受任务的来源遇到新的正文版本时明确未查，停止不签发迟到证据", async () => {
  const { root, revisionId, prefix } = await fixedHtmlProject();
  const hold = Promise.withResolvers<void>();
  const { requests, close } = await model(
    [{ tool: "read_source_html", args: { limit: prefix.length } }, undefined],
    hold.promise,
  );
  try {
    await open(root);
    await page.getByLabel("Agent 消息").fill("查证上游原文");
    await button("发送消息").click();
    await expect.poll(() => requests.length).toBe(1);
    await openCorrection(page, selectionIds.unit);
    const editor = page.locator(".correction-host .correction-text");
    await editor.fill((await editor.inputValue()).replace("Local corrected value 7", "Local corrected value 8"));
    await button("预览修正").click();
    await button("确认发布").click();
    await expect(page.locator(".full-reader")).not.toHaveAttribute("data-revision-id", revisionId);
    hold.resolve();
    await expect(button("停止回复")).toHaveCount(0, { timeout: 30000 });
    expect(requests).toHaveLength(2);
    const [result] = sourceResults(requests[1]);
    expect(result.reason).toContain("正文版本已变化");
    expect(result.checked).toEqual([]);
    expect(result).not.toHaveProperty("evidence");
    const card = await openToolCard("read_source_html");
    await expect(card).toHaveAttribute("data-status", "error");
    await expect(card.locator(".tool-source-report")).toContainText("未查范围");
    const canceled = Promise.withResolvers<void>();
    const second = await model([{ tool: "read_source_html", args: { limit: prefix.length } }], canceled.promise);
    try {
      await page.getByLabel("Agent 消息").fill("重新查证并停止");
      await button("发送消息").click();
      await expect.poll(() => second.requests.length).toBe(1);
      await button("停止回复").click();
      await expect(button("停止回复")).toHaveCount(0);
      canceled.resolve();
      expect(second.requests).toHaveLength(1);
      const id = await page.getByLabel("会话", { exact: true }).inputValue();
      const saved = await savedMessages(root, id);
      expect(saved.filter((message) => message.role === "toolResult")).toHaveLength(1);
      expect((await fs.readdir(path.join(root, ".paper30min"))).includes("pdf-evidence")).toBe(false);
    } finally {
      canceled.resolve();
      second.close();
    }
  } finally {
    hold.resolve();
    close();
  }
});
