import { expect, test, type Locator } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { create, desktop, fixture, page, registerDesktopFixture, sandbox } from "./desktop-fixture";

registerDesktopFixture();

const button = (name: string, region: Locator | typeof page = page) =>
  region.getByRole("button", { name, exact: true });
const editor = (pane: Locator) => pane.getByRole("textbox", { name: "Markdown 源码" });
const preview = (pane: Locator) => pane.getByRole("article", { name: "Markdown 阅读" });

async function openNote(text: string, name = "笔记工程") {
  const parent = path.join(sandbox, "projects");
  await create(fixture, parent, name);
  const root = path.join(parent, name);
  const file = path.join(root, "notes/并读.md");
  await fs.writeFile(file, text);
  await button("笔记").click();
  await button("并读.md").click();
  const left = page.getByRole("region", { name: "左侧窗格" });
  const right = page.getByRole("region", { name: "右侧窗格" });
  await expect(preview(left)).toBeVisible();
  return { left, right, root, file };
}

async function duplicate(pane: Locator) {
  await button("更多操作", pane).click();
  await page.getByRole("menuitem", { name: "在新视图中打开" }).click();
}

test("Markdown 新视图共享正文，选区、滚动、模式和撤销分别保留", { tag: "@good" }, async () => {
  const body = "\r\n\n" + "段落\r\n\r\n".repeat(100);
  const { left, right, file } = await openNote("首行" + body + "末尾");
  await button("编辑", left).click();
  const first = editor(left);
  await first.press("Control+Home");
  await first.press("Shift+End");
  await duplicate(left);
  await expect(first).toBeVisible();
  await expect(preview(right)).toContainText("首行");
  await expect(right.getByRole("main")).toBeFocused();
  await preview(right).evaluate((element) => (element.scrollTop = 320));
  await button("编辑", right).click();
  const second = editor(right);
  await second.press("Control+End");
  await second.press("x");
  await expect.poll(() => right.locator(".cm-scroller").evaluate((element) => element.scrollTop)).toBeGreaterThan(320);
  await expect.poll(() => left.locator(".cm-scroller").evaluate((element) => element.scrollTop)).toBe(0);
  await first.press("y");
  await expect(first).toContainText("y");
  await second.press("Enter");
  await second.press("z");
  await second.press("Control+s");
  await expect.poll(() => fs.readFile(file, "utf8")).toBe("y" + body + "末尾x\r\nz");
  await button("阅读", right).click();
  await expect.poll(() => preview(right).evaluate((element) => element.scrollTop)).toBe(320);
  await expect(preview(right)).toContainText("末尾x");
  await first.press("Control+z");
  await expect(preview(right)).toContainText("首行");
  await button("编辑", right).click();
  await second.press("w");
  await second.press("Control+s");
  await expect.poll(() => fs.readFile(file, "utf8")).toBe("首行" + body + "末尾x\r\nzw");
});

test("Markdown 保存中换栏继续输入，组合输入结束后只写入最新草稿", async () => {
  const { left, right, file } = await openNote("原文");
  await duplicate(left);
  await button("编辑", left).click();
  await button("编辑", right).click();
  const first = editor(left);
  const second = editor(right);
  const cdp = await page.context().newCDPSession(page);
  const gate = await desktop.evaluateHandle(({ ipcMain }) => {
    type Handler = (event: Electron.IpcMainInvokeEvent, command: { type: string; text: string }) => Promise<unknown>;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers;
    const invoke = handlers.get("project:command")!;
    const pending = Promise.withResolvers<void>();
    const saved: string[] = [];
    handlers.set("project:command", async (event, command) => {
      if (command.type === "saveMarkdown") {
        saved.push(command.text);
        await pending.promise;
      }
      return invoke(event, command);
    });
    return {
      saved,
      release: pending.resolve,
      restore() {
        pending.resolve();
        handlers.set("project:command", invoke);
      },
    };
  });
  try {
    await first.press("Control+End");
    await first.press("x");
    await first.press("Control+s");
    await expect.poll(() => gate.evaluate((state) => state.saved)).toEqual(["原文x"]);
    await expect(second).toContainText("原文x");
    await second.press("Control+Home");
    await cdp.send("Input.imeSetComposition", { text: "pin", selectionStart: 3, selectionEnd: 3 });
    await expect(first).toContainText("pin原文x");
    await first.dispatchEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13 });
    await expect(first.locator(".cm-line")).toHaveCount(2);
    await expect(second.locator(".cm-line")).toHaveCount(1);
    await cdp.send("Input.imeSetComposition", { text: "pinyin", selectionStart: 6, selectionEnd: 6 });
    await expect(first).toContainText("pinyin原文x");
    await gate.evaluate((state) => state.release());
    await expect.poll(() => fs.readFile(file, "utf8")).toBe("原文x");
    await button("关闭 并读.md", left).evaluate((element: HTMLButtonElement) => element.click());
    await expect(first).toHaveCount(0);
    await expect(second).toBeFocused();
    await page.waitForTimeout(800);
    expect(await fs.readFile(file, "utf8")).toBe("原文x");
    await cdp.send("Input.insertText", { text: "拼" });
    await expect(second).toContainText("拼原文x");
    await expect.poll(() => fs.readFile(file, "utf8")).toBe("拼原文x\n");
    expect(await gate.evaluate((state) => state.saved)).toEqual(["原文x", "拼原文x\n"]);
  } finally {
    await gate.evaluate((state) => state.restore());
    await cdp.detach();
  }
});
