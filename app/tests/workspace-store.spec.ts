import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createProject } from "../src/main/project-core";
import { ProjectService } from "../src/main/project-service";
import type { OpenedProject } from "../src/shared/contracts";
import { chooseWorkspace, openWorkspace, saveWorkspace } from "../src/main/workspace-store";
import type { WorkspaceLayout } from "../src/shared/workspace";

let sandbox: string;
let root: string;
let projectId: string;
const revisionId = randomUUID();
const sectionId = randomUUID();

test.beforeEach(async () => {
  sandbox = test.info().outputPath("store");
  await fs.mkdir(sandbox, { recursive: true });
  const created = await createProject({ parent: sandbox, name: "Workspace" });
  root = created.root;
  projectId = created.manifest.id;
});

function layout(title: string): WorkspaceLayout {
  const pdf = { page: 3, x: 10, y: 400, zoom: 1.5, rotation: 1 } as const;
  return {
    panes: [
      {
        id: "b",
        tabs: [
          { kind: "file", path: "sources/paper.pdf", title: "PDF", key: "first-view" },
          {
            kind: "file",
            path: "notes/missing.md",
            title,
            key: "note-view",
            markdown: { mode: "split", readScroll: 90, scroll: 120, cursor: 12 },
          },
        ],
        active: "note-view",
      },
      {
        id: "a",
        tabs: [{ kind: "paper", key: "paper", title: "论文" }],
        active: "paper",
      },
    ],
    focused: "b",
    recent: ["note-view", "paper", "first-view"],
    ratio: 62,
    pdf: { "sources/paper.pdf": pdf },
    pdfViews: { "first-view": pdf },
    reader: {
      paper: {
        revisionId,
        view: "translation",
        language: "zh",
        anchor: { kind: "section", sectionId },
        parentSectionId: null,
        excerpt: "附近段落",
        offsetWithinAnchor: -8,
        scrollTop: 100,
        capturedAt: "2026-01-01T00:00:00.000Z",
      },
    },
  };
}

function workspaceDir() {
  return path.join(root, ".paper30min", "workspace");
}

function currentFile() {
  return path.join(workspaceDir(), "current.json");
}

function sessionsDir() {
  return path.join(workspaceDir(), "sessions");
}

async function pointer() {
  return JSON.parse(await fs.readFile(currentFile(), "utf8")) as {
    selected: { id: string; sha256: string } | null;
    previous: { id: string; sha256: string } | null;
    branches: Array<{ id: string; sha256: string }>;
    retained: Array<{ id: string; sha256: string }>;
  };
}

function sessionFile(id: string) {
  return path.join(sessionsDir(), id, "layout.json");
}

function expectReady(recovery: Awaited<ReturnType<typeof openWorkspace>>, expected: WorkspaceLayout) {
  expect(recovery.recovery).toEqual({ status: "ready", layout: expected });
}

test("工作区完整落盘、保持双栏顺序和各视图位置，搬迁工程后原样恢复", async () => {
  expect(await openWorkspace(root, projectId)).toEqual({ base: null, recovery: { status: "fresh" } });
  const manifestFile = path.join(root, "paper30min.json");
  const before = await fs.readFile(manifestFile);
  const saved = layout("缺失笔记");
  const first = await saveWorkspace(root, projectId, null, saved);
  expectReady(first, saved);
  expect(first.base).toBeTruthy();
  const current = await pointer();
  const session = JSON.parse(await fs.readFile(sessionFile(current.selected!.id), "utf8"));
  expect(session).toMatchObject({ formatVersion: 1, projectId, sessionId: current.selected!.id, layout: saved });
  expect(await fs.readFile(manifestFile)).toEqual(before);

  const relocated = path.join(sandbox, "Moved");
  await fs.rename(root, relocated);
  expect(await openWorkspace(relocated, projectId)).toEqual(first);
  expect(await fs.readFile(path.join(relocated, "paper30min.json"))).toEqual(before);
});

test("明确重新开始后即使没来得及保存新布局，也不会加载作废的旧位置", async () => {
  const service = new ProjectService(path.join(sandbox, "preferences.json"));
  await fs.mkdir(workspaceDir(), { recursive: true });
  await fs.writeFile(currentFile(), "{");
  await fs.writeFile(path.join(root, ".paper30min-reading.json"), "{");
  try {
    const opened = (await service.dispatch({ type: "open", root })) as OpenedProject;
    expect(opened.workspace).toMatchObject({ status: "choose", options: [] });
    await service.dispatch({ type: "chooseWorkspace", root, sessionId: opened.session.id, id: null });
    await service.dispatch({ type: "closeProject", root });
    const restarted = (await service.dispatch({ type: "open", root })) as OpenedProject;
    expect(restarted.workspace).toEqual({ status: "fresh" });
    expect(restarted.reading).toEqual({ tabs: [], active: "", pdf: {} });
  } finally {
    await service.close();
  }
});

test("空单栏也是完整的可恢复现场，仍保留关闭论文的历史位置", async () => {
  const empty: WorkspaceLayout = {
    panes: [{ id: "b", active: "", tabs: [] }],
    focused: "b",
    recent: [],
    ratio: 50,
    pdf: layout("x").pdf,
    pdfViews: {},
    reader: layout("x").reader,
  };
  expectReady(await saveWorkspace(root, projectId, null, empty), empty);
  expectReady(await openWorkspace(root, projectId), empty);
});

test("常规连续保存最多保留当前和上代，不修改已有快照且不清理未知内容", async () => {
  let saved = await saveWorkspace(root, projectId, null, layout("0"));
  const first = (await pointer()).selected!.id;
  const original = await fs.readFile(sessionFile(first));
  const unknown = path.join(sessionsDir(), "unowned");
  await fs.mkdir(unknown);
  await fs.writeFile(path.join(unknown, "keep.txt"), "keep");
  saved = await saveWorkspace(root, projectId, saved.base, layout("1"));
  expect((await pointer()).previous?.id).toBe(first);
  expect(await fs.readFile(sessionFile(first))).toEqual(original);
  for (let index = 2; index <= 12; index++)
    saved = await saveWorkspace(root, projectId, saved.base, layout(String(index)));
  const current = await pointer();
  expect((await fs.readdir(sessionsDir())).sort()).toEqual(
    [current.selected!.id, current.previous!.id, "unowned"].sort(),
  );
  expect(await fs.readFile(path.join(unknown, "keep.txt"), "utf8")).toBe("keep");
  expect(await saveWorkspace(root, projectId, saved.base, layout("12"))).toEqual(saved);
  expect(await pointer()).toEqual(current);
});

test("快照已写但提交指针前中断时重开仍选择上次完整现场", async () => {
  const saved = await saveWorkspace(root, projectId, null, layout("上次"));
  const original = await fs.readFile(currentFile());
  await expect(
    saveWorkspace(root, projectId, saved.base, layout("未提交"), () => {
      throw new Error("injected interruption");
    }),
  ).rejects.toThrow("injected interruption");
  expect(await fs.readFile(currentFile())).toEqual(original);
  expect(await fs.readdir(sessionsDir())).toHaveLength(2);
  expect(await openWorkspace(root, projectId)).toEqual(saved);
  expectReady(await saveWorkspace(root, projectId, saved.base, layout("重试")), layout("重试"));
});

test("当前快照损坏时列出上代，必须明确选择才能恢复，保留损坏证据", async () => {
  const first = await saveWorkspace(root, projectId, null, layout("上代"));
  await saveWorkspace(root, projectId, first.base, layout("当前"));
  const current = await pointer();
  const damaged = sessionFile(current.selected!.id);
  await fs.writeFile(damaged, "{");
  const reopened = await openWorkspace(root, projectId);
  expect(reopened.recovery).toMatchObject({
    status: "choose",
    message: expect.stringContaining("损坏"),
    options: [{ id: current.previous!.id, titles: ["PDF", "上代", "论文"] }],
  });
  await expect(chooseWorkspace(root, projectId, reopened.base, null)).rejects.toThrow(/选择/);
  expectReady(await chooseWorkspace(root, projectId, reopened.base, current.previous!.id), layout("上代"));
  expectReady(await openWorkspace(root, projectId), layout("上代"));
  expect(await fs.readFile(damaged, "utf8")).toBe("{");
});

test("上代损坏，明确选择完好当前后再次重开直接恢复", async () => {
  const first = await saveWorkspace(root, projectId, null, layout("上代"));
  await saveWorkspace(root, projectId, first.base, layout("当前"));
  const current = await pointer();
  await fs.writeFile(sessionFile(current.previous!.id), "{}");
  const recovered = await openWorkspace(root, projectId);
  expect(recovered.recovery).toMatchObject({
    status: "choose",
    options: [{ id: current.selected!.id }],
  });
  expectReady(await chooseWorkspace(root, projectId, recovered.base, current.selected!.id), layout("当前"));
  expectReady(await openWorkspace(root, projectId), layout("当前"));
});

test("指针自身损坏时独立检查快照内容摘要，显式接续完整记录", async () => {
  const first = await saveWorkspace(root, projectId, null, layout("上代"));
  await saveWorkspace(root, projectId, first.base, layout("当前"));
  const current = await pointer();
  const changed = JSON.parse(await fs.readFile(sessionFile(current.selected!.id), "utf8"));
  changed.layout.ratio = 30;
  await fs.writeFile(sessionFile(current.selected!.id), JSON.stringify(changed));
  await fs.writeFile(currentFile(), "bad pointer");
  const recovered = await openWorkspace(root, projectId);
  expect(recovered.recovery).toMatchObject({
    status: "choose",
    options: [{ id: current.previous!.id }],
  });
  expectReady(await chooseWorkspace(root, projectId, recovered.base, current.previous!.id), layout("上代"));
  expectReady(await openWorkspace(root, projectId), layout("上代"));
});

test("没有完整会话时仅显式开始新现场，不会误用不完整快照", async () => {
  const first = await saveWorkspace(root, projectId, null, layout("损坏"));
  const current = await pointer();
  await fs.writeFile(sessionFile(current.selected!.id), "{}");
  const recovered = await openWorkspace(root, projectId);
  expect(recovered.base).not.toEqual(first.base);
  expect(recovered.recovery).toMatchObject({ status: "choose", options: [] });
  expect(await chooseWorkspace(root, projectId, recovered.base, null)).toMatchObject({ recovery: { status: "fresh" } });
  expect((await openWorkspace(root, projectId)).recovery).toEqual({ status: "fresh" });
  expect(await fs.readFile(sessionFile(current.selected!.id), "utf8")).toBe("{}");
});

test("竞争保留双方快照，选择后归档未选记录、正常保存不会反复弹窗", async () => {
  const first = await saveWorkspace(root, projectId, null, layout("A"));
  const a = (await pointer()).selected!.id;
  const competing = await saveWorkspace(root, projectId, null, layout("B"));
  const b = (await pointer()).branches[0].id;
  expect(competing.recovery).toMatchObject({
    status: "choose",
    options: [
      { id: a, titles: ["PDF", "A", "论文"] },
      { id: b, titles: ["PDF", "B", "论文"] },
    ],
  });
  await expect(chooseWorkspace(root, projectId, first.base, b)).rejects.toThrow(/变化/);
  expect(await openWorkspace(root, projectId)).toEqual(competing);
  let selected = await chooseWorkspace(root, projectId, competing.base, b);
  expectReady(selected, layout("B"));
  expect(await openWorkspace(root, projectId)).toEqual(selected);
  for (let index = 0; index < 4; index++)
    selected = await saveWorkspace(root, projectId, selected.base, layout("B" + index));
  expect((await pointer()).retained.map(({ id }) => id)).toContain(a);
  expect(JSON.parse(await fs.readFile(sessionFile(a), "utf8")).layout).toEqual(layout("A"));
  expectReady(await openWorkspace(root, projectId), layout("B3"));
});

test("候选完成后发生另一提交，仍保全两个不同现场", async () => {
  const first = await saveWorkspace(root, projectId, null, layout("原始"));
  const competing = await saveWorkspace(root, projectId, first.base, layout("候选"), async () => {
    expectReady(await saveWorkspace(root, projectId, first.base, layout("另一提交")), layout("另一提交"));
  });
  expect(competing.recovery).toMatchObject({
    status: "choose",
    options: [{ titles: ["PDF", "另一提交", "论文"] }, { titles: ["PDF", "候选", "论文"] }],
  });
  expect(await openWorkspace(root, projectId)).toEqual(competing);
});

test("校验领域引用、额外字段和路径，超预算失败不会改变上一完整指针", async () => {
  const saved = await saveWorkspace(root, projectId, null, layout("安全"));
  const original = await fs.readFile(currentFile());
  const invalid: unknown[] = [
    { ...layout("x"), ratio: 100 },
    { ...layout("x"), recent: ["note-view", "paper", "paper"] },
    { ...layout("x"), focused: "c" },
    { ...layout("x"), preferences: { defaultFolder: "outside" } },
    { ...layout("x"), pdfViews: { "note-view": layout("x").pdfViews["first-view"] } },
    { ...layout("x"), reader: { "note-view": layout("x").reader.paper } },
    { ...layout("x"), layout: "unknown" },
  ];
  for (const unsafePath of ["../escape.md", "C:/escape.md", ".paper30min/workspace/current.json", "notes/CON.md"]) {
    const unsafe = layout("x");
    unsafe.panes[0].tabs[0].path = unsafePath;
    invalid.push(unsafe);
  }
  const duplicate = layout("x");
  duplicate.panes[1]!.tabs[0].key = "first-view";
  duplicate.panes[1]!.active = "first-view";
  invalid.push(duplicate);
  const target = layout("x");
  invalid.push({ ...target, panes: [{ ...target.panes[0], target: { page: 1 } }, target.panes[1]] });
  for (const value of invalid)
    await expect(saveWorkspace(root, projectId, saved.base, value as WorkspaceLayout)).rejects.toThrow();
  await expect(saveWorkspace(root, projectId, saved.base, layout("x".repeat(1024 * 1024)))).rejects.toThrow(/1 MiB/);
  await expect(saveWorkspace(root, randomUUID(), saved.base, layout("他处"))).rejects.toThrow(/身份/);
  expect(await fs.readFile(currentFile())).toEqual(original);
  expect(await fs.readdir(sessionsDir())).toHaveLength(1);
  expectReady(await openWorkspace(root, projectId), layout("安全"));
});

test("工作区受管目录不能通过链接读写外部位置", async () => {
  const outside = path.join(sandbox, "outside");
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, "keep.txt"), "keep");
  await fs.symlink(outside, workspaceDir(), process.platform === "win32" ? "junction" : "dir");
  try {
    const recovery = await openWorkspace(root, projectId);
    expect(recovery.recovery).toMatchObject({
      status: "choose",
      options: [],
      message: expect.stringContaining("安全访问"),
    });
    await expect(saveWorkspace(root, projectId, recovery.base, layout("不可写"))).rejects.toThrow(/安全访问/);
    await expect(chooseWorkspace(root, projectId, recovery.base, null)).rejects.toThrow(/安全访问/);
    expect(await fs.readdir(outside)).toEqual(["keep.txt"]);
    expect(await fs.readFile(path.join(outside, "keep.txt"), "utf8")).toBe("keep");
  } finally {
    await fs.unlink(workspaceDir());
  }
});

test("首次保存中断留下完整孤儿，不能自动激活且可明确恢复", async () => {
  await expect(
    saveWorkspace(root, projectId, null, layout("可恢复孤儿"), () => {
      throw new Error("first interruption");
    }),
  ).rejects.toThrow("first interruption");
  await expect(fs.stat(currentFile())).rejects.toMatchObject({ code: "ENOENT" });
  const [orphan] = await fs.readdir(sessionsDir());
  const reopened = await openWorkspace(root, projectId);
  expect(reopened.recovery).toMatchObject({
    status: "choose",
    options: [{ id: orphan, titles: ["PDF", "可恢复孤儿", "论文"] }],
  });
  expectReady(await chooseWorkspace(root, projectId, reopened.base, orphan), layout("可恢复孤儿"));
});

test("运行中的现场遇到当前快照损坏时保留新输入与上一代，并解释损坏原因", async () => {
  const first = await saveWorkspace(root, projectId, null, layout("上代"));
  const saved = await saveWorkspace(root, projectId, first.base, layout("当前"));
  const current = await pointer();
  const damaged = sessionFile(current.selected!.id);
  await fs.writeFile(damaged, "{}");
  const competing = await saveWorkspace(root, projectId, saved.base, layout("新输入"));
  const next = await pointer();
  expect(competing.recovery).toMatchObject({
    status: "choose",
    message: expect.stringContaining("损坏"),
    options: [{ id: current.previous!.id }, { titles: ["PDF", "新输入", "论文"] }],
  });
  expect(await openWorkspace(root, projectId)).toEqual(competing);
  expectReady(await chooseWorkspace(root, projectId, competing.base, next.branches.at(-1)!.id), layout("新输入"));
  expectReady(await openWorkspace(root, projectId), layout("新输入"));
  expect(await fs.readFile(damaged, "utf8")).toBe("{}");
});

test("候选写入后的篡改无法切换恢复指针", async () => {
  const first = await saveWorkspace(root, projectId, null, layout("上次"));
  const current = await pointer();
  const original = await fs.readFile(currentFile());
  await expect(
    saveWorkspace(root, projectId, first.base, layout("候选"), async () => {
      const candidate = (await fs.readdir(sessionsDir())).find((id) => id !== current.selected!.id)!;
      await fs.writeFile(sessionFile(candidate), "{}");
    }),
  ).rejects.toThrow(/会话|工作区/);
  expect(await fs.readFile(currentFile())).toEqual(original);
  expect(await openWorkspace(root, projectId)).toEqual(first);
});

test("受管快照的硬链接不能成为当前布局，清理不会损伤外部内容", async () => {
  const first = await saveWorkspace(root, projectId, null, layout("上代"));
  await saveWorkspace(root, projectId, first.base, layout("当前"));
  const current = await pointer();
  const snapshot = sessionFile(current.selected!.id);
  const external = path.join(sandbox, "layout-copy.json");
  await fs.link(snapshot, external);
  const bytes = await fs.readFile(external);
  const recovered = await openWorkspace(root, projectId);
  expect(recovered.recovery).toMatchObject({
    status: "choose",
    message: expect.stringContaining("安全访问"),
    options: [{ id: current.previous!.id }],
  });
  expectReady(await chooseWorkspace(root, projectId, recovered.base, current.previous!.id), layout("上代"));
  expect(await fs.readFile(external)).toEqual(bytes);
});

test("布局目录内有附加恢复材料时不会回收其会话", async () => {
  let saved = await saveWorkspace(root, projectId, null, layout("有材料"));
  const id = (await pointer()).selected!.id;
  const drafts = path.join(sessionsDir(), id, "drafts");
  await fs.mkdir(drafts);
  await fs.writeFile(path.join(drafts, "input.json"), "unpublished");
  saved = await saveWorkspace(root, projectId, saved.base, layout("下一代"));
  saved = await saveWorkspace(root, projectId, saved.base, layout("再下一代"));
  expectReady(saved, layout("再下一代"));
  expect(await fs.readFile(path.join(drafts, "input.json"), "utf8")).toBe("unpublished");
  expect(JSON.parse(await fs.readFile(sessionFile(id), "utf8")).layout).toEqual(layout("有材料"));
});
