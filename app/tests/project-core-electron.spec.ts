import { test, expect } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { registerDesktopFixture, desktop, page, launch, choose, sandbox } from "./desktop-fixture";

registerDesktopFixture();
test("project-core 启动识别旧版，最近列表与手选目录均只读，重开时重新识别", async () => {
  await desktop.close();
  const recent = [];
  for (const version of [1, 2]) {
    const name = "旧论文" + version;
    const root = path.join(sandbox, "projects", name);
    await fs.mkdir(root);
    await fs.writeFile(
      path.join(root, "paper30min.json"),
      JSON.stringify({
        formatVersion: version,
        id: randomUUID(),
        name,
        paper: {
          id: randomUUID(),
          ...(version === 1 ? { path: "paper.pdf", sha256: "0".repeat(64) } : { currentRevision: null }),
        },
      }),
    );
    await fs.writeFile(path.join(root, "note.md"), "笔记");
    recent.push({ name, root });
  }
  await fs.writeFile(
    path.join(sandbox, "profile", "preferences.json"),
    JSON.stringify({ defaultFolder: null, recent }),
  );
  await launch();
  const button = (name: string) => page.getByRole("button", { name });
  for (const [index, { name, root }] of recent.entries()) {
    const version = index + 1;
    await expect(button(name)).toContainText(`旧版 v${version}`);
    if (index === 0) await button(name).click();
    else {
      await choose(root);
      await button("打开论文文件夹").click();
    }
    await expect(page.getByText(`旧版论文（v${version}）已启用只读保护`, { exact: false })).toBeVisible();
    const error = await page.evaluate(async (root) => {
      try {
        const legacy = { type: "createNote", root, name: "写入" };
        await window.desktop.invoke(legacy as Parameters<typeof window.desktop.invoke>[0]);
      } catch (e) {
        return String(e);
      }
    }, root);
    expect(error).toContain("不支持此论文操作");
    expect((await fs.readdir(root)).sort()).toEqual(["note.md", "paper30min.json"]);
    expect(await fs.readFile(path.join(root, "note.md"), "utf8")).toBe("笔记");
    await button("返回论文库").click();
  }
  const { root, name } = recent[0];
  await fs.writeFile(
    path.join(root, "paper30min.json"),
    JSON.stringify({ formatVersion: 3, id: randomUUID(), name: "新版论文", source: { kind: "pdf" } }),
  );
  await button(name).click();
  await expect(page.getByRole("heading", { name: "新版论文" })).toBeVisible();
  await button("返回论文库").click();
  await expect(button("新版论文")).not.toContainText("只读");

  await fs.writeFile(path.join(root, "paper30min.json"), JSON.stringify({ formatVersion: 2 }));
  await button("新版论文").click();
  await expect(page.getByText("旧版论文（v2）已启用只读保护", { exact: false })).toBeVisible();
  await button("返回论文库").click();
  await expect(button("新版论文")).toContainText("旧版 v2");
});
