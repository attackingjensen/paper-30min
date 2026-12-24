import { writeFile } from "node:fs/promises";
import path from "node:path";
import { test, expect } from "@playwright/test";
import type { ProjectChange, ProjectChangeBatch, ProjectQuery } from "../src/shared/contracts";
import { choose, desktop, fixture, page, registerDesktopFixture, sandbox } from "./desktop-fixture";
import { writeLegacyProject } from "./legacy-project";

registerDesktopFixture();

test("工程通知共享监听，拒绝乱序、跨工程和旧订阅，缺号与重连请求补查", async () => {
  const root = await writeLegacyProject(fixture, sandbox, "工程甲");
  const other = await writeLegacyProject(fixture, sandbox, "工程乙");
  const gate = await desktop.evaluateHandle(({ BrowserWindow, ipcMain }) => {
    type Handler = (event: Electron.IpcMainInvokeEvent, root: string | null, id: string) => void;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers;
    const original = handlers.get("project:watch")!;
    const starts: string[] = [];
    const stops: string[] = [];
    handlers.set("project:watch", (event, root, id) => {
      (root === null ? stops : starts).push(id);
      return original(event, root, id);
    });
    return {
      starts,
      stops,
      send(root: string, index: number, sequence: number, path: string) {
        const batch: ProjectChangeBatch = {
          root,
          subscription: starts[index],
          sequence,
          changes: [{ kind: "document", path }],
        };
        BrowserWindow.getAllWindows()[0].webContents.send("project:changed", batch);
      },
      restore() {
        handlers.set("project:watch", original);
      },
    };
  });
  const state = await page.evaluateHandle(
    ({ root, other }) => {
      const first: ProjectChange[] = [];
      const second: ProjectChange[] = [];
      const third: ProjectChange[] = [];
      const watch = (directory: string, changes: ProjectChange[]) =>
        window.desktop.watchProject(directory, (batch) => changes.push(...batch));
      const stop = watch(root, first);
      let unsubscribe = watch(root, second);
      const stopOther = watch(other, third);
      return {
        first,
        second,
        third,
        stop,
        reconnect() {
          unsubscribe();
          unsubscribe = watch(root, second);
        },
        close() {
          stop();
          unsubscribe();
          stopOther();
        },
      };
    },
    { root, other },
  );
  try {
    const recovery = { kind: "recover" };
    await expect
      .poll(() => state.evaluate(({ first, second, third }) => [first, second, third]))
      .toEqual([[recovery], [recovery], [recovery]]);
    expect(await gate.evaluate(({ starts }) => starts)).toHaveLength(2);
    await state.evaluate((s) => s.stop());
    await gate.evaluate(
      (g, { root, other }) => {
        g.send(other, 0, 2, "跨工程");
        g.send(root, 0, 2, "甲.md");
        g.send(root, 0, 2, "重复");
        g.send(root, 0, 4, "缺号");
        g.send(root, 0, 3, "迟到");
        g.send(root, 0, 5, "乙.md");
      },
      { root, other },
    );
    const expected = [recovery, { kind: "document", path: "甲.md" }, recovery, { kind: "document", path: "乙.md" }];
    await expect.poll(() => state.evaluate((s) => s.second)).toEqual(expected);
    expect(await gate.evaluate((g) => g.stops)).toEqual([]);
    await state.evaluate((s) => s.reconnect());
    await expect.poll(() => state.evaluate((s) => s.second)).toEqual([...expected, recovery]);
    await gate.evaluate((g, root) => {
      g.send(root, 0, 6, "旧订阅");
      g.send(root, 2, 2, "丙.md");
    }, root);
    await expect
      .poll(() => state.evaluate((s) => s.second))
      .toEqual([...expected, recovery, { kind: "document", path: "丙.md" }]);
    expect(await state.evaluate(({ first, third }) => [first, third])).toEqual([[recovery], [recovery]]);
  } finally {
    await state.evaluate((s) => s.close());
    await gate.evaluate((g) => g.restore());
    await state.dispose();
    await gate.dispose();
  }
});

test("工程通知只重读变化的笔记，旧查询晚到也不会覆盖新内容", async () => {
  const root = await writeLegacyProject(fixture, sandbox, "笔记工程");
  const target = path.join(root, "notes", "乙.md");
  await writeFile(path.join(root, "notes", "甲.md"), "独立内容");
  await writeFile(target, "初稿");
  await choose(root);
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
  await page.getByRole("button", { name: "笔记", exact: true }).click();
  const preview = page.locator(".markdown-preview");
  await page.getByRole("button", { name: "甲.md", exact: true }).click();
  await expect(preview).toContainText("独立内容");
  await page.getByRole("button", { name: "笔记", exact: true }).click();
  await page.getByRole("button", { name: "乙.md", exact: true }).click();
  await expect(preview).toContainText("初稿");
  const gate = await desktop.evaluateHandle(({ ipcMain }) => {
    type Handler = (event: Electron.IpcMainInvokeEvent, request: ProjectQuery) => Promise<unknown>;
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers;
    const original = handlers.get("project:query")!;
    const pending = Promise.withResolvers<void>();
    const paths: string[] = [];
    const state = {
      paths,
      held: false,
      release() {
        pending.resolve();
        handlers.set("project:query", original);
      },
    };
    handlers.set("project:query", async (event, request) => {
      const result = await original(event, request);
      if (request.type === "readMarkdown") {
        paths.push(request.path);
        if (!state.held && (result as { text: string }).text === "中间稿") {
          state.held = true;
          await pending.promise;
        }
      }
      return result;
    });
    return state;
  });
  try {
    await writeFile(target, "中间稿");
    await expect.poll(() => gate.evaluate((state) => state.held)).toBe(true);
    await writeFile(target, "终稿");
    await expect(preview).toContainText("终稿");
    expect(await gate.evaluate((state) => [...new Set(state.paths)])).toEqual(["notes/乙.md"]);
  } finally {
    await gate.evaluate((state) => state.release());
    await gate.dispose();
  }
  await page.evaluate(async () => {
    await window.desktop.query({ type: "preferences" });
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  });
  await expect(preview).toContainText("终稿");

  const drop = await desktop.evaluateHandle(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents;
    const send = contents.send.bind(contents);
    const state = {
      dropped: false,
      restore: () => {
        contents.send = send;
      },
    };
    contents.send = (channel, ...args) => {
      if (
        channel === "project:changed" &&
        (args[0] as ProjectChangeBatch).changes.some(
          (change) => change.kind === "document" && change.path === "notes/乙.md",
        )
      ) {
        state.dropped = true;
        return;
      }
      send(channel, ...args);
    };
    return state;
  });
  try {
    await writeFile(target, "漏收后补查");
    await expect.poll(() => drop.evaluate((s) => s.dropped)).toBe(true);
    await expect(preview).toContainText("终稿");
    await writeFile(path.join(root, "notes", "甲.md"), "下一次通知");
    await expect(preview).toContainText("漏收后补查");
  } finally {
    await drop.evaluate((s) => s.restore());
    await drop.dispose();
  }
});
