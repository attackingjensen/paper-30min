import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { listProjectFiles } from "../src/main/project-files";

test("工程文件发现区分工作区与成果范围，跳过符号链接和目录联接", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-files-"));
  const root = path.join(sandbox, "project");
  try {
    const ordinary = ["note.MD", "notes/a.md", "explanations/x.markdown", "memories/y.md", "自建/tmp/z.md"];
    const managed = ["paper/n.md", "source/n.md", "sources/n.md", "tmp/n.md"];
    const hidden = [".paper30min/cache/n.md", ".pi/n.md", "自建/.internal/n.md", "自建/node_modules/n.md"];
    for (const file of [...ordinary, ...managed, ...hidden, "notes/image.png", "paper30min.json"]) {
      const target = path.join(root, file);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, "");
    }
    const outside = path.join(sandbox, "outside");
    await fs.mkdir(outside);
    await fs.writeFile(path.join(outside, "external.md"), "outside");
    await fs.symlink(outside, path.join(root, "notes", "linked"), process.platform === "win32" ? "junction" : "dir");
    if (process.platform !== "win32") await fs.symlink(path.join(outside, "external.md"), path.join(root, "alias.md"));

    const results = await listProjectFiles(root, "result-markdown");
    expect(results.map((entry) => entry.path).sort()).toEqual(ordinary.sort());
    expect(results.every((entry) => !entry.directory)).toBe(true);
    const visible = await listProjectFiles(root, "workspace");
    expect(
      visible
        .filter((entry) => !entry.directory)
        .map((entry) => entry.path)
        .sort(),
    ).toEqual([...ordinary, ...managed, "notes/image.png"].sort());
    expect(visible).toContainEqual({ path: "sources", directory: true });
    const cancelled = new Error("已切换工程");
    await expect(listProjectFiles(root, "result-markdown", AbortSignal.abort(cancelled))).rejects.toBe(cancelled);
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});
