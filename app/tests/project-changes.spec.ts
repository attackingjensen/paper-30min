import { test, expect } from "@playwright/test";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { ProjectChanges, watchProject } from "../src/main/project-watcher";
import type { ProjectChange } from "../src/shared/contracts";

const unused = async (): Promise<never> => {
  throw new Error("非清单事件不能读取正文版本");
};

test("工程变更合并目录增删与原子替换，不覆盖同批其他文档", async () => {
  const batch = new ProjectChanges();
  batch.add("change", "notes/甲.md");
  batch.add("rename", "notes\\乙.md");
  batch.add("change", "notes/乙.md");
  batch.add("rename", "notes/丙.md");
  batch.add("change", "notes/.paper30min.tmp");
  batch.add("change", ".paper30min-reading.json");
  batch.add("change", "node_modules/依赖");
  batch.add("rename", ".pi/sessions/test.jsonl");
  expect(await batch.collect(unused)).toEqual([
    { kind: "document", path: "notes/甲.md" },
    { kind: "document", path: "notes/乙.md" },
    { kind: "document", path: "notes/丙.md" },
    { kind: "directory", paths: ["notes/乙.md", "notes/丙.md"] },
  ]);
});

test("工程变更按正文版本和语言区分侧车，只通知已提交的译文", async () => {
  const batch = new ProjectChanges();
  batch.add("rename", ".paper30min/revisions/a/annotations.json");
  batch.add("change", ".paper30min/revisions/a/verification.json");
  batch.add("change", ".paper30min/revisions/a/translations/zh/unit.json");
  batch.add("rename", ".paper30min/revisions/a/translations/zh/index.json");
  batch.add("rename", ".paper30min/revisions/b/translations/zh/index.json");
  batch.add("rename", ".paper30min/revisions/b/translations/en/index.json");
  batch.committed({ kind: "translation", revisionId: "b", language: "zh" });
  expect(await batch.collect(unused)).toEqual([
    { kind: "annotations", revisionId: "a" },
    { kind: "verification", revisionId: "a" },
    { kind: "translation", revisionId: "a", language: "zh" },
    { kind: "translation", revisionId: "b", language: "en" },
  ]);
});

test("工程变更按清单中的 current 通知，缺失文件名或旧工程清单要求重新查询", async () => {
  const batch = new ProjectChanges();
  batch.add("rename", "paper30min.json");
  batch.add("change", "paper30min.json");
  expect(await batch.collect(async () => ({ root: "a", currentRevision: null }))).toEqual([
    { kind: "current", revisionId: null },
  ]);
  expect(await batch.collect(async () => ({ root: "a", currentRevision: "new" }))).toEqual([
    { kind: "current", revisionId: "new" },
  ]);
  expect(await batch.collect(async () => ({ root: "a" }))).toEqual([{ kind: "recover" }]);
  batch.add("change", null);
  expect(await batch.collect(unused)).toEqual([{ kind: "recover" }]);
});

test("工程目录暂不可用时通知失败，恢复监听后补查并继续送达文件变化", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-watch-"));
  const root = path.join(sandbox, "工程");
  const changes: ProjectChange[] = [];
  const subscription = watchProject(
    async () => ({ root }),
    (batch) => changes.push(...batch),
  );
  try {
    await expect.poll(() => changes[0]?.kind).toBe("error");
    await fs.mkdir(root);
    await expect.poll(() => changes).toContainEqual({ kind: "recover" });
    await fs.writeFile(path.join(root, "笔记.md"), "新增");
    await expect.poll(() => changes).toContainEqual({ kind: "document", path: "笔记.md" });
  } finally {
    subscription.close();
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});
