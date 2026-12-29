import { test, expect } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { createProject } from "../src/main/project-core";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import type { ChatSession } from "../src/shared/contracts";
import type { VerificationRecord } from "../src/shared/verification";
import type { SourceReadEvidence } from "../src/shared/source-evidence";
import { choose, create, desktop, fixture, launch, page, registerDesktopFixture, sandbox } from "./desktop-fixture";
import { messageText, model, publish, type Reply, type Request, type ToolCall } from "./agent-fixture";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";
import { openCorrection, readerAction } from "./reader-actions";

registerDesktopFixture();

const button = (name: string) => page.getByRole("button", { name, exact: true });
const approval = () => page.getByRole("region", { name: "确认本次操作" });
const session = () => page.getByLabel("会话", { exact: true });

async function verificationProject() {
  const { root, manifest } = await createProject({ parent: sandbox, name: "核验授权" });
  const source = await snapshotLocalPdf({ root, source: fixture });
  if (!source.ok) throw new Error(source.diagnostic.code);
  const tree = testSelectionTree(manifest.paper.id);
  tree.atoms = {};
  tree.sentences[ids.sentence].content = [
    { kind: "text", text: "SampleNet: Contrastive Distillation for Neural Paper Summarization" },
  ];
  tree.units[ids.unit].sourceAliases = ["page-1/b0"];
  const revisionId = await publish(root, source.snapshot.sourceSnapshotId, tree);
  await choose(root);
  await button("打开工程文件夹").click();
  await expect(page.locator(".full-reader")).toHaveAttribute("data-revision-id", revisionId);
  const verification = path.join(root, ".paper30min", "revisions", revisionId, "verification.json");
  return { root, revisionId, pdfSnapshotId: source.snapshot.sourceSnapshotId, verification };
}

async function send(text: string, select = true) {
  if (select) {
    const span = page.locator(`.full-reader [data-sentence-id="${ids.sentence}"] [data-start="0"]`);
    await span.evaluate((el) => {
      const node = el.firstChild!;
      window.getSelection()!.setBaseAndExtent(node, 0, node, 9);
    });
    await page.getByRole("toolbar", { name: "选区操作" }).getByRole("button", { name: "提问" }).click();
    await expect(button("预览选区")).toBeVisible();
  }
  const composer = page.getByLabel("Agent 消息");
  await composer.fill((await composer.inputValue()) + text);
  await button("发送消息").click();
}

async function finished(requests: Request[], count: number) {
  await expect.poll(() => requests.length, { timeout: 30000 }).toBe(count);
  await expect(button("停止回复")).toHaveCount(0, { timeout: 30000 });
  await expect(approval()).toHaveCount(0);
  expect(requests).toHaveLength(count);
}

function write(name: string): ToolCall {
  return { tool: "write", args: { path: "notes/" + name + ".md", content: name } };
}

test("Agent 同一条回复逐项授权，拒绝第二项停止剩余操作", async () => {
  const { requests, close } = await model([[write("a"), write("b"), write("c")]]);
  try {
    const parent = path.join(sandbox, "projects");
    const notes = path.join(parent, "逐项授权", "notes");
    await create(fixture, parent, "逐项授权");
    await send("分别写入三篇笔记。", false);
    const target = approval().locator(".approval-target");
    await expect(target).toHaveText("notes/a.md", { timeout: 30000 });
    expect(await fs.readdir(notes)).toEqual([]);
    await button("仅允许这一次").click();
    await expect(target).toHaveText("notes/b.md");
    expect(await fs.readFile(path.join(notes, "a.md"), "utf8")).toBe("a");
    expect(await fs.readdir(notes)).toEqual(["a.md"]);
    await button("拒绝并停止").click();
    await finished(requests, 1);
    expect(await fs.readdir(notes)).toEqual(["a.md"]);
    await button("所有工程").click();
    await page.getByRole("button", { name: /逐项授权/ }).click();
    await expect(session()).toBeVisible();
    await expect(approval()).toHaveCount(0);
    expect(await fs.readdir(notes)).toEqual(["a.md"]);
    expect(requests).toHaveLength(1);
  } finally {
    close();
  }
});

test("Agent 小窗口仍可核对长预览并拒绝，未批准前不创建文件", async () => {
  const pathName = "notes/" + "等待批准".repeat(21) + ".md";
  const { requests, close } = await model([
    { tool: "write", args: { path: pathName, content: "预览".repeat(2500) + "末尾" } },
  ]);
  try {
    const parent = path.join(sandbox, "projects");
    await create(fixture, parent, "窄窗确认");
    await send("准备长笔记", false);
    await expect(approval()).toBeVisible({ timeout: 30000 });
    await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(560, 500));
    await button("展开 Agent").click();
    await expect(approval().locator("pre")).toContainText("末尾");
    await expect(button("拒绝并停止")).toBeInViewport({ ratio: 1 });
    await expect(button("仅允许这一次")).toBeInViewport({ ratio: 1 });
    await expect(button("停止回复")).toBeInViewport({ ratio: 1 });
    expect(await approval().evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await button("拒绝并停止").click();
    await finished(requests, 1);
    expect(await fs.readdir(path.join(parent, "窄窗确认", "notes"))).toEqual([]);
  } finally {
    close();
  }
});

test("Agent 离开再重开工程，不接受旧会话中尚待确认的操作", async () => {
  const { requests, close } = await model([write("stale")]);
  try {
    const parent = path.join(sandbox, "projects");
    const root = path.join(parent, "撤销确认");
    await create(fixture, parent, "撤销确认");
    await send("申请新建一篇笔记", false);
    await expect(approval()).toContainText("notes/stale.md", { timeout: 30000 });
    const { id, approval: pending } = await current(root);
    await button("所有工程").click();
    await page.getByRole("button", { name: /撤销确认/ }).click();
    await expect(session()).toHaveValue(id);
    await expect(
      page.evaluate(
        ({ root, id, requestId }) => window.desktop.agent({ type: "decide", root, id, requestId, allow: true }),
        { root, id, requestId: pending!.id },
      ),
    ).rejects.toThrow(/已结束/);
    await finished(requests, 1);
    expect(await fs.readdir(path.join(root, "notes"))).toEqual([]);
  } finally {
    close();
  }
});

test("Agent 允许后离开工程会停止已批准但尚未落盘的操作", async () => {
  const command = "Write-Output '已启动'; Start-Sleep -Seconds 40; Set-Content notes/late.txt late";
  const { requests, close } = await model([{ tool: "bash", args: { command } }]);
  try {
    const parent = path.join(sandbox, "projects");
    await create(fixture, parent, "中止操作");
    await send("批准后延时生成文件", false);
    await expect(approval()).toContainText(command, { timeout: 30000 });
    const id = await session().inputValue();
    await button("仅允许这一次").click();
    await expect(page.locator('[data-tool="bash"] .tool-output')).toContainText("已启动", { timeout: 30000 });
    await button("所有工程").click();
    await page.getByRole("button", { name: /中止操作/ }).click();
    await expect(session()).toHaveValue(id);
    await finished(requests, 1);
    expect(await fs.readdir(path.join(parent, "中止操作", "notes"))).toEqual([]);
    await send("继续讨论", false);
    await finished(requests, 2);
  } finally {
    close();
  }
});

function verify(evidenceId: string): ToolCall {
  return { tool: "verify_source_pdf", args: { evidenceIds: [evidenceId] } };
}

const readPage: ToolCall = { tool: "read_source_pdf", args: { page: 1 } };

function verifyRead(request: Request) {
  const result = request.messages.findLast((message) => message.role === "tool")!;
  const receipt: SourceReadEvidence = JSON.parse(messageText(result).split("\n")[0]).evidence;
  return verify(receipt.evidenceId);
}

async function current(root: string) {
  return page.evaluate(({ root, id }) => window.desktop.agent<ChatSession>({ type: "open", root, id }), {
    root,
    id: await session().inputValue(),
  });
}

async function checkRecorded(id: string) {
  await readerAction(page, "来源与诊断");
  const panel = page.locator(".source-panel");
  await panel.getByRole("button", { name: "查看核验详情（1 条记录）" }).click();
  await expect(panel).toContainText("Agent 会话 " + id);
  await expect(panel).toContainText("第 1 页，仅页级定位");
  await expect(panel).toContainText("句内偏移 [0, 9)");
  await expect(panel).toContainText("SampleNet");
  await page.keyboard.press("Escape");
}

test("Agent 本轮核验分开讨论、拒绝与登记，旧确认和证据不能重放，重开可查实际范围", { tag: "@good" }, async () => {
  test.setTimeout(120000);
  const replies: Reply[] = [];
  const { requests, close } = await model(replies);
  try {
    const { root, revisionId, pdfSnapshotId, verification } = await verificationProject();
    const manifest = path.join(root, "paper30min.json");
    const before = await fs.readFile(manifest);
    const absent = () => expect(fs.stat(verification)).rejects.toMatchObject({ code: "ENOENT" });
    await send("普通解释，不登记。", false);
    await finished(requests, 1);
    expect(requests[0].tools.map((tool) => tool.function.name)).not.toContain("verify_source_pdf");
    const sessionId = await session().inputValue();
    await absent();

    replies.push(readPage, verifyRead);
    await send("先对照原始 PDF，再申请登记这段原文。");
    await expect(approval()).toContainText("SampleNet", { timeout: 30000 });
    await expect(approval()).toContainText("第 1 页");
    await expect(approval()).toContainText(pdfSnapshotId);
    await expect(approval()).toContainText(revisionId);
    const old = (await current(root)).approval!;
    expect(old.kind).toBe("verify");
    expect(requests).toHaveLength(3);
    await absent();
    await button("拒绝并停止").click();
    await finished(requests, 3);
    await expect(page.locator(".agent-error")).toContainText("已拒绝");
    await absent();

    let receipt = "";
    replies.push(
      readPage,
      (request) => {
        const call = verifyRead(request);
        if ("tool" in call) receipt = (call.args.evidenceIds as string[])[0];
        return call;
      },
      () => verify(receipt),
    );
    await send("重新查证，本次允许登记刚才所选的范围。");
    await expect(approval()).toContainText("SampleNet", { timeout: 30000 });
    expect(await session().inputValue()).toBe(sessionId);
    expect(requests[3].tools.map((tool) => tool.function.name)).toContain("verify_source_pdf");
    await expect(
      page.evaluate(
        ({ root, id, requestId }) => window.desktop.agent({ type: "decide", root, id, requestId, allow: true }),
        { root, id: sessionId, requestId: old.id },
      ),
    ).rejects.toThrow(/已结束/);
    await absent();
    expect(requests).toHaveLength(5);
    await button("仅允许这一次").click();
    await finished(requests, 7);
    const registered = await fs.readFile(verification, "utf8");
    const { records }: { records: VerificationRecord[] } = JSON.parse(registered);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      verifiedRevisionId: revisionId,
      pdfSnapshotId,
      pages: [1],
      actor: { kind: "agent", sessionId, evidenceIds: [receipt] },
      coverage: [{ nodeId: ids.sentence, range: { start: 0, end: 9 }, quote: "SampleNet" }],
    });
    const consumed = JSON.parse(
      await fs.readFile(path.join(root, ".paper30min", "pdf-evidence", receipt + ".json"), "utf8"),
    );
    expect(consumed.consumedAt).toBeTruthy();
    expect(records[0].actor).toMatchObject({ taskId: consumed.taskId });
    const cards = page.locator('[data-tool="verify_source_pdf"]');
    await expect(cards.nth(1)).toContainText("完成");
    await expect(cards.nth(1).locator(".tool-output")).toContainText(records[0].verificationId);
    await expect(cards.nth(2)).toContainText("失败");
    await expect(cards.nth(2).locator(".tool-output")).toContainText("未登记核验");
    expect(requests.some((request) => JSON.stringify(request).includes(old.id))).toBe(false);
    await checkRecorded(sessionId);

    replies.push(verify(receipt));
    await send("沿用上轮证据");
    await finished(requests, 9);
    await expect(cards.last()).toContainText("失败");
    await button("从此消息分支").last().click();
    await expect(session()).not.toHaveValue(sessionId);
    expect(requests).toHaveLength(9);
    await expect(approval()).toHaveCount(0);
    replies.push(verify(receipt));
    await send("尝试使用分支前的证据");
    await finished(requests, 11);
    await expect(cards.last()).toContainText("失败");
    expect(await fs.readFile(verification, "utf8")).toBe(registered);
    expect(await fs.readFile(manifest)).toEqual(before);

    await desktop.close();
    await launch();
    await page.getByRole("button", { name: /核验授权/ }).click();
    await checkRecorded(sessionId);
    await expect(approval()).toHaveCount(0);
    expect(requests).toHaveLength(11);
    expect(await fs.readFile(verification, "utf8")).toBe(registered);
  } finally {
    close();
  }
});

test("Agent 等待核验时停止或正文推进，不登记、不继承确认", async () => {
  test.setTimeout(90000);
  const replies: Reply[] = [readPage, verifyRead, readPage, verifyRead];
  const { requests, close } = await model(replies);
  try {
    const { root, revisionId, verification } = await verificationProject();
    await send("对照选区并登记");
    await expect(approval()).toContainText("SampleNet", { timeout: 30000 });
    const { id, approval: pending } = await current(root);
    await button("停止回复").click();
    await finished(requests, 2);
    await expect(
      page.evaluate(
        ({ root, id, requestId }) => window.desktop.agent({ type: "decide", root, id, requestId, allow: true }),
        { root, id, requestId: pending!.id },
      ),
    ).rejects.toThrow(/已结束/);
    await expect(fs.stat(verification)).rejects.toMatchObject({ code: "ENOENT" });
    await send("重新对照选区并登记");
    await expect(approval()).toContainText("SampleNet", { timeout: 30000 });
    await openCorrection(page, ids.unit);
    const editor = page.locator(".correction-host .correction-text");
    await editor.fill((await editor.inputValue()).replace("SampleNet", "RevisedNet"));
    await button("预览修正").click();
    await button("确认发布").click();
    await expect(page.locator(".full-reader")).not.toHaveAttribute("data-revision-id", revisionId);
    await expect(page.locator(".full-reader")).toContainText("RevisedNet");
    await button("仅允许这一次").click();
    await finished(requests, 5);
    await expect(page.locator('[data-tool="verify_source_pdf"]').last()).toContainText("失败");
    await expect(fs.stat(verification)).rejects.toMatchObject({ code: "ENOENT" });
    await readerAction(page, "来源与诊断");
    await expect(page.locator(".source-panel")).toContainText("无核验记录");
  } finally {
    close();
  }
});
