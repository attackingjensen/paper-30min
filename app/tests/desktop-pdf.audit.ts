import { test, expect } from "@playwright/test";
import path from "node:path";
import type { ProjectCoreSnapshot } from "../src/shared/contracts";
import {
  desktop,
  fixture,
  launch,
  page,
  preview,
  readManifest,
  registerDesktopFixture,
  sandbox,
} from "./desktop-fixture";

registerDesktopFixture();

test("首页用 PDF 新建后重开，新阅读核可读正文或恢复导入", async () => {
  const parent = path.join(sandbox, "projects");
  const root = path.join(parent, "研究工程");
  await preview(fixture, parent);
  await page.getByRole("button", { name: "创建工程", exact: true }).click();
  await expect(page.getByRole("button", { name: "刷新工程", exact: true })).toBeVisible();
  const created = await readManifest(root);
  await desktop.close();
  await launch();
  await page.getByRole("button", { name: /研究工程/ }).click();
  await expect(page.getByRole("button", { name: "刷新工程", exact: true })).toBeVisible();
  const disk = await readManifest(root);
  expect(disk.paper.id).toBe(created.paper.id);
  expect.soft(disk.formatVersion, "重开后的工程清单").toBe(2);
  const opened = (await page.evaluate(
    (root) => window.desktop.invoke({ type: "coreOpen", root }),
    root,
  )) as ProjectCoreSnapshot;
  expect(opened.manifest.paper).toEqual(disk.paper);
  if (disk.paper.currentRevision === null) {
    await expect(page.getByText(/尚未发布正文|导入中|导入失败/)).toBeVisible();
    await expect(page.getByRole("button", { name: /恢复导入|重试导入|继续导入/ })).toBeVisible();
  } else {
    expect(opened.currentRevision?.revisionId).toBe(disk.paper.currentRevision);
    await expect(page.locator(".full-reader [data-unit-id]").first()).toHaveText(/\S/);
  }
});
