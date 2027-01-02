import { fork } from "node:child_process";
import { once } from "node:events";
import { withProjectWriteLock } from "../src/main/project-writer";
import { createHash } from "node:crypto";
import { test, expect } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { createProject, openProject, publishSourceSnapshot, listSourceSnapshots } from "../src/main/project-core";
import { ProjectService } from "../src/main/project-service";

test("project-core v3 仅创建清单，来源和身份可重开", async () => {
  const parent = test.info().outputPath("library");
  await fs.mkdir(parent, { recursive: true });
  const source = { kind: "arxiv", id: "2401.01234v2" } as const;
  const { root, manifest } = await createProject({ parent, name: "论文", source });
  expect(await fs.readdir(root)).toEqual(["paper30min.json"]);
  expect(manifest).toEqual({ formatVersion: 3, id: expect.any(String), name: "论文", source });
  expect(await openProject(root)).toEqual({ kind: "current", root, manifest });
  const file = path.join(root, "paper30min.json");
  for (const invalid of [
    { formatVersion: 4 },
    { ...manifest, source: null },
    { ...manifest, source: { kind: "arxiv", id: "../x" } },
    { ...manifest, paper: {} },
    { ...manifest, id: "" },
  ]) {
    await fs.writeFile(file, JSON.stringify(invalid));
    await expect(openProject(root)).rejects.toThrow();
  }
  await fs.writeFile(file, " ".repeat(1024 * 1024 + 1));
  await expect(openProject(root)).rejects.toThrow("1 MiB");
});

for (const version of [1, 2] as const) {
  test(`project-core-writer v${version} 启动与打开只读，替换清单后拒绝来源写入和同名新建`, async () => {
    const parent = test.info().outputPath("library");
    await fs.mkdir(parent, { recursive: true });
    const name = "论文";
    const { root } = await createProject({ parent, name, source: { kind: "pdf" } });
    const file = path.join(root, "paper30min.json");
    const config = test.info().outputPath("preferences.json");
    const service = new ProjectService(config);
    await service.dispatch({ type: "open", root });
    const before = await fs.readFile(config, "utf8");
    const legacy = JSON.stringify({ formatVersion: version, name, paper: { id: "old" } });
    await fs.writeFile(file, legacy);
    expect(await service.dispatch({ type: "preferences" })).toMatchObject({
      recent: [{ name, root, legacyVersion: version }],
    });
    expect(await service.dispatch({ type: "open", root })).toEqual({ kind: "legacy", root, version });
    await expect(publishSourceSnapshot({ root, files: { "original.html": Buffer.from("hello") } })).rejects.toThrow(
      "只读",
    );
    await expect(createProject({ parent, name, source: { kind: "pdf" } })).rejects.toThrow("已存在");
    await service.close();
    expect(await fs.readFile(config, "utf8")).toBe(before);
    expect(await fs.readdir(root)).toEqual(["paper30min.json"]);
    expect(await fs.readFile(file, "utf8")).toBe(legacy);
  });
}

test("project-core-writer 受管写入拒绝路径穿越、伪造摘要和目录联接", async () => {
  const parent = test.info().outputPath("library");
  await fs.mkdir(parent, { recursive: true });
  const { root } = await createProject({ parent, name: "论文", source: { kind: "pdf" } });
  const bytes = Buffer.from("image");
  for (const relative of ["../escape.html", `assets/${"0".repeat(64)}.png`]) {
    await expect(publishSourceSnapshot({ root, files: { [relative]: bytes } })).rejects.toThrow(/名称|路径|摘要/);
  }
  expect(await fs.readdir(parent)).toEqual(["论文"]);
  const outside = test.info().outputPath("outside");
  await fs.mkdir(outside);
  await fs.symlink(outside, path.join(root, "source"), process.platform === "win32" ? "junction" : "dir");
  await expect(publishSourceSnapshot({ root, files: { "original.html": bytes } })).rejects.toThrow(/链接|联接/);
  expect(await fs.readdir(outside)).toEqual([]);
  expect((await fs.readdir(root)).sort()).toEqual(["paper30min.json", "source"]);
});

test("project-core-writer 来源写入中清单变为旧版时不发布，恢复后可验证来源，其他论文不能冒用", async () => {
  const parent = test.info().outputPath("library");
  await fs.mkdir(parent, { recursive: true });
  const source = { kind: "pdf" } as const;
  const { root, manifest } = await createProject({ parent, name: "原论文", source });
  const file = path.join(root, "paper30min.json");
  const bytes = Buffer.from("image bytes");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const files = { [`assets/${sha256}.png`]: bytes };
  const legacy = JSON.stringify({ formatVersion: 2 });
  await expect(
    publishSourceSnapshot({ root, files }, { onCommitPoint: () => fs.writeFile(file, legacy) }),
  ).rejects.toThrow("只读");
  expect(await fs.readFile(file, "utf8")).toBe(legacy);
  expect(await fs.readdir(path.join(root, ".paper30min", "staging"))).toEqual([]);
  await fs.writeFile(file, JSON.stringify(manifest));
  expect(await listSourceSnapshots(root)).toEqual([]);
  const snapshot = await publishSourceSnapshot({ root, files });
  expect(snapshot.files[0].sha256).toBe(sha256);
  const other = await createProject({ parent, name: "其他论文", source });
  await fs.cp(path.join(root, "source"), path.join(other.root, "source"), { recursive: true });
  await expect(listSourceSnapshots(other.root)).rejects.toThrow(/身份/);
});

test("project-core-writer 同一目录写入排队，前一次失败后仍可继续", async () => {
  const root = test.info().outputPath("project");
  await fs.mkdir(root, { recursive: true });
  const order: string[] = [];
  const first = withProjectWriteLock(root, async () => {
    order.push("first");
    await fs.writeFile(path.join(root, "note.md"), "saved");
    order.push("failed");
    throw new Error("写入中断");
  });
  const second = withProjectWriteLock(root, async () => {
    order.push("second");
    return fs.readFile(path.join(root, "note.md"), "utf8");
  });
  await Promise.all([expect(first).rejects.toThrow("写入中断"), expect(second).resolves.toBe("saved")]);
  expect(order).toEqual(["first", "failed", "second"]);
});

test("project-core-writer 另一进程持锁时拒绝写入，退出后自动释放", async () => {
  const root = test.info().outputPath("project");
  await fs.mkdir(root, { recursive: true });
  const child = fork("tests/fixtures/hold-project-lock.mjs", [root], { execArgv: [] });
  const exited = once(child, "exit");
  try {
    await Promise.race([
      once(child, "message"),
      exited.then(() => {
        throw new Error("持锁进程提前退出");
      }),
    ]);
    await expect(withProjectWriteLock(root, async () => "written")).rejects.toThrow("其他实例占用");
  } finally {
    child.kill();
    await exited;
  }
  await expect(withProjectWriteLock(root, async () => "written")).resolves.toBe("written");
});
