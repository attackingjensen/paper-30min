import { expect, test } from "@playwright/test";
import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:http";
import { choose, desktop, page, launch, registerDesktopFixture, sandbox } from "./desktop-fixture";
import { complexFiles } from "./fixtures/reader/complex-files";
import type { AgentSettings, ProjectCoreSnapshot, ProjectQuery, SourceSnapshotRecord } from "../src/shared/contracts";

let started: number;
test.beforeEach(() => {
  started = performance.now();
});
registerDesktopFixture();

const button = (name: string) => page.getByRole("button", { name, exact: true });
const paint = () =>
  page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );

async function prepare(paragraphs: number) {
  const { root, manifest } = await page.evaluate(
    (parent) => window.desktop.invoke<ProjectCoreSnapshot>({ type: "coreCreate", parent, name: "Baseline" }),
    sandbox,
  );
  const { sourceSnapshotId } = await page.evaluate(
    (root) =>
      window.desktop.invoke<SourceSnapshotRecord>({
        type: "corePublishSource",
        root,
        files: { "document.html": new TextEncoder().encode("<html>paper</html>") },
        metadata: { kind: "arxiv", canonicalId: "2401.00001v1", title: "Reading Energy" },
      }),
    root,
  );
  const { files, ids } = complexFiles(manifest.paper.id, paragraphs);
  await page.evaluate((command) => window.desktop.invoke(command), {
    type: "coreCommit" as const,
    root,
    baseRevision: null,
    sourceSnapshotId,
    files,
  });
  return { root, ids };
}

async function model() {
  const release = Promise.withResolvers<void>();
  let requests = 0;
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const part of request) raw += part;
    const { messages } = JSON.parse(raw);
    const user = messages.find((m: { role: string }) => m.role === "user").content;
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    function chunk(content: string | null) {
      response.write(
        "data: " +
          JSON.stringify({
            id: "sample",
            object: "chat.completion.chunk",
            model: "sample",
            choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: content ? null : "stop" }],
          }) +
          "\n\n",
      );
    }
    if (typeof user === "string" && user.startsWith("{")) {
      requests++;
      const { unit, paperTitle, sections, rawBlocks } = JSON.parse(user);
      await release.promise;
      chunk(
        JSON.stringify(
          unit
            ? {
                unitId: unit.unitId,
                sentences: unit.sentences.map((s: { sentenceId: string; content: string }) => ({
                  sentenceId: s.sentenceId,
                  content: "译文：" + s.content,
                })),
              }
            : { paperTitle: paperTitle ? "译文：" + paperTitle : null, sections, rawBlocks },
        ),
      );
    } else {
      for (let i = 0; i < 100 && !response.destroyed; i++) {
        chunk("Delta " + i + " " + "Long response ".repeat(12) + "\n\n");
        await delay(30);
      }
    }
    chunk(null);
    response.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing loopback port");
  return {
    url: "http://127.0.0.1:" + address.port + "/v1",
    requests: () => requests,
    release: release.resolve,
    close() {
      release.resolve();
      server.closeAllConnections();
      server.close();
    },
  };
}

for (const paragraphs of [0, 80]) {
  test(paragraphs ? "long" : "ordinary", async () => {
    const info = test.info();
    const metrics: Record<string, number> = {};
    const samples: { at: number; processes: Electron.ProcessMetric[] }[] = [];
    const sample = async () => {
      const processes = await desktop.evaluate(({ app }) => app.getAppMetrics());
      samples.push({ at: performance.now() - started, processes });
      return processes.reduce((sum, p) => sum + p.memory.workingSetSize, 0);
    };
    const measure = async (key: string, run: () => Promise<void>) => {
      const start = performance.now();
      await run();
      await paint();
      metrics[key] = performance.now() - start;
    };
    const ready = () => button("打开工程文件夹").click({ trial: true });
    await ready();
    await paint();
    metrics.coldMs = performance.now() - started;
    const { root, ids } = await prepare(paragraphs);
    await desktop.close();
    await measure("warmMs", async () => {
      await launch();
      await ready();
    });
    const service = await model();
    let sampling = true;
    const monitor = (async () => {
      while (sampling) {
        await sample();
        await delay(250);
      }
    })();
    try {
      await page.evaluate(async (url) => {
        const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
        await window.desktop.agent({
          type: "saveSettings",
          apiKey: "controlled-key",
          settings: {
            ...settings,
            services: settings.services.map((s) => ({ ...s, baseUrl: url })),
            models: settings.models.map((m) => ({ ...m, model: "sample" })),
          },
        });
      }, service.url);
      const reads = await desktop.evaluateHandle(({ ipcMain }) => {
        if (!("_invokeHandlers" in ipcMain) || !(ipcMain._invokeHandlers instanceof Map))
          throw new Error("Electron 未暴露 IPC 处理表");
        const handlers = ipcMain._invokeHandlers;
        const query = handlers.get("project:query");
        if (typeof query !== "function") throw new Error("工程查询未注册");
        let count = 0;
        handlers.set("project:query", (event: Electron.IpcMainInvokeEvent, request: ProjectQuery) => {
          if (request.type === "coreTranslationRead") count++;
          return query(event, request);
        });
        return () => count;
      });
      const traffic = await page.evaluateHandle((root) => {
        const bytes = { agent: 0, translation: 0, notifications: 0 };
        const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
        window.desktop.watchAgent((state) => (bytes.agent += size(state)));
        window.desktop.watchProject(root, (changes) => {
          for (const change of changes) {
            if (change.kind !== "translation") continue;
            bytes.notifications++;
            bytes.translation += size([root, change]);
          }
        });
        return bytes;
      }, root);
      const reader = page.locator(".full-reader");
      const first = reader.locator('[data-unit-id="' + ids.abstract + '"]');
      const readable = async () => {
        await expect(reader).toHaveAttribute("data-language-view", "source");
        await expect(first).not.toContainText("译文：");
        await expect(first).toContainText("We study reading.");
        await expect(first.locator(".katex")).toBeVisible();
      };
      await choose(root);
      await measure("openMs", async () => {
        await button("打开工程文件夹").click();
        await readable();
      });
      await expect(reader.locator("table").first()).toBeVisible();
      await expect
        .poll(() =>
          reader
            .locator("img")
            .first()
            .evaluate((el) => (el as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0);
      const idle = samples.length;
      await delay(1300);
      const idleSamples = samples.slice(idle + 1);
      metrics.idleCpu =
        idleSamples.reduce((sum, s) => sum + s.processes.reduce((n, p) => n + p.cpu.percentCPUUsage, 0), 0) /
        idleSamples.length;
      await button("笔记").click();
      await expect(button("新建笔记")).toBeVisible();
      await measure("tabMs", async () => {
        await page.getByRole("tab", { name: "原始论文" }).click();
        await readable();
      });
      await measure("selectionMs", async () => {
        await reader.evaluate((el) => {
          const spans = el.querySelectorAll("[data-unit-id] [data-start='0']");
          const range = document.createRange();
          range.setStart(spans[0].firstChild!, 0);
          range.setEnd(spans[1].firstChild!, 3);
          const selection = getSelection()!;
          selection.removeAllRanges();
          selection.addRange(range);
          document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        });
        await expect(page.locator(".reader-selection-toolbar")).toBeVisible();
      });
      await page.evaluate(() => getSelection()?.removeAllRanges());
      const composer = page.getByLabel("Agent 消息");
      await composer.fill("Long sample");
      await button("发送消息").click();
      const message = page.locator(".message-text").last();
      await expect(message).toContainText("Delta 0 ");
      const start = performance.now();
      await reader.getByRole("button", { name: "中文", exact: true }).click();
      await expect.poll(service.requests).toBeGreaterThan(0);
      await measure("inputMs", async () => {
        await composer.fill("Fixed input");
        await expect(composer).toHaveValue("Fixed input");
      });
      const frames = await page.locator(".main").evaluate(async (el) => {
        const times: number[] = [];
        for (let i = 0; i <= 24; i++) {
          times.push(await new Promise<number>((resolve) => requestAnimationFrame(resolve)));
          el.scrollBy(0, 32);
        }
        return { times, top: el.scrollTop };
      });
      expect(frames.top).toBeGreaterThan(0);
      await sample();
      await expect(message).not.toContainText("Delta 99 ");
      service.release();
      const released = performance.now();
      const translated = async () => {
        await expect(reader).toHaveAttribute("data-language-view", "zh");
        await expect(first).toContainText("译文：We study reading.");
      };
      await translated();
      const firstTranslated = performance.now();
      metrics.firstAfterReleaseMs = firstTranslated - released;
      metrics.translationWithHoldMs = firstTranslated - start;
      await expect(message).toContainText("Delta 99 ");
      await sample();
      await expect.poll(() => reader.locator('[data-translation-status="gap"]').count(), { timeout: 30000 }).toBe(0);
      const requests = service.requests();
      expect(requests).toBe(13 + paragraphs);
      await reader.getByRole("button", { name: "原文", exact: true }).click();
      await readable();
      await measure("cachedMs", async () => {
        await reader.getByRole("button", { name: "中文", exact: true }).click();
        await translated();
      });
      expect(service.requests()).toBe(requests);
      const bytes = await traffic.jsonValue();
      metrics.agentBytes = bytes.agent;
      metrics.translationBytes = bytes.translation;
      metrics.translationNotifications = bytes.notifications;
      metrics.translationReads = await reads.evaluate((count) => count());
      await composer.fill("");
      await reader.getByRole("button", { name: "原文", exact: true }).click();
      await readable();
      const target = reader.locator("[data-unit-id]").nth(35);
      if (paragraphs) {
        await target.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
        const id = await target.getAttribute("data-unit-id");
        await expect
          .poll(
            async () =>
              JSON.parse(await readFile(path.join(root, ".paper30min-reading.json"), "utf8")).reader?.paper?.anchor
                ?.unitId,
          )
          .toBe(id);
      }
      await button("所有工程").click();
      await ready();
      await delay(500);
      metrics.closedKiB = await sample();
      if (paragraphs) {
        await choose(root);
        await measure("restoreMs", async () => {
          await button("打开工程文件夹").click();
          await expect
            .poll(
              () =>
                target.evaluate((el) =>
                  Math.abs(
                    el.getBoundingClientRect().top - document.querySelector(".main")!.getBoundingClientRect().top,
                  ),
                ),
              { intervals: [16] },
            )
            .toBeLessThan(40);
        });
        await button("所有工程").click();
        await ready();
      }
      sampling = false;
      await monitor;
      metrics.peakKiB = Math.max(...samples.map((s) => s.processes.reduce((n, p) => n + p.memory.workingSetSize, 0)));
      const exit = performance.now();
      await desktop.close();
      metrics.exitMs = performance.now() - exit;
      await writeFile(
        info.outputPath("sample.json"),
        JSON.stringify({
          kind: info.title,
          round: info.repeatEachIndex,
          metrics,
          samples,
          frames,
          requests,
          cachedRequests: service.requests() - requests,
        }),
      );
    } finally {
      sampling = false;
      service.close();
      await monitor;
    }
  });
}
