import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import { createServer } from "node:http";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import type { AgentSettings } from "../src/shared/contracts";
import { choose, fixture, page, registerDesktopFixture, sandbox } from "./desktop-fixture";
import { complexReaderTree } from "./fixtures/reader/complex-document";

registerDesktopFixture();

interface Request {
  messages: { role: string; content: string }[];
  tools: { function: { name: string } }[];
}

type ToolCall = { targetId?: string; revisionId: string; offset?: number } | { path: string };

async function model(answers: ToolCall[] = []) {
  const requests: Request[] = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const part of request) raw += part;
    requests.push(JSON.parse(raw));
    const call = answers.shift();
    const delta = call
      ? {
          tool_calls: [
            {
              index: 0,
              id: "read-" + requests.length,
              type: "function",
              function: { name: "path" in call ? "read" : "read_document", arguments: JSON.stringify(call) },
            },
          ],
        }
      : { content: "已完成讨论" };
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const chunk = (delta: object, finish_reason: string | null) =>
      "data: " +
      JSON.stringify({ id: "reading", model: "controlled", choices: [{ index: 0, delta, finish_reason }] }) +
      "\n\n";
    response.end(chunk(delta, null) + chunk({}, call ? "tool_calls" : "stop") + "data: [DONE]\n\n");
  });
  const ready = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", ready.resolve);
  await ready.promise;
  const port = (server.address() as { port: number }).port;
  await page.evaluate(async (port) => {
    const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
    settings.services[0].baseUrl = `http://127.0.0.1:${port}/v1`;
    settings.models[0].model = "controlled";
    await window.desktop.agent({ type: "saveSettings", settings, apiKey: "controlled-chat" });
  }, port);
  return {
    requests,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

async function paper(kind: "html" | "pdf") {
  const { root, manifest } = await createProject({ parent: sandbox, name: "讨论" + kind });
  const { tree, ids } = complexReaderTree(manifest.paper.id);
  for (const block of tree.blocks) {
    if (block.kind === "figure") {
      block.asset = null;
      block.warning = "未保存图片，仅提供图注。";
    }
  }
  const longId = tree.units[ids.longUnit].sentenceIds[0];
  tree.sentences[longId].content = [{ kind: "text", text: "未请求的长句".repeat(2400) + "末尾校验词" }];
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
  return { root, revisionId, ids, longId };
}

async function open(root: string) {
  await choose(root);
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
  await expect(page.locator(".full-reader [data-sentence-id]").first()).toBeVisible();
}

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
      expect(requests[0].tools.map((tool) => tool.function.name).sort()).toEqual(["read", "read_document"]);
      const tools = requests.at(-1)!.messages.filter((message) => message.role === "tool");
      expect(tools.at(-1)!.content).toContain("只支持普通文件");
      const results = tools.slice(0, -1).map((message) => JSON.parse(message.content));
      if (kind === "html") {
        expect(results).toHaveLength(7);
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
