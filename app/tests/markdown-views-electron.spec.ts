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
  await button("阅读导航").click();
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
  await expect.poll(() => preview(right).evaluate((element) => element.scrollTop)).toBe(320);
  await button("编辑", right).click();
  await second.press("w");
  await second.press("Control+s");
  await expect.poll(() => fs.readFile(file, "utf8")).toBe("首行" + body + "末尾x\r\nzw");
});

function holdMarkdown(type: "saveMarkdown" | "readMarkdown", stage: "request" | "response" = "request") {
  return desktop.evaluateHandle(
    ({ ipcMain }, { type, stage }) => {
      type Request = { type: "saveMarkdown"; text: string } | { type: "readMarkdown"; path: string };
      type Handler = (event: Electron.IpcMainInvokeEvent, command: Request) => Promise<unknown>;
      const channel = type === "readMarkdown" ? "project:query" : "project:command";
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers;
      const invoke = handlers.get(channel)!;
      const pending = Promise.withResolvers<void>();
      const saved: string[] = [];
      const readPaths: string[] = [];
      handlers.set(channel, async (event, command) => {
        if (command.type !== type) return invoke(event, command);
        if (command.type === "readMarkdown") readPaths.push(command.path);
        else saved.push(command.text);
        if (stage === "request") await pending.promise;
        const result = await invoke(event, command);
        if (stage === "response") await pending.promise;
        return result;
      });
      return {
        saved,
        readPaths,
        release: pending.resolve,
        restore() {
          pending.resolve();
          handlers.set(channel, invoke);
        },
      };
    },
    { type, stage },
  );
}

test("Markdown 保存中换栏继续输入，组合输入结束后只写入最新草稿", async () => {
  const { left, right, file } = await openNote("原文");
  await duplicate(left);
  await button("编辑", left).click();
  await button("编辑", right).click();
  const first = editor(left);
  const second = editor(right);
  const cdp = await page.context().newCDPSession(page);
  const gate = await holdMarkdown("saveMarkdown");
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
    await gate.dispose();
    await cdp.detach();
  }
});

test("Markdown 组合输入期间另一栏撤销删除时保留原有混合换行", async () => {
  const { left, right, file } = await openNote("A\r\nB\nC");
  await duplicate(left);
  await button("编辑", left).click();
  await button("编辑", right).click();
  const first = editor(left);
  const second = editor(right);
  await first.press("Control+End");
  await first.press("Home");
  await first.press("Backspace");
  await expect(second.locator(".cm-line")).toHaveText(["A", "BC"]);
  const cdp = await page.context().newCDPSession(page);
  try {
    await second.press("Control+End");
    await cdp.send("Input.imeSetComposition", { text: "pin", selectionStart: 3, selectionEnd: 3 });
    await expect(first.locator(".cm-line")).toHaveText(["A", "BCpin"]);
    await first.dispatchEvent("keydown", { key: "z", code: "KeyZ", keyCode: 90, ctrlKey: true });
    await expect(first.locator(".cm-line")).toHaveText(["A", "B", "Cpin"]);
    await expect(second.locator(".cm-line")).toHaveText(["A", "BCpin"]);
    await cdp.send("Input.imeSetComposition", { text: "pinyin", selectionStart: 6, selectionEnd: 6 });
    await expect(first.locator(".cm-line")).toHaveText(["A", "B", "Cpinyin"]);
    await cdp.send("Input.insertText", { text: "拼" });
    for (const pane of [left, right]) await expect(editor(pane).locator(".cm-line")).toHaveText(["A", "B", "C拼"]);
    await expect.poll(() => fs.readFile(file, "utf8")).toBe("A\r\nB\nC拼");
  } finally {
    await cdp.detach();
  }
});

test("Markdown 保存回执晚到时保留另一栏的新输入和后续磁盘版本", async () => {
  const { left, right, file } = await openNote("原文");
  await duplicate(left);
  await button("编辑", left).click();
  const gate = await holdMarkdown("saveMarkdown", "response");
  try {
    await editor(left).press("Control+End");
    await editor(left).press("x");
    await editor(left).press("Control+s");
    await expect.poll(() => fs.readFile(file, "utf8")).toBe("原文x");
    await button("编辑", right).click();
    await editor(right).press("Control+End");
    await editor(right).press("y");
    await editor(right).press("Control+s");
    await expect(left.getByRole("status")).toContainText("正在保存");
    await fs.writeFile(file, "外部终稿");
    await button("刷新工程").click();
    await gate.evaluate((state) => state.release());
    for (const pane of [left, right]) {
      await expect(editor(pane)).toHaveText("原文xy");
      await button("查看双方内容", pane).click();
      await expect(pane.getByRole("textbox", { name: "当前磁盘内容" })).toHaveValue("外部终稿");
    }
    expect(await gate.evaluate((state) => state.saved)).toEqual(["原文x"]);
    expect(await fs.readFile(file, "utf8")).toBe("外部终稿");
  } finally {
    await gate.evaluate((state) => state.restore());
    await gate.dispose();
  }
});

test("Markdown 双栏共享冲突，覆盖时复核磁盘版本，丢弃后两栏都读取磁盘", async () => {
  const { left, right, file } = await openNote("原文");
  await button("编辑", left).click();
  const first = editor(left);
  await first.press("Control+End");
  await first.press("x");
  await fs.writeFile(file, "外部一");
  await expect(left.getByRole("alert")).toContainText("文档已在外部修改");
  await duplicate(left);
  await expect(preview(right)).toContainText("原文x");
  for (const pane of [left, right]) {
    await expect(pane.getByRole("alert")).toContainText("文档已在外部修改");
    await button("查看双方内容", pane).click();
    await expect(pane.getByRole("textbox", { name: "当前磁盘内容" })).toHaveValue("外部一");
  }
  await button("返回编辑器", left).click();
  await first.press("y");
  await expect(right.getByRole("textbox", { name: "我的未保存内容" })).toHaveValue("原文xy");
  await button("保存我的版本", right).click();
  await fs.writeFile(file, "外部二");
  await button("确认覆盖").click();
  await expect(right.getByRole("textbox", { name: "当前磁盘内容" })).toHaveValue("外部二");
  expect(await fs.readFile(file, "utf8")).toBe("外部二");
  await button("保存我的版本", right).click();
  await button("确认覆盖").click();
  await expect.poll(() => fs.readFile(file, "utf8")).toBe("原文xy");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await first.press("z");
  await fs.writeFile(file, "外部三");
  await expect(left.getByRole("alert")).toContainText("文档已在外部修改");
  await button("查看双方内容", left).click();
  await button("丢弃我的编辑", left).click();
  await button("确认丢弃").click();
  await expect(first).toHaveText("外部三");
  await expect(preview(right)).toHaveText("外部三");
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await fs.readFile(file, "utf8")).toBe("外部三");
});

test("Markdown 改名移动后保留两栏，移走放回可重试，缺失时可另开或关闭最后一个视图", { tag: "@good" }, async () => {
  const { left, right, root, file } = await openNote("原文");
  await duplicate(left);
  await button("编辑", left).click();
  const first = editor(left);
  await first.press("Control+End");
  await first.press("x");
  await button("改名或移动", right).click();
  await page.getByLabel("工程内相对路径").fill("整理.markdown");
  await button("保存").click();
  const moved = path.join(root, "整理.markdown");
  const elsewhere = file;
  await expect(page.getByRole("tab", { name: "整理.markdown" })).toHaveCount(2);
  expect(await fs.readFile(moved, "utf8")).toBe("原文x");
  await fs.rename(moved, elsewhere);
  await button("刷新工程").click();
  for (const pane of [left, right]) await expect(pane.getByRole("alert")).toContainText("整理.markdown");
  await first.press("y");
  await expect(preview(right)).toHaveText("原文xy");
  const reads = await holdMarkdown("readMarkdown");
  try {
    await fs.rename(elsewhere, moved);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => reads.evaluate((state) => state.readPaths)).toContain("整理.markdown");
    expect(await fs.readFile(moved, "utf8")).toBe("原文x");
    const before = await reads.evaluate((state) => state.readPaths.length);
    await button("放回后重试", right).click();
    await expect
      .poll(() => reads.evaluate((state, start) => state.readPaths.slice(start), before))
      .toContain("整理.markdown");
  } finally {
    await reads.evaluate((state) => state.restore());
    await reads.dispose();
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect.poll(() => fs.readFile(moved, "utf8")).toBe("原文xy");
  await fs.rename(moved, elsewhere);
  await expect(left.getByRole("alert")).toContainText("整理.markdown");
  await expect(right.getByRole("alert")).toContainText("整理.markdown");
  await first.press("z");
  await button("另开文件", right).click();
  await button("并读.md").click();
  await expect(preview(right)).toHaveText("原文xy");
  await expect(first).toHaveText("原文xyz");
  await button("关闭 整理.markdown", right).evaluate((element: HTMLButtonElement) => {
    element
      .closest('[role="tablist"]')!
      .querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')!
      .click();
    element.click();
  });
  await expect(page.getByRole("tab", { name: "整理.markdown" })).toHaveCount(1);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button("关闭此视图", left).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await button("继续编辑").click();
  await expect(first).toHaveText("原文xyz");
  await button("关闭此视图", left).click();
  await button("放弃并离开").click();
  await expect(page.getByRole("tab", { name: "整理.markdown" })).toHaveCount(0);
  expect(await fs.readFile(elsewhere, "utf8")).toBe("原文xy");
  await button("所有工程").click();
  const other = await openNote("另一工程", "另一工程");
  await duplicate(other.left);
  await expect(preview(other.right)).toHaveText("另一工程");
  await expect(preview(other.left)).toHaveText("另一工程");
});

test("Markdown 工程重开时保留缺失的两个页签，放回空笔记后可直接编辑", { tag: "@good" }, async () => {
  const { left, right, file } = await openNote("");
  await duplicate(left);
  await button("编辑", right).click();
  await expect(editor(right)).toBeFocused();
  await button("所有工程").click();
  const recent = page.getByRole("button", { name: /笔记工程/ });
  await expect(recent).toBeVisible();
  const moved = path.join(sandbox, "暂存.md");
  await fs.rename(file, moved);
  await recent.click();
  const tabs = page.getByRole("tab", { name: "并读.md" });
  await expect(tabs).toHaveCount(2);
  for (const pane of [left, right]) {
    await expect(pane.getByRole("tab", { selected: true })).toHaveText("并读.md");
    await expect(pane.getByRole("alert")).toContainText("notes/并读.md");
  }
  await button("所有页签", right).click();
  await page.getByRole("menuitem", { name: "移到左侧窗格" }).click();
  await expect(right).toHaveCount(0);
  await expect(left.getByRole("tab", { name: "并读.md" })).toHaveCount(2);
  await expect(page.getByRole("alert")).toContainText("notes/并读.md");
  await fs.rename(moved, file);
  const source = page.getByRole("textbox", { name: "Markdown 源码" });
  await expect(source).toBeVisible();
  await source.press("x");
  await tabs.first().click();
  await expect(page.getByRole("article", { name: "Markdown 阅读" })).toHaveText("x");
  await expect.poll(() => fs.readFile(file, "utf8")).toBe("x");
});
