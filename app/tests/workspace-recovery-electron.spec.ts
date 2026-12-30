import { expect, test, type Locator } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { createProject } from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import { openWorkspace, saveWorkspace } from "../src/main/workspace-store";
import type { WorkspaceLayout } from "../src/shared/workspace";
import { choose, desktop, launch, page, registerDesktopFixture, sandbox } from "./desktop-fixture";

registerDesktopFixture();

const button = (name: string, region: Locator | typeof page = page) =>
  region.getByRole("button", { name, exact: true });
const left = () => page.getByRole("region", { name: "左侧窗格" });
const right = () => page.getByRole("region", { name: "右侧窗格" });
const preview = (region: Locator) => region.getByRole("article", { name: "Markdown 阅读" });
const editor = (region: Locator) => region.getByRole("textbox", { name: "Markdown 源码" });
const divider = () => page.getByRole("separator", { name: "调整文档窗格宽度" });
const manifest = (root: string) => fs.readFile(path.join(root, "paper30min.json"), "utf8");
const pointer = (root: string) => path.join(root, ".paper30min/workspace/current.json");
const note = "笔记开头\n\n" + "实验内容\n\n".repeat(100);

async function project() {
  const {
    root,
    manifest: { id },
  } = await createProject({ parent: sandbox, name: "恢复工作区" });
  await releaseProjectWriter(root);
  await fs.mkdir(path.join(root, "notes"), { recursive: true });
  await fs.writeFile(path.join(root, "notes/实验.md"), note);
  await fs.writeFile(path.join(root, "notes/记录.md"), "一些记录");
  await fs.writeFile(
    path.join(root, ".paper30min-reading.json"),
    JSON.stringify({
      tabs: [
        { key: "records", path: "notes/记录.md", title: "记录.md" },
        {
          key: "lab",
          path: "notes/实验.md",
          title: "实验.md",
          markdown: { mode: "read", scroll: 0, readScroll: 200, cursor: 0 },
        },
      ],
      active: "lab",
      pdf: {},
    }),
  );
  return { root, id, original: await manifest(root) };
}

async function open(root: string) {
  await choose(root);
  await button("打开工程文件夹").click();
}

async function snapshot(root: string, id: string) {
  const { recovery } = await openWorkspace(root, id);
  if (recovery.status !== "ready") throw new Error("没有可直接恢复的工作区：" + recovery.status);
  return recovery.layout;
}

test("旧单栏接续后建立双栏，恢复焦点、顺序、选区与滚动，随工程重启搬迁", async () => {
  const { root, id, original } = await project();
  await open(root);
  await expect(left().getByRole("tab")).toHaveText(["记录.md", "实验.md"]);
  await expect(left().getByRole("tab", { selected: true })).toHaveText("实验.md");
  await expect.poll(() => preview(left()).evaluate((el) => el.scrollTop)).toBe(200);
  await button("编辑", left()).click();
  await editor(left()).press("Control+Home");
  await editor(left()).press("End");
  await editor(left()).press("Shift+Home");
  await button("更多操作", left()).click();
  await page.getByRole("menuitem", { name: "在新视图中打开" }).click();
  await expect(preview(right())).toContainText("笔记开头");
  await divider().press("ArrowRight");
  await divider().press("ArrowRight");
  await preview(right()).evaluate((el) => {
    el.scrollTop = 390;
  });
  await expect
    .poll(async () => {
      const { recovery } = await openWorkspace(root, id);
      return recovery.status === "ready" && recovery.layout.panes[1]?.tabs[0].markdown?.readScroll;
    })
    .toBe(390);
  const saved = await snapshot(root, id);
  expect(saved.focused).toBe(saved.panes[1]!.id);
  expect(saved.ratio).toBe(60);
  expect(saved.panes[0].tabs[1].markdown).toMatchObject({ mode: "edit", cursor: 0, selectionAnchor: 4 });
  expect(JSON.stringify(saved)).not.toContain(sandbox);
  await button("所有工程").click();
  await open(root);
  await expect(right().getByRole("main")).toBeFocused();
  await expect(divider()).toHaveAttribute("aria-valuenow", "60");
  await expect(editor(left())).toBeVisible();
  await expect.poll(() => preview(right()).evaluate((el) => el.scrollTop)).toBe(390);
  await desktop.close();
  const moved = path.join(sandbox, "搬迁后");
  await fs.rename(root, moved);
  await launch();
  await open(moved);
  await expect(right().getByRole("main")).toBeFocused();
  await expect(left().getByRole("tab")).toHaveText(["记录.md", "实验.md"]);
  await expect(left().getByRole("tab", { selected: true })).toHaveText("实验.md");
  await expect(right().getByRole("tab", { selected: true })).toHaveText("实验.md");
  await expect(divider()).toHaveAttribute("aria-valuenow", "60");
  await expect.poll(() => preview(right()).evaluate((el) => el.scrollTop)).toBe(390);
  await editor(left()).press("x");
  await expect.poll(() => fs.readFile(path.join(moved, "notes/实验.md"), "utf8")).toBe("x" + note.slice(4));
  await expect(preview(right())).toContainText("x");
  expect(await manifest(moved)).toBe(original);
});

test("外部移走文件保留缺失页签，主动关闭所有页签后重开仍为空", async () => {
  const { root, id, original } = await project();
  await fs.rename(path.join(root, "notes/实验.md"), path.join(sandbox, "暂存.md"));
  await open(root);
  await expect(left().getByRole("alert")).toContainText("notes/实验.md");
  await button("关闭此视图", left()).click();
  await expect(preview(left())).toHaveText("一些记录");
  await button("关闭 记录.md", left()).click();
  await expect(page.getByText("尚未打开文档")).toBeVisible();
  await button("所有工程").click();
  await open(root);
  await expect(page.getByText("尚未打开文档")).toBeVisible();
  expect((await snapshot(root, id)).panes[0].tabs).toEqual([]);
  expect(await manifest(root)).toBe(original);
});

function layout(title: string): WorkspaceLayout {
  const tab = { key: "entry", title, path: "notes/" + title, kind: "file" as const };
  return {
    panes: [{ id: "a", tabs: [tab], active: tab.key }],
    focused: "a",
    ratio: 50,
    recent: [tab.key],
    reader: {},
    pdf: {},
    pdfViews: {},
  };
}

test("恢复指针不可写时保留上一份完整现场，提示后可重试当前布局", async () => {
  const { root, id, original } = await project();
  const baseline = layout("记录.md");
  await saveWorkspace(root, id, null, baseline);
  await open(root);
  await expect(preview(left())).toHaveText("一些记录");
  const file = pointer(root);
  const backup = path.join(sandbox, "原指针.json");
  const saved = await fs.readFile(file, "utf8");
  await fs.rename(file, backup);
  await fs.mkdir(file);
  try {
    await button("更多操作", left()).click();
    await page.getByRole("menuitem", { name: "在新视图中打开" }).click();
    await expect(right().getByRole("tab")).toHaveText("记录.md");
    await expect(page.getByRole("alert")).toContainText("保存工作区时遇到问题");
    expect(await fs.readFile(backup, "utf8")).toBe(saved);
  } finally {
    await fs.rmdir(file);
    await fs.rename(backup, file);
  }
  expect(await snapshot(root, id)).toEqual(baseline);
  await button("重试保存").click();
  await expect(button("重试保存")).toHaveCount(0);
  expect((await snapshot(root, id)).panes).toHaveLength(2);
  await button("所有工程").click();
  await open(root);
  await expect(preview(right())).toHaveText("一些记录");
  expect(await manifest(root)).toBe(original);
});

test("竞争现场须明确选择，取消保留指针，选择生效且不更改正文", async () => {
  const { root, id, original } = await project();
  await saveWorkspace(root, id, null, layout("实验.md"));
  const conflict = await saveWorkspace(root, id, null, layout("记录.md"));
  if (conflict.recovery.status !== "choose") throw new Error("未形成竞争");
  const target = conflict.recovery.options.find((option) => option.titles.includes("记录.md"))!;
  const before = await fs.readFile(pointer(root), "utf8");
  await open(root);
  const dialog = page.getByRole("dialog", { name: "选择要恢复的工作区" });
  await expect(dialog.getByRole("button", { name: /恢复这份现场/ })).toHaveCount(2);
  await button("取消", dialog).click();
  await expect(dialog).toHaveCount(0);
  expect(await fs.readFile(pointer(root), "utf8")).toBe(before);
  await open(root);
  await button("恢复这份现场 · " + target.id.slice(0, 8), dialog).click();
  await expect(preview(left())).toHaveText("一些记录");
  await button("所有工程").click();
  await open(root);
  await expect(preview(left())).toHaveText("一些记录");
  expect(await manifest(root)).toBe(original);
});

test("损坏的最新现场只在读者选择后切回完整上一份", async () => {
  const { root, id, original } = await project();
  const first = await saveWorkspace(root, id, null, layout("记录.md"));
  await saveWorkspace(root, id, first.base, layout("实验.md"));
  const before = await fs.readFile(pointer(root), "utf8");
  const session = JSON.parse(before).selected.id;
  const broken = path.join(root, ".paper30min/workspace/sessions", session, "layout.json");
  await fs.writeFile(broken, "{");
  await open(root);
  const dialog = page.getByRole("dialog", { name: "选择要恢复的工作区" });
  await expect(dialog).toContainText("记录.md");
  await expect(dialog).toContainText(/损坏|无效|读取|校验/);
  expect(await fs.readFile(pointer(root), "utf8")).toBe(before);
  await dialog.getByRole("button", { name: /恢复这份现场/ }).click();
  await expect(preview(left())).toHaveText("一些记录");
  expect((await snapshot(root, id)).panes[0].tabs[0].title).toBe("记录.md");
  expect(await fs.readFile(broken, "utf8")).toBe("{");
  expect(await manifest(root)).toBe(original);
});

test("B7 Markdown 外改后，关闭最后视图默认保留，搬迁后先对照最新磁盘内容", async () => {
  const { root, id } = await project();
  await open(root);
  await button("编辑", left()).click();
  await editor(left()).press("Control+Home");
  await page.keyboard.insertText("未保存的笔记");
  await fs.writeFile(path.join(root, "notes/实验.md"), "外部版本");
  await expect(button("查看双方内容")).toBeVisible();
  await button("关闭 实验.md").click();
  await expect(button("保留并关闭")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor(left())).toContainText("未保存的笔记");
  await button("关闭 实验.md").click();
  await button("保留并关闭").click();
  await expect(button("找回草稿 · notes/实验.md")).toBeVisible();
  await desktop.close();
  const moved = path.join(sandbox, "新位置");
  await fs.rename(root, moved);
  const file = path.join(moved, "notes/实验.md");
  await fs.writeFile(file, "最新磁盘内容");
  await launch();
  await open(moved);
  await button("找回草稿 · notes/实验.md").click();
  await expect(page.getByLabel("我的未保存内容")).toHaveValue("未保存的笔记" + note);
  await expect(page.getByLabel("当前磁盘内容")).toHaveValue("最新磁盘内容");
  await button("关闭 实验.md").click();
  await button("放弃并离开").click();
  await button("所有工程").click();
  await expect(button("打开工程文件夹")).toBeVisible();
  expect((await snapshot(moved, id)).drafts ?? []).toHaveLength(0);
  expect(await fs.readFile(file, "utf8")).toBe("最新磁盘内容");
});

test("B7 写入失败阻止关闭，原记录不变，输入可复制并能重试", async () => {
  const { root, id } = await project();
  await open(root);
  await button("编辑", left()).click();
  await editor(left()).press("Control+Home");
  await page.keyboard.insertText("第一份输入");
  await fs.writeFile(path.join(root, "notes/实验.md"), "外部内容");
  await expect(button("查看双方内容")).toBeVisible();
  await expect.poll(async () => (await snapshot(root, id)).drafts?.[0].payload).toContain("第一份输入");
  const file = pointer(root);
  const backup = path.join(sandbox, "保留原指针.json");
  const saved = await fs.readFile(file, "utf8");
  await fs.rename(file, backup);
  await fs.mkdir(file);
  try {
    await editor(left()).press("Control+Home");
    await page.keyboard.insertText("最后一次输入");
    await button("关闭 实验.md").click();
    await button("保留并关闭").click();
    await expect(page.getByText(/保存工作区时遇到问题/)).toBeVisible();
    await expect(editor(left())).toContainText("最后一次输入");
    await button("查看可复制内容").click();
    await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue(/最后一次输入第一份输入/);
    await expect(button("复制草稿")).toBeEnabled();
    await page.keyboard.press("Escape");
    await button("关闭 实验.md").click();
    await button("放弃并离开").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(editor(left())).toContainText("最后一次输入第一份输入");
    expect(await fs.readFile(backup, "utf8")).toBe(saved);
  } finally {
    await fs.rmdir(file);
    await fs.rename(backup, file);
  }
  await button("重试保存").click();
  await expect(button("重试保存")).toHaveCount(0);
  await expect.poll(async () => (await snapshot(root, id)).drafts?.[0].payload).toContain("最后一次输入第一份输入");
  const closed = desktop.waitForEvent("close");
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].destroy());
  await closed;
  await launch();
  await open(root);
  await expect(page.getByLabel("我的未保存内容")).toHaveValue("最后一次输入第一份输入" + note);
  expect(await fs.readFile(path.join(root, "notes/实验.md"), "utf8")).toBe("外部内容");
});

test("B7 取消创建工程后，原笔记继续自动保存", async () => {
  const { root } = await project();
  await open(root);
  await button("编辑", left()).click();
  await editor(left()).press("Control+Home");
  await page.keyboard.insertText("继续保存");
  await button("从 arXiv 新建工程").click();
  const dialog = page.getByRole("dialog", { name: "从 arXiv 新建工程" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => fs.readFile(path.join(root, "notes/实验.md"), "utf8")).toBe("继续保存" + note);
});

test("B7 保存一直失败时取消离开能取回草稿，也可明确离开且不损伤旧记录", async () => {
  const { root, id } = await project();
  await open(root);
  await button("编辑", left()).click();
  await editor(left()).press("Control+Home");
  await page.keyboard.insertText("上次输入");
  const file = path.join(root, "notes/实验.md");
  await fs.writeFile(file, "磁盘版本");
  await expect(button("查看双方内容")).toBeVisible();
  await expect.poll(async () => (await snapshot(root, id)).drafts?.[0].payload).toContain("上次输入");
  const backup = path.join(sandbox, "原指针.json");
  await fs.rename(pointer(root), backup);
  await fs.mkdir(pointer(root));
  try {
    await editor(left()).press("Control+Home");
    await page.keyboard.insertText("未能保存");
    await button("所有工程").click();
    const dialog = page.getByRole("dialog", { name: "工作区未能保存" });
    await expect(dialog).toContainText("复制");
    await page.keyboard.press("Escape");
    await expect(editor(left())).toContainText("未能保存上次输入");
    await button("查看可复制内容").click();
    await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue(/未能保存上次输入/);
    await page.keyboard.press("Escape");
    await button("所有工程").click();
    await button("仍然离开", dialog).click();
    await expect(button("打开工程文件夹")).toBeVisible();
  } finally {
    await fs.rmdir(pointer(root));
    await fs.rename(backup, pointer(root));
  }
  const saved = (await snapshot(root, id)).drafts?.[0].payload;
  expect(saved).toContain("上次输入");
  expect(saved).not.toContain("未能保存");
  expect(await fs.readFile(file, "utf8")).toBe("磁盘版本");
});

test("B7 输入不再变动，离开仍会核对被另一实例更新的恢复现场", async () => {
  const { root, id } = await project();
  await open(root);
  await button("编辑", left()).click();
  await editor(left()).press("Control+Home");
  await page.keyboard.insertText("仅本窗口的编辑");
  const file = path.join(root, "notes/实验.md");
  await fs.writeFile(file, "外部版本");
  await expect(button("查看双方内容")).toBeVisible();
  await expect.poll(async () => (await snapshot(root, id)).drafts?.[0].payload).toContain("仅本窗口的编辑");
  await saveWorkspace(root, id, (await openWorkspace(root, id)).base, layout("记录.md"));
  const external = JSON.parse(await fs.readFile(pointer(root), "utf8")).selected;
  await button("所有工程").click();
  await expect(button("打开工程文件夹")).toBeVisible();
  const { recovery } = await openWorkspace(root, id);
  if (recovery.status !== "choose") throw new Error("缺少离开时保留的本窗口草稿");
  expect(recovery.options).toHaveLength(2);
  expect(JSON.parse(await fs.readFile(pointer(root), "utf8")).selected).toEqual(external);
  await open(root);
  const own = recovery.options.find((entry) => entry.drafts === 1)!;
  await button("恢复这份现场 · " + own.id.slice(0, 8)).click();
  await expect(page.getByLabel("我的未保存内容")).toHaveValue("仅本窗口的编辑" + note);
  await expect(page.getByLabel("当前磁盘内容")).toHaveValue("外部版本");
});

test("B7 运行时发现竞争，后续输入仍能单独保留并在重开时选择", async () => {
  const { root, id, original } = await project();
  await open(root);
  await button("编辑", left()).click();
  await editor(left()).press("Control+Home");
  await page.keyboard.insertText("第一份输入");
  const file = path.join(root, "notes/实验.md");
  await fs.writeFile(file, "外部版本");
  await expect(button("查看双方内容")).toBeVisible();
  await expect.poll(async () => (await snapshot(root, id)).drafts?.[0].payload).toContain("第一份输入");
  const other = await saveWorkspace(root, id, (await openWorkspace(root, id)).base, layout("记录.md"));
  expect(other.recovery.status).toBe("ready");
  const saved = JSON.parse(await fs.readFile(pointer(root), "utf8")).selected;
  await editor(left()).press("Control+Home");
  await page.keyboard.insertText("竞争后");
  await expect(page.getByText(/当前输入已单独保留/)).toBeVisible();
  await editor(left()).press("Control+Home");
  await page.keyboard.insertText("最后输入");
  await button("所有工程").click();
  await expect(button("打开工程文件夹")).toBeVisible();
  const { recovery } = await openWorkspace(root, id);
  if (recovery.status !== "choose") throw new Error("应保留竞争现场");
  expect(recovery.options).toHaveLength(2);
  expect(JSON.parse(await fs.readFile(pointer(root), "utf8")).selected).toEqual(saved);
  const own = recovery.options.find((entry) => entry.drafts === 1)!;
  expect(own.id).not.toBe(saved.id);
  await open(root);
  const dialog = page.getByRole("dialog", { name: "选择要恢复的工作区" });
  await expect(dialog).toContainText("1 份草稿");
  await button("恢复这份现场 · " + own.id.slice(0, 8), dialog).click();
  await expect(page.getByLabel("我的未保存内容")).toHaveValue("最后输入竞争后第一份输入" + note);
  await expect(page.getByLabel("当前磁盘内容")).toHaveValue("外部版本");
  expect(await fs.readFile(file, "utf8")).toBe("外部版本");
  expect(await manifest(root)).toBe(original);
});

test("B7 单份草稿索引损坏时可复制完整原文，不自动套用损坏的现场", async () => {
  const { root, id } = await project();
  const first = await saveWorkspace(root, id, null, layout("记录.md"));
  const draft = {
    id: crypto.randomUUID(),
    title: "实验.md",
    kind: "markdown" as const,
    payload: JSON.stringify({ version: 1, text: "最后一次未发布的编辑" }),
  };
  await saveWorkspace(root, id, first.base, { ...layout("实验.md"), drafts: [draft] });
  const before = await fs.readFile(pointer(root), "utf8");
  const session = JSON.parse(before).selected.id;
  const directory = path.join(root, ".paper30min/workspace/sessions", session, "drafts", draft.id);
  await fs.writeFile(path.join(directory, "record.json"), "{");
  await open(root);
  const dialog = page.getByRole("dialog", { name: "选择要恢复的工作区" });
  await expect(dialog.getByRole("textbox")).toHaveValue(/最后一次未发布的编辑/);
  await expect(button("复制草稿", dialog)).toBeEnabled();
  await expect(dialog.getByRole("button", { name: /恢复这份现场/ })).toHaveCount(1);
  expect(await fs.readFile(pointer(root), "utf8")).toBe(before);
  await dialog.getByRole("button", { name: /恢复这份现场/ }).click();
  await expect(preview(left())).toHaveText("一些记录");
  expect(await fs.readFile(path.join(directory, "payload.json"), "utf8")).toBe(draft.payload);
  expect(await fs.readFile(path.join(root, "notes/实验.md"), "utf8")).toBe(note);
});

test("B7 草稿载荷损坏时允许复制同一现场的完好内容，不自动套用", async () => {
  const { root, id } = await project();
  const first = await saveWorkspace(root, id, null, layout("记录.md"));
  const drafts = ["可取回内容", "损坏内容"].map((text) => ({
    id: crypto.randomUUID(),
    title: "实验.md",
    kind: "markdown" as const,
    payload: JSON.stringify({ version: 1, text }),
  }));
  await saveWorkspace(root, id, first.base, { ...layout("实验.md"), drafts });
  const before = await fs.readFile(pointer(root), "utf8");
  const session = JSON.parse(before).selected.id;
  const broken = path.join(root, ".paper30min/workspace/sessions", session, "drafts", drafts[1].id, "payload.json");
  await fs.writeFile(broken, "{");
  await open(root);
  const dialog = page.getByRole("dialog", { name: "选择要恢复的工作区" });
  await expect(dialog.getByRole("textbox")).toHaveValue(/可取回内容/);
  await expect(button("复制草稿", dialog)).toBeEnabled();
  expect(await fs.readFile(pointer(root), "utf8")).toBe(before);
  await dialog.getByRole("button", { name: /恢复这份现场/ }).click();
  await expect(preview(left())).toHaveText("一些记录");
  expect(await fs.readFile(broken, "utf8")).toBe("{");
});
