import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { desktop, launch, page, registerDesktopFixture } from "./desktop-fixture";
import { selectionIds as ids } from "./fixtures/document-selection";
import { button, approval, intent, note, save, card, open, setup, select, send, done } from "./agent-results-fixture";
import { model } from "./agent-fixture";
registerDesktopFixture();
const annotate = (comment: string) => ({ tool: "create_annotation", args: { comment } });

async function sendAnnotation() {
  await intent().selectOption("annotation");
  await button("发送消息").click();
}

test("Agent 原生批注与笔记独立，批注记录变化阻止写入，重开仍能核对", async () => {
  test.setTimeout(90000);
  const { requests, close } = await model([save("# 独立笔记"), annotate("保留这段观察"), annotate("这条发生冲突")]);
  try {
    const { root, revisionId, file } = await setup();
    const sidecar = path.join(root, ".paper30min", "revisions", revisionId, "annotations.json");
    await select();
    await send();
    await expect(approval()).toContainText(note, { timeout: 30000 });
    await button("仅允许这一次").click();
    await done(requests, 1);
    const markdown = await fs.readFile(file, "utf8");
    await select();
    await sendAnnotation();
    await expect(approval()).toContainText("保留这段观察");
    await expect(approval()).toContainText("原文摘录  first");
    await expect(fs.stat(sidecar)).rejects.toMatchObject({ code: "ENOENT" });
    await button("仅允许这一次").click();
    await done(requests, 2);
    const names = requests[1].tools.map((item) => item.function.name);
    expect(names).toContain("create_annotation");
    expect(names).not.toContain("save_result");
    const { records } = JSON.parse(await fs.readFile(sidecar, "utf8"));
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      kind: "note",
      comment: "保留这段观察",
      selection: {
        baseRevision: revisionId,
        view: { kind: "source" },
        originalAnchors: [{ kind: "range", quote: { text: "first" } }],
      },
    });
    await expect(card("create_annotation").locator(".tool-output")).toContainText(records[0].id);
    await select();
    await sendAnnotation();
    await expect(approval()).toContainText("这条发生冲突");
    await button("高亮与批注（1）").click();
    const panel = page.getByRole("region", { name: "高亮与批注" });
    await expect(panel).toContainText("保留这段观察");
    await panel.getByRole("button", { name: "删除此记录" }).click();
    await expect(panel).toContainText("暂无高亮或批注");
    await page.keyboard.press("Escape");
    await button("仅允许这一次").click();
    await done(requests, 3);
    expect(JSON.parse(await fs.readFile(sidecar, "utf8")).records).toEqual([]);
    expect(await fs.readFile(file, "utf8")).toBe(markdown);
    await desktop.close();
    await launch();
    await open(root);
    await expect(card("create_annotation")).toHaveAttribute("data-status", "error");
    await expect(card("create_annotation").locator(".tool-output")).toContainText("批注记录已变化");
    await expect(card("create_annotation").locator(".tool-arguments")).toContainText("这条发生冲突");
    await expect(page.locator('[data-tool="create_annotation"]').first().locator(".tool-output")).toContainText(
      records[0].id,
    );
    expect(requests).toHaveLength(3);
  } finally {
    close();
  }
});

test("Agent 拒绝批注与停止生成分别记录原因，均不创建记录或追问", async () => {
  const { requests, close } = await model([annotate("拒绝"), annotate("停止")]);
  try {
    const { root, revisionId } = await setup();
    const sidecar = path.join(root, ".paper30min", "revisions", revisionId, "annotations.json");
    for (const [label, count, reason] of [
      ["拒绝并停止", 1, "读者已拒绝"],
      ["停止回复", 2, "任务已停止"],
    ] as const) {
      await select();
      await sendAnnotation();
      await expect(approval()).toBeVisible({ timeout: 30000 });
      await button(label).click();
      await done(requests, count);
      await expect(card("create_annotation").locator(".tool-output")).toContainText(reason);
      await expect(fs.stat(sidecar)).rejects.toMatchObject({ code: "ENOENT" });
    }
  } finally {
    close();
  }
});

test("Agent 译文精确批注只写一次，确认前重译阻止旧选区落盘", async () => {
  test.setTimeout(90000);
  const { requests, close } = await model([annotate("精确译句"), annotate("过期译句")]);
  try {
    const { root, revisionId } = await setup();
    const sidecar = path.join(root, ".paper30min", "revisions", revisionId, "annotations.json");
    await button("中文").click();
    const sentence = page.locator(`.full-reader [data-sentence-id="${ids.sentence}"]`);
    await expect(sentence).toContainText("受控译文The first", { timeout: 30000 });
    await expect
      .poll(async () =>
        page.evaluate(
          async ({ root, revisionId }) =>
            (await window.desktop.query({ type: "coreTranslationRead", root, revisionId, language: "zh" })).running,
          { root, revisionId },
        ),
      )
      .toBe(false);
    await select(1, 4);
    await sendAnnotation();
    await expect(approval()).toContainText("精确译句", { timeout: 30000 });
    await button("仅允许这一次").click();
    await done(requests, 1);
    const before = await fs.readFile(sidecar, "utf8");
    expect(JSON.parse(before).records).toMatchObject([
      {
        comment: "精确译句",
        selection: { view: { kind: "translation", quote: { text: "控译文" }, ranges: [{ start: 1, end: 4 }] } },
      },
    ]);
    await select(1, 4);
    await sendAnnotation();
    await expect(approval()).toContainText("过期译句");
    await page.evaluate(async () => {
      const settings = await window.desktop.agent<import("../src/shared/contracts").AgentSettings>({
        type: "settings",
      });
      settings.models[0].model = "controlled-new";
      await window.desktop.agent({ type: "saveSettings", settings });
    });
    await page
      .locator(`.full-reader [data-unit-id="${ids.unit}"]`)
      .getByRole("button", { name: /重译单元/ })
      .click();
    await expect(sentence).toContainText("修订译文", { timeout: 30000 });
    await button("仅允许这一次").click();
    await done(requests, 2);
    await expect(card("create_annotation")).toHaveAttribute("data-status", "error");
    await expect(card("create_annotation").locator(".tool-output")).toContainText("译文");
    expect(await fs.readFile(sidecar, "utf8")).toBe(before);
  } finally {
    close();
  }
});
