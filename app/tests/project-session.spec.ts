import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { createProject, withProjectWriteLock } from "../src/main/project-core";
import { ProjectService } from "../src/main/project-service";
import type { OpenedProject } from "../src/shared/contracts";

let sandbox: string;
let service: ProjectService;

test.beforeEach(async () => {
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-session-"));
  service = new ProjectService(path.join(sandbox, "config.json"));
});

test.afterEach(async () => {
  await service.close();
  await fs.rm(sandbox, { recursive: true, force: true });
});

const open = (root: string) => service.dispatch({ type: "open", root }) as Promise<OpenedProject>;
const close = (root: string) => service.dispatch({ type: "closeProject", root });
const note = (root: string) => service.dispatch({ type: "createNote", root, name: "新笔记" });

test("PDF 旧位置可读，两个页签的记录分开保存，关闭一侧只回收该页签的记录", async () => {
  const { root } = await createProject({ parent: sandbox, name: "分栏位置" });
  const file = path.join(root, ".paper30min-reading.json");
  const original = { key: randomUUID(), title: "原件", path: "notes/paper.pdf" };
  const copy = { ...original, key: randomUUID() };
  const first = { page: 1, x: 0, y: 180, zoom: 1 };
  const second = { page: 2, x: 12, y: 900, zoom: 1.5, rotation: 1 } as const;
  const legacy = { tabs: [original], active: original.key, pdf: { [original.path]: first } };
  await fs.writeFile(file, JSON.stringify(legacy));
  expect((await open(root)).reading).toEqual(legacy);
  await service.dispatch({ type: "saveWorkspace", root, tabs: [original, copy], active: copy.key });
  await service.dispatch({ type: "savePdfPosition", root, path: original.path, tab: original.key, position: first });
  await service.dispatch({ type: "savePdfPosition", root, path: copy.path, tab: copy.key, position: second });
  await close(root);
  expect((await open(root)).reading.pdfViews).toEqual({ [original.key]: first, [copy.key]: second });
  await service.dispatch({ type: "saveWorkspace", root, tabs: [copy], active: copy.key });
  expect((await open(root)).reading.pdfViews).toEqual({ [copy.key]: second });
  await close(root);
  await fs.writeFile(file, JSON.stringify({ ...legacy, pdfViews: { [original.key]: { ...first, zoom: 0 } } }));
  await expect(open(root)).rejects.toThrow(/PDF 阅读位置无效/);
});

test("最近工程登记失败只提示警告，工作台可写、可重试导入，配置恢复后可再次登记", { tag: "@good" }, async () => {
  const { root } = await createProject({ parent: sandbox, name: "待恢复" });
  const config = path.join(sandbox, "config.json");
  await fs.mkdir(config);
  const project = await open(root);
  expect(project.recentWarning).toContain("最近工程");
  await expect(service.dispatch({ type: "refresh", root })).resolves.toMatchObject({ root: project.root });
  await expect(note(root)).resolves.toBe("notes/新笔记.md");
  await expect(service.admitCore({ type: "coreArxivResume", root, operationId: "retry" })).resolves.toMatchObject({
    root: project.root,
  });
  await fs.rmdir(config);
  const reopened = await open(root);
  expect(reopened.recentWarning).toBeUndefined();
  expect(reopened.session.id).toBe(project.session.id);
  expect(await service.dispatch({ type: "preferences" })).toMatchObject({ recent: [{ root: project.root }] });
});

test("project-session 别名共享会话，重复关闭后界面、Agent 与核心命令都不能写入", async () => {
  const { root } = await createProject({ parent: sandbox, name: "工程" });
  const alias = path.join(sandbox, "别名");
  await fs.symlink(root, alias, process.platform === "win32" ? "junction" : "dir");
  const [first, second] = await Promise.all([open(root), open(alias)]);
  expect(second.root).toBe(first.root);
  expect(second.session.id).toBe(first.session.id);
  expect(first.session.state).toBe("recovery");
  expect(first.core?.importRecord?.projectId).toBe(first.manifest.id);
  const publish = {
    type: "corePublishSource",
    root: alias,
    files: {},
  } as const;
  expect((await service.admitCore(publish)).root).toBe(first.root);
  await Promise.all([close(alias), close(root)]);
  await service.admitCore({ type: "coreOpen", root });
  await expect(service.admitCore(publish)).rejects.toThrow(/关闭/);
  await expect(note(root)).rejects.toThrow(/关闭/);
  const file = path.join(alias, "notes", "agent.md");
  await expect(service.writeAgentFile(alias, file, "late", null, new AbortController().signal)).rejects.toThrow(/关闭/);
  await expect(fs.stat(path.join(root, "notes"))).rejects.toMatchObject({
    code: "ENOENT",
  });
  expect((await open(alias)).session.id).not.toBe(first.session.id);
  await expect(note(root)).resolves.toBe("notes/新笔记.md");
  await expect(service.writeAgentFile(alias, file, "ok", null, new AbortController().signal)).resolves.toMatchObject({
    saved: true,
  });
});

test("project-session 打开期间读取失败不会留下可写会话，修复后可重试", async () => {
  const { root, manifest } = await createProject({ parent: sandbox, name: "工程" });
  const file = path.join(root, "paper30min.json");
  await fs.writeFile(file, JSON.stringify({ ...manifest, id: "invalid" }));
  await expect(open(root)).rejects.toThrow(/身份/);
  await fs.writeFile(file, JSON.stringify(manifest));
  const reading = path.join(root, ".paper30min-reading.json");
  await fs.writeFile(reading, "{}");
  await expect(open(root)).rejects.toThrow(/阅读位置/);
  await expect(note(root)).rejects.toThrow(/关闭/);
  await fs.unlink(reading);
  await open(root);
  await expect(note(root)).resolves.toBe("notes/新笔记.md");
});

test("project-session 同一目录换工程时拒绝旧会话，显式打开损坏的 current 保留恢复现场", async () => {
  const { root, manifest } = await createProject({
    parent: sandbox,
    name: "工程",
  });
  const before = await open(root);
  const file = path.join(root, "paper30min.json");
  const replacement = JSON.stringify({
    ...manifest,
    id: randomUUID(),
    paper: { ...manifest.paper, currentRevision: randomUUID() },
  });
  await fs.writeFile(file, replacement);
  await expect(note(root)).rejects.toThrow(/身份/);
  const after = await open(root);
  expect(after.session.id).not.toBe(before.session.id);
  expect(after.session.state).toBe("recovery");
  expect(after.core).toBeNull();
  expect(await fs.readFile(file, "utf8")).toBe(replacement);
});

test("project-session 关闭等待已受理的受管写入结束，服务退出后不再接受请求", async () => {
  const { root } = await createProject({ parent: sandbox, name: "工程" });
  const project = await open(root);
  const release = Promise.withResolvers<void>();
  const writing = withProjectWriteLock(project.root, () => release.promise);
  const closing = close(project.root);
  try {
    expect(await Promise.race([closing.then(() => "closed"), setImmediate("writing")])).toBe("writing");
  } finally {
    release.resolve();
  }
  await writing;
  await closing;
  await expect(note(root)).rejects.toThrow(/关闭/);
  await Promise.all([service.close(), service.close()]);
  await expect(open(root)).rejects.toThrow(/关闭/);
});

test("立即重开等待旧会话停止，期间不阻塞其他工程或接收旧写入", async () => {
  const { root } = await createProject({ parent: sandbox, name: "立即重开" });
  const other = await createProject({ parent: sandbox, name: "互不干扰" });
  const previous = await open(root);
  await open(other.root);
  const stopping = Promise.withResolvers<void>();
  const closing = service.drainProject(root, () => stopping.promise);
  const reopening = open(root);
  try {
    await expect(note(root)).rejects.toThrow(/关闭/);
    await expect(note(other.root)).resolves.toBe("notes/新笔记.md");
  } finally {
    stopping.resolve();
  }
  await closing;
  const project = await reopening;
  expect(project.root).toBe(root);
  expect(project.session.id).not.toBe(previous.session.id);
});

test("关闭期间拒绝新写入，等已经受理的提交落定再释放，另一工程可写", async () => {
  const { root } = await createProject({ parent: sandbox, name: "提交中" });
  const other = await createProject({ parent: sandbox, name: "另一工程" });
  await open(root);
  await open(other.root);
  const started = Promise.withResolvers<void>();
  const commit = Promise.withResolvers<void>();
  const writing = service.runCore(
    { type: "coreCommit", root, baseRevision: null, sourceSnapshotId: randomUUID(), files: {} },
    async () => {
      started.resolve();
      await commit.promise;
      return "published";
    },
  );
  await started.promise;
  let closed = false;
  const closing = service
    .drainProject(root, () => Promise.resolve())
    .then(() => {
      closed = true;
    });
  try {
    await expect(note(root)).rejects.toThrow(/关闭/);
    await expect(service.admitCore({ type: "coreTranslationStart", root, language: "zh" })).rejects.toThrow(/关闭/);
    await expect(note(other.root)).resolves.toBe("notes/新笔记.md");
    expect(closed).toBe(false);
  } finally {
    commit.resolve();
  }
  await expect(writing).resolves.toBe("published");
  await closing;
  await expect(open(root)).resolves.toMatchObject({ root });
});
