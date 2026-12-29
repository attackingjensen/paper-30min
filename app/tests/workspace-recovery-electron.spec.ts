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
