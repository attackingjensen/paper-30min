import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { scanResultMarkdown } from "../src/main/results/scan";

test("成果磁盘扫描逐文件解析，重新核对已发现的目录并响应取消", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-result-read-"));
  const root = path.join(sandbox, "project");
  const notes = path.join(root, "notes");
  const outside = path.join(sandbox, "outside");
  try {
    await fs.mkdir(notes, { recursive: true });
    await fs.mkdir(outside);
    await fs.writeFile(path.join(root, "a.md"), "\uFEFF# Ink\r\n\r\nSee [proof](paper://anchor/v1/sample).");
    await fs.writeFile(path.join(notes, "b.md"), "note");
    await fs.writeFile(path.join(outside, "b.md"), "external");
    await fs.writeFile(path.join(root, "z.md"), "# Last");

    const controller = new AbortController();
    const scan = scanResultMarkdown(root, controller.signal);
    expect((await scan.next()).value).toMatchObject({
      path: "a.md",
      status: "parsed",
      document: { title: "Ink", links: [{ line: 3, column: 5, offset: 14, excerpt: "See proof." }] },
    });
    await fs.rename(notes, path.join(root, "moved"));
    await fs.symlink(outside, notes, process.platform === "win32" ? "junction" : "dir");
    expect((await scan.next()).value).toMatchObject({ path: "notes/b.md", status: "skipped", reason: "file-changed" });
    controller.abort(new Error("工程已切换"));
    await expect(scan.next()).rejects.toThrow("工程已切换");
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

test("成果扫描按实际字节限制单文件与总量，损坏文件不抹掉其他结果", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-result-budget-"));
  try {
    const fileLimit = 8 * 1024 * 1024;
    await fs.writeFile(path.join(root, "00-large.md"), "");
    await fs.truncate(path.join(root, "00-large.md"), fileLimit + 1);
    for (let i = 1; i <= 16; i++) {
      const file = path.join(root, String(i).padStart(2, "0") + ".md");
      await fs.writeFile(file, Buffer.from([0xff]));
      await fs.truncate(file, fileLimit);
    }
    await fs.writeFile(path.join(root, "17-over.md"), "x");
    await fs.writeFile(path.join(root, "18-empty.md"), "");
    const outcomes: string[] = [];
    for await (const row of scanResultMarkdown(root)) {
      outcomes.push(row.status === "skipped" ? row.reason : row.document.title);
    }
    expect(outcomes).toEqual(["file-budget", ...Array(16).fill("invalid-utf8"), "scan-budget", "18-empty.md"]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
