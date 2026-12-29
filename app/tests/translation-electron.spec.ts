import { openCorrection } from "./reader-actions";
// 真实 Electron 翻译回归（SPEC-translation Testing Strategy，paper-30min-crd.2/crd.3）：
// 受控回环模型服务驱动按需启动、渐进阅读、语言切换不 reload、离线重开、
// 正文修正后的局部 stale 对照与显式更新。
import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { controlledServer, startServer, stopServer, configureTranslationModel } from "./fixtures/translation-server";
import { setTimeout as delay } from "node:timers/promises";
import type {
  AgentCommand,
  AgentSettings,
  ChatSession,
  ChatUpdate,
  ProjectCommand,
  ProjectCoreSnapshot,
  ProjectQuery,
  ProjectRevisionRecord,
  SourceSnapshotRecord,
  TaskStatus,
  TranslationReadCommandResult,
} from "../src/shared/contracts";
import type { DocumentTree } from "../src/shared/document/tree";
import { unitEditText, type CorrectionPreview } from "../src/shared/document/correction";
import { withProjectWriteLock } from "../src/main/project-writer";
import { readTranslationProjection } from "../src/main/translation/store";

let sandbox: string;
let desktop: ElectronApplication;
let desktopProcess: ReturnType<ElectronApplication["process"]>;
let page: Page;
let errors: string[];
let launchAt: number;

async function launch() {
  const visible = process.env.PAPER30MIN_TEST_WINDOW === "visible";
  const env: Record<string, string> = {
    ...Object.fromEntries(
      Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
    ),
    PAPER30MIN_PROFILE: path.join(sandbox, "profile"),
    PAPER30MIN_TEST_WINDOW: visible ? "visible" : "hidden",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  launchAt = Date.now();
  desktop = await electron.launch({ args: ["."], env });
  desktopProcess = desktop.process();
  page = await desktop.firstWindow();
  page.on("pageerror", (e) => errors.push(e.message));
  await expect(page.getByRole("heading", { name: "Paper30Min" })).toBeVisible({ timeout: 30000 });
}

async function closeDesktopForCleanup() {
  if (!desktopProcess || desktopProcess.exitCode !== null || desktopProcess.signalCode !== null) return;
  await desktop.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = (...args: unknown[]) => {
      const options = args.at(-1) as Electron.MessageBoxSyncOptions;
      if (options.message !== "有未保存的文档，确定放弃编辑并关闭吗？" || options.buttons?.[1] !== "放弃并关闭")
        throw new Error("测试清理遇到非预期的原生确认框。");
      return 1;
    };
  });
  await desktop.close();
}

test.beforeEach(async () => {
  errors = [];
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-translation-electron-"));
  await launch();
});

test.afterEach(async () => {
  try {
    expect(errors).toEqual([]);
  } finally {
    await closeDesktopForCleanup();
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

function invoke<T>(command: ProjectCommand): Promise<T> {
  return page.evaluate((c) => window.desktop.invoke(c), command) as Promise<T>;
}

function query<T>(request: ProjectQuery): Promise<T> {
  return page.evaluate((q) => window.desktop.query(q), request) as Promise<T>;
}

/** 两个英文单元的真实树：摘要＋正文段落，各一句。long：摘要多句使正文可滚出首屏。 */
function englishTree(paperId: string, options: { long?: boolean } = {}) {
  const ids = {
    section: randomUUID(),
    abstract: randomUUID(),
    abstractSentence: randomUUID(),
    body: randomUUID(),
    bodySentence: randomUUID(),
    rawBlock: randomUUID(),
  };
  const abstractSentenceIds = [ids.abstractSentence];
  const sentences: DocumentTree["sentences"] = {
    [ids.abstractSentence]: {
      id: ids.abstractSentence,
      unitId: ids.abstract,
      content: [{ kind: "text", text: "We study progressive reading of scientific papers." }],
    },
    [ids.bodySentence]: {
      id: ids.bodySentence,
      unitId: ids.body,
      content: [{ kind: "text", text: "Translations appear unit by unit while the task runs." }],
    },
  };
  if (options.long) {
    for (let index = 0; index < 14; index++) {
      const sentenceId = randomUUID();
      abstractSentenceIds.push(sentenceId);
      sentences[sentenceId] = {
        id: sentenceId,
        unitId: ids.abstract,
        content: [
          {
            kind: "text",
            text: `Background sentence ${index} explains the reading pipeline in considerable detail so that the abstract spans well beyond a single viewport height.`,
          },
        ],
      };
    }
  }
  const tree: DocumentTree = {
    documentFormatVersion: 1,
    paperId,
    sections: {
      [ids.section]: {
        id: ids.section,
        parentSectionId: null,
        title: "1 Introduction",
        childSectionIds: [],
        unitIds: [ids.abstract, ids.body],
      },
    },
    units: {
      [ids.abstract]: {
        id: ids.abstract,
        sectionId: ids.section,
        kind: "abstract",
        sentenceIds: abstractSentenceIds,
      },
      [ids.body]: { id: ids.body, sectionId: ids.section, kind: "paragraph", sentenceIds: [ids.bodySentence] },
    },
    sentences,
    atoms: {},
    blocks: [
      { id: randomUUID(), sectionId: ids.section, kind: "unit", unitId: ids.abstract },
      { id: randomUUID(), sectionId: ids.section, kind: "unit", unitId: ids.body },
      {
        id: ids.rawBlock,
        sectionId: ids.section,
        kind: "raw",
        html: "<blockquote><p>Quoted <strong>source</strong> line.</p></blockquote>",
        text: "Quoted source line.",
        limitations: ["复杂排版按白名单投影，交互结构未保留。"],
      },
    ],
  };
  return { tree, ids };
}

async function englishProject(
  name: string,
  options: { long?: boolean; extraParagraph?: boolean; abstract?: string } = {},
) {
  const created = await invoke<ProjectCoreSnapshot>({ type: "coreCreate", parent: sandbox, name });
  const paperId = created.manifest.paper.id;
  const { tree, ids } = englishTree(paperId, options);
  if (options.abstract) tree.sentences[ids.abstractSentence].content = [{ kind: "text", text: options.abstract }];
  if (options.extraParagraph) {
    const unitId = randomUUID();
    const sentenceId = randomUUID();
    tree.sections[ids.section].unitIds.push(unitId);
    tree.units[unitId] = { id: unitId, sectionId: ids.section, kind: "paragraph", sentenceIds: [sentenceId] };
    tree.sentences[sentenceId] = {
      id: sentenceId,
      unitId,
      content: [{ kind: "text", text: "This paragraph is still queued." }],
    };
    tree.blocks.push({ id: randomUUID(), sectionId: ids.section, kind: "unit", unitId });
  }
  const source = await page.evaluate(
    ({ root }) =>
      window.desktop.invoke<SourceSnapshotRecord>({
        type: "corePublishSource",
        root,
        files: { "document.html": new TextEncoder().encode("<html>paper</html>") },
        metadata: { kind: "arxiv", canonicalId: "2401.00001v1", title: "Progressive Reading" },
      }),
    { root: created.root },
  );
  const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  const revision = await page.evaluate(
    ({ root, sourceSnapshotId, files }) =>
      window.desktop.invoke<ProjectRevisionRecord>({
        type: "coreCommit",
        root,
        baseRevision: null,
        sourceSnapshotId,
        files,
      }),
    {
      root: created.root,
      sourceSnapshotId: source.sourceSnapshotId,
      files: {
        "document.json": json(tree),
        "source-base.json": json(tree),
        "tombstones.json": json([]),
        "changeset.json": json({ baseRevision: null }),
      },
    },
  );
  return { created, revision, ids, tree, source };
}

function readerPanel() {
  return page.getByRole("main").filter({ has: page.locator(".full-reader") });
}

async function openFolder(root: string) {
  await desktop.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, root);
  await page.getByRole("button", { name: "打开工程文件夹", exact: true }).click();
}

function configureModel(endpoint: string, model?: string) {
  return configureTranslationModel(page, endpoint, model);
}
/** 等主进程翻译任务真正落定（running=false），避免显式动作被 busy-skip。 */
async function waitTranslationIdle(root: string, revisionId: string) {
  await expect
    .poll(
      async () =>
        page.evaluate(
          ({ r, rev }) =>
            window.desktop
              .query({ type: "coreTranslationRead", root: r, revisionId: rev, language: "zh" })
              .then((p) => p.running === true),
          { r: root, rev: revisionId },
        ),
      { timeout: 30000 },
    )
    .toBe(false);
}

test("translation 纠正混排误判，同语和不支持时零请求，保存纠正后离线重开", async () => {
  const { created, revision } = await englishProject("混排误判", {
    abstract: "We compare these terms: 论文摘要、章节目录、原文核验、原始材料、引文记录、实验方法、实验结果与结论。",
  });
  const model = controlledServer({});
  try {
    await configureModel(await startServer(model.server));
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    const source = reader.getByLabel("原文语言");
    const target = readerPanel().getByRole("button", { name: "中文", exact: true });
    await expect(source.locator("option:checked")).toHaveText("自动识别（中文）");
    await target.click();
    await expect(reader).toContainText("目标语言与原文相同");
    await source.selectOption("other");
    await readerPanel().getByRole("button", { name: "English", exact: true }).click();
    await expect(reader).toContainText("只支持中文和英文原文");
    expect(model.directions).toEqual([]);
    await source.selectOption("en");
    await target.click();
    await expect(reader).toContainText("译文：We compare these terms");
    await waitTranslationIdle(created.root, revision.revisionId);
    expect(model.directions).toEqual(["en-zh", "en-zh", "en-zh"]);
    await expect(reader.locator(".reader-translation-status")).toContainText("已译 5/5 项");
    await page.getByRole("button", { name: "所有工程" }).click();
    await openFolder(created.root);
    await expect(source).toHaveValue("en");
    await expect(reader).toContainText("译文：We compare these terms");
    expect(model.directions).toHaveLength(3);
  } finally {
    await stopServer(model.server);
  }
});

test("translation 缺少模型配置保留原文，可打开设置并手动补译", async () => {
  const { created, revision } = await englishProject("缺配置");
  const model = controlledServer({});
  try {
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(reader).toContainText("We study progressive reading");
    await expect(reader).toContainText("配置模型与 API 密钥");
    await expect(reader.getByRole("button", { name: "停止翻译" })).toHaveCount(0);
    expect((await readTranslationProjection(created.root, revision.revisionId, "zh")).task).toBeNull();
    await reader.getByRole("button", { name: "前往模型设置" }).click();
    await expect(page.getByRole("heading", { name: "服务", exact: true })).toBeVisible();
    await configureModel(await startServer(model.server));
    await page.getByRole("button", { name: "返回工作台" }).click();
    await expect(reader).toContainText("We study progressive reading");
    await expect(reader.locator(".reader-translation-status")).toContainText("受控翻译服务");
    expect(model.directions).toHaveLength(0);
    await reader.getByRole("button", { name: /补译缺口/ }).click();
    await expect(reader).toContainText("译文：We study progressive reading");
    await expectTranslationPublished(created.root, revision.revisionId, "配置后手动补译", model);
  } finally {
    if (model.server.listening) await stopServer(model.server);
  }
});

test("translation 运行中切换默认模型，本次来源保持不变，已完成的译文不失效", async () => {
  const { created, revision } = await englishProject("模型切换");
  const hold = Promise.withResolvers<void>();
  const model = controlledServer({ hold: hold.promise });
  try {
    await configureModel(await startServer(model.server));
    await page.evaluate(async () => {
      const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
      settings.models.push({ ...settings.models[0], id: "second", name: "第二模型", model: "second-model" });
      await window.desktop.agent({ type: "saveSettings", settings });
    });
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    const status = reader.locator(".reader-translation-status");
    const picker = page.getByRole("button", { name: "选择模型", exact: true });
    const chinese = readerPanel().getByRole("button", { name: "中文", exact: true });
    await chinese.click();
    await expect.poll(() => model.metaCalls.length).toBe(1);
    await expect(status).toContainText("本次 · 受控翻译服务 · controlled-translate");
    await picker.click();
    await page
      .getByRole("dialog", { name: "选择模型" })
      .getByRole("button", { name: /第二模型/ })
      .click();
    await expect(picker).toContainText("第二模型");
    await expect(status).toContainText("本次 · 受控翻译服务 · controlled-translate");
    hold.resolve();
    await expectTranslationPublished(created.root, revision.revisionId, "在途切换模型", model);
    await expect(status).toContainText("当前设置 · 受控翻译服务 · second-model");
    await chinese.click();
    await expect(reader).toContainText("译文：We study progressive reading");
    await expect(chinese).toBeEnabled();
    expect(model.translationModels).toEqual(Array(3).fill("controlled-translate"));
    const disk = await readTranslationProjection(created.root, revision.revisionId, "zh");
    expect(disk.paperTitle?.generator).toMatchObject({ model: "controlled-translate", service: "受控翻译服务" });
    await picker.click();
    await page
      .getByRole("dialog", { name: "选择模型" })
      .getByRole("button", { name: /controlled-translate/ })
      .click();
    await expect(status).toContainText("当前设置 · 受控翻译服务 · controlled-translate");
    expect(model.translationModels).toHaveLength(3);
  } finally {
    hold.resolve();
    await stopServer(model.server);
  }
});

test("translation 双栏切换同名服务，运行快照与局部重译保留各自来源", { tag: "@good" }, async () => {
  const { created, revision, ids } = await englishProject("同名服务");
  const hold = Promise.withResolvers<void>();
  const first = controlledServer({ hold: hold.promise, prefix: "甲译：" });
  const second = controlledServer({ prefix: "乙译：" });
  try {
    await configureModel(await startServer(first.server));
    const services = await page.evaluate(
      async (baseUrl) => {
        const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
        settings.services.push({ ...settings.services[0], id: "second", baseUrl });
        settings.models.push({ ...settings.models[0], id: "second", serviceId: "second" });
        const saved = await window.desktop.agent<AgentSettings>({
          type: "saveSettings",
          settings,
          apiKeys: { second: "controlled-key" },
        });
        return saved.services.map((service) => service.fingerprint);
      },
      await startServer(second.server),
    );
    const [a, b] = services.map((fingerprint) => {
      expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
      return fingerprint!.slice(0, 10);
    });
    expect(a).not.toBe(b);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    const status = reader.locator(".reader-translation-status");
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect.poll(() => first.metaCalls.length).toBe(1);
    await expect(status).toContainText(a);
    await page.getByRole("button", { name: "在右侧打开 笔记", exact: true }).click();
    await expect(page.getByRole("region", { name: "右侧窗格" }).getByRole("tab", { selected: true })).toHaveText(
      "笔记",
    );
    await page.getByRole("button", { name: "选择模型", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "选择模型" });
    await expect(picker).toContainText(`#${a} · 受控翻译服务`);
    await picker
      .getByRole("button")
      .filter({ hasText: `#${b} · 受控翻译服务` })
      .click();
    await expect
      .poll(() =>
        page.evaluate(async () => (await window.desktop.agent<AgentSettings>({ type: "settings" })).selectedModelId),
      )
      .toBe("second");
    await expect(status).toContainText(a);
    await expect(status).not.toContainText(b);
    hold.resolve();
    await expectTranslationPublished(created.root, revision.revisionId, "双栏在途切换同名服务", first);
    expect(first.directions).toEqual(["en-zh", "en-zh", "en-zh"]);
    expect(second.directions).toEqual([]);
    await expect(status).toContainText(b);
    await reader
      .locator(`[data-unit-id="${ids.body}"]`)
      .getByRole("button", { name: /重译单元/ })
      .click();
    await expect(reader).toContainText("乙译：Translations appear");
    await expect(status).toContainText("单元重译完成");
    expect(second.calls).toEqual([ids.body]);
    expect(second.metaCalls).toHaveLength(1);
    const disk = await readTranslationProjection(created.root, revision.revisionId, "zh");
    expect(disk.paperTitle?.generator?.serviceFingerprint).toBe(services[1]);
    expect(
      Object.fromEntries(disk.units.map((unit) => [unit.unitId, unit.sentences[0].generator?.serviceFingerprint])),
    ).toEqual({
      [ids.abstract]: services[0],
      [ids.body]: services[1],
    });
    await reader.getByRole("button", { name: "查看译文来源" }).click();
    const items = page.getByRole("dialog", { name: "译文来源" }).getByRole("listitem");
    await expect(items.filter({ hasText: "甲译：We study" })).toContainText(a);
    await expect(items.filter({ hasText: "乙译：Translations appear" })).toContainText(b);
    await expect(items.filter({ hasText: "乙译：Progressive Reading" })).toContainText(b);
  } finally {
    hold.resolve();
    await Promise.all([stopServer(first.server), stopServer(second.server)]);
  }
});

test("translation 语言切换渐进阅读：ready 译文、gap 原文回退、离线重开与不重复请求", { tag: "@good" }, async () => {
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1024, 768));
  const { created, ids } = await englishProject("翻译工程", { long: true });
  const abstractHold = Promise.withResolvers<void>();
  const bodyHold = Promise.withResolvers<void>();
  const { server, calls, metaCalls } = controlledServer({
    holdUnit: new Map([
      [ids.abstract, abstractHold.promise],
      [ids.body, bodyHold.promise],
    ]),
  });
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await expect(reader.locator(`[data-unit-id="${ids.abstract}"]`)).toContainText("We study progressive reading");

    // 首次切换到中文：立即进入语言视图，gap 句显示原文并标明未翻译。
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(reader).toHaveAttribute("data-language-view", "zh");
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "gap");
    await expect(abstractSentence).toContainText("We study progressive reading");
    await expect(abstractSentence.locator(".reader-translation-note")).toHaveText("未翻译");
    await expect(reader.locator(".reader-translation-status")).toContainText("可能产生模型费用");

    // 逐单元渐进：先放行 abstract，body 仍在途——abstract 立即可读，body 保持 gap 原文。
    abstractHold.resolve();
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await expect(abstractSentence).toContainText("译文：We study progressive reading");
    const bodySentence = reader.locator(`[data-sentence-id="${ids.bodySentence}"]`);
    await expect(bodySentence).toHaveAttribute("data-translation-status", "gap");
    await expect(bodySentence).toContainText("Translations appear unit by unit");
    const panel = readerPanel();
    const readerBox = (await panel.boundingBox())!;
    await page.mouse.move(readerBox.x + readerBox.width / 2, readerBox.y + readerBox.height / 2);
    await page.mouse.wheel(0, 100000);
    await expect
      .poll(() => panel.evaluate((el) => el.scrollTop > 0 && el.scrollHeight - el.clientHeight - el.scrollTop <= 1))
      .toBe(true);
    await expect(bodySentence).toBeInViewport();
    const anchorBefore = await page.evaluate(() => {
      const container = document.querySelector(".full-reader")!.parentElement!;
      const containerTop = container.getBoundingClientRect().top;
      for (const element of Array.from(document.querySelectorAll<HTMLElement>("[data-unit-id], [data-section-id]"))) {
        const rect = element.getBoundingClientRect();
        if (rect.height === 0 || rect.bottom <= containerTop + 1) continue;
        return {
          id: element.getAttribute("data-unit-id") ?? element.getAttribute("data-section-id"),
          rel: rect.top - containerTop,
        };
      }
      throw new Error("无可见锚点");
    });
    bodyHold.resolve();
    await expect(bodySentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await expect(bodySentence).toContainText("译文：Translations appear unit by unit");
    await expect(reader.getByRole("button", { name: "停止翻译" })).toHaveCount(0);
    await expect(reader.locator(".reader-translation-status")).toContainText("当前设置 · 受控翻译服务");
    const anchorAfter = await page.evaluate((anchorId) => {
      const container = document.querySelector(".full-reader")!.parentElement!;
      const element = document.querySelector(`[data-unit-id="${anchorId}"], [data-section-id="${anchorId}"]`)!;
      return element.getBoundingClientRect().top - container.getBoundingClientRect().top;
    }, anchorBefore.id);
    expect(Math.abs(anchorAfter - anchorBefore.rel)).toBeLessThanOrEqual(4);
    expect(calls.sort()).toEqual([ids.abstract, ids.body].sort());
    expect(metaCalls).toHaveLength(1);

    // 切回原文再切中文：已有译文只切换视图，不重复请求。
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await expect(reader).toHaveAttribute("data-language-view", "source");
    await expect(abstractSentence).toContainText("We study progressive reading");
    await expect(abstractSentence).not.toContainText("译文：");
    const before = calls.length;
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(abstractSentence).toContainText("译文：We study progressive reading");
    expect(calls.length).toBe(before);

    // 离线重开：关闭应用、断开受控服务，已提交译文仍可读。
    await closeDesktopForCleanup();
    await stopServer(server);
    await launch();
    await openFolder(created.root);
    const reopened = page.locator(".full-reader");
    await expect(reopened).toBeVisible();
    await expect(reopened).toHaveAttribute("data-language-view", "zh");
    await expect(reopened.locator(`[data-sentence-id="${ids.abstractSentence}"]`)).toContainText(
      "译文：We study progressive reading",
    );
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(reopened.locator(`[data-sentence-id="${ids.abstractSentence}"]`)).toContainText(
      "译文：We study progressive reading",
      { timeout: 30000 },
    );
    await expect(reopened.locator(`[data-sentence-id="${ids.bodySentence}"]`)).toContainText("译文：Translations");
  } finally {
    abstractHold.resolve();
    bodyHold.resolve();
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 单单元失败不阻塞其他单元：gap 保留原文与诊断，补试一次后仍失败不无限请求", async () => {
  const { created, ids } = await englishProject("缺口工程");
  const { server, calls, metaCalls } = controlledServer({ failUnit: ids.abstract });
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();

    // body 成功发布；abstract 首轮＋补试共两次后保留 gap。
    const bodySentence = reader.locator(`[data-sentence-id="${ids.bodySentence}"]`);
    await expect(bodySentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "gap");
    await expect(abstractSentence).toContainText("We study progressive reading");
    await expect(reader.locator(".reader-translation-status")).toContainText("缺口");
    expect(calls.filter((id) => id === ids.abstract)).toHaveLength(2);
    expect(calls.filter((id) => id === ids.body)).toHaveLength(1);

    // 同会话同指纹再次打开：不再自动请求（crd.3 每会话限次）。
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "gap");
    // 等语言切换的 generate 完全落定：同指纹限次返回 skipped，状态为缺口摘要
    // （而非在途的"可能产生模型费用"），此时 busy 已解除，显式动作不会被 busy-skip。
    await expect(reader.locator(".reader-translation-status")).toContainText("个单元暂为缺口", { timeout: 30000 });
    // 旧停止指纹不含 meta：重开按新口径对正文 gap 补试一次；meta 首轮已 ready 不重发。
    expect(metaCalls.length).toBe(1);

    // 手动补译缺口：显式动作可再次发起（仍失败，但请求确实发出）。
    const before = calls.length;
    await reader.getByRole("button", { name: /补译缺口/ }).click();
    await expect(reader.locator(".reader-translation-status")).toContainText("补译完成", { timeout: 30000 });
    await expect(reader.locator(".reader-translation-status")).toContainText("缺口", { timeout: 30000 });
    // 元数据已 ready：补译只重试 gap 单元（首轮＋补试），不重发 meta。
    expect(calls.length).toBe(before + 2);
    expect(calls.slice(before).every((id) => id === ids.abstract)).toBe(true);
  } finally {
    await stopServer(server);
  }
});

test("translation 正文修正后局部 stale：旧译文可对照最新原文，显式更新只替换目标句", async () => {
  const { created, ids, tree, revision } = await englishProject("局部stale工程");
  const { server, calls, metaCalls } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    const bodySentence = reader.locator(`[data-sentence-id="${ids.bodySentence}"]`);
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await expect(bodySentence).toHaveAttribute("data-translation-status", "ready");
    await waitTranslationIdle(created.root, revision.revisionId);
    expect(calls.sort()).toEqual([ids.abstract, ids.body].sort());
    expect(metaCalls).toHaveLength(1);

    await page.getByRole("button", { name: "新会话", exact: true }).click();
    const sessions = page.getByLabel("会话", { exact: true });
    const sessionId = await sessions.inputValue();
    const composer = page.getByLabel("Agent 消息");
    await composer.fill("保留本次阅读问题");
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await openCorrection(page, ids.abstract);
    const host = reader.locator(".correction-host");
    const original = unitEditText(tree, ids.abstract);
    await host.locator(".correction-text").fill(original.replace("progressive reading", "progressive close reading"));
    await host.getByRole("button", { name: "预览修正" }).click();
    await expect(host.locator(".correction-preview")).toBeVisible();
    await expect(host.locator(".correction-preview")).toContainText("译文 1 句");
    await host.getByRole("button", { name: "确认发布" }).click();
    await expect(host).toHaveCount(0);
    const unit = reader.locator(`[data-unit-id="${ids.abstract}"]`);
    await expect(unit).toContainText("progressive close reading", { timeout: 15000 });
    const current = (await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root })).currentRevision!
      .revisionId;
    expect(current).not.toBe(revision.revisionId);
    await expect(reader).toHaveAttribute("data-revision-id", current);

    // 语言视图保持：迁移后仅 abstract 句 stale，body 仍 ready；不自动重译。
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "stale", { timeout: 15000 });
    await expect(abstractSentence).toContainText("译文：We study progressive reading");
    await expect(abstractSentence.locator(".reader-translation-note.stale")).toHaveText("已过期");
    await expect(bodySentence).toHaveAttribute("data-translation-status", "ready");
    await expect(sessions).toHaveValue(sessionId);
    await expect(composer).toHaveValue("保留本次阅读问题");
    await expect(page.locator(".chat-message.user")).toHaveCount(0);
    await composer.fill("");
    const beforeUpdate = calls.length;

    // 对照最新原文：展开后显示修正后的原句（原文锚点）。
    await abstractSentence.getByRole("button", { name: "查看最新原文" }).click();
    const comparison = abstractSentence.locator(".reader-stale-source");
    await expect(comparison).toContainText("progressive close reading");
    await abstractSentence.getByRole("button", { name: "收起原文" }).click();
    await expect(comparison).toHaveCount(0);

    // 显式更新过期译文：只请求 stale 句，body 不重发。
    await waitTranslationIdle(created.root, current);
    await reader.getByRole("button", { name: /更新过期译文/ }).click();
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await expect(abstractSentence).toContainText("译文：We study progressive close reading");
    await expect(bodySentence).toContainText("译文：Translations appear unit by unit");
    await waitTranslationIdle(created.root, current);
    expect(calls.length).toBe(beforeUpdate + 1);
    expect(calls[calls.length - 1]).toBe(ids.abstract);

    // 离线重开：更新后的译文与 ready 状态持久可读。
    await closeDesktopForCleanup();
    await stopServer(server);
    await launch();
    await openFolder(created.root);
    const reopened = page.locator(".full-reader");
    await expect(reopened).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(reopened.locator(`[data-sentence-id="${ids.abstractSentence}"]`)).toContainText(
      "译文：We study progressive close reading",
      { timeout: 30000 },
    );
    await expect(reopened.locator(`[data-sentence-id="${ids.bodySentence}"]`)).toHaveAttribute(
      "data-translation-status",
      "ready",
    );
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

/** 在译文句内设置真实 DOM 选区（文本片段按 data-start 定位）。 */
async function selectTranslated(sentenceId: string, start: number, from: number, to: number) {
  const sentence = page.locator(`[data-sentence-id="${sentenceId}"]`);
  await sentence.scrollIntoViewIfNeeded();
  await page.evaluate(
    ({ sentenceId, start, from, to }) => {
      const span = document.querySelector(`[data-sentence-id="${sentenceId}"] [data-start="${start}"]`);
      if (!span?.firstChild) throw new Error(`译文片段不存在：${start}`);
      const range = document.createRange();
      range.setStart(span.firstChild, from);
      range.setEnd(span.firstChild, to);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      document.querySelector(".full-reader")!.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    },
    { sentenceId, start, from, to },
  );
}

test("translation 译文精确选区：quote 来自译文投影，gap 原文不冒充译文 range", async () => {
  const { created, ids } = await englishProject("译文选区工程");
  const { server } = controlledServer({ failUnit: ids.body });
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await expect(reader.locator(`[data-sentence-id="${ids.bodySentence}"]`)).toHaveAttribute(
      "data-translation-status",
      "gap",
      { timeout: 30000 },
    );

    // ready 译文句内选区："译文：We study progressive reading of scientific papers."
    // 偏移 3..9 = "We stu"：quote 必须是译文逻辑文本，不是原文偏移互换。
    await selectTranslated(ids.abstractSentence, 0, 3, 9);
    const toolbar = page.locator(".reader-selection-toolbar");
    await expect(toolbar).toBeVisible();
    await toolbar.getByRole("button", { name: "解释" }).click();
    const composer = page.getByRole("textbox", { name: "Agent 消息" });
    await expect(composer).toContainText("请解释以下译文选区：");
    const value = await composer.inputValue();
    expect(value.split("\n").find((line) => line.startsWith("> "))).toBe("> We stu");

    // gap 句显示原文但不在译文选区集：选中它不产出译文工具条。
    await page.evaluate(
      ({ sentenceId }) => {
        const span = document.querySelector(`[data-sentence-id="${sentenceId}"] [data-start="0"]`);
        if (!span?.firstChild) throw new Error("gap 原文片段不存在");
        const range = document.createRange();
        range.setStart(span.firstChild, 0);
        range.setEnd(span.firstChild, 12);
        const selection = window.getSelection()!;
        selection.removeAllRanges();
        selection.addRange(range);
        document.querySelector(".full-reader")!.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      },
      { sentenceId: ids.bodySentence },
    );
    await expect(toolbar).toHaveCount(0);

    // 切回原文：同一 DOM 交互恢复原文精确选区（原文 quote，不是译文）。
    await page.evaluate(() => window.getSelection()!.removeAllRanges());
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await selectTranslated(ids.abstractSentence, 0, 3, 9);
    await expect(toolbar).toBeVisible();
    await toolbar.getByRole("button", { name: "提问" }).click();
    await expect(composer).toContainText("关于以下原文选区，我想提问：");
    const sourceValue = await composer.inputValue();
    expect(
      sourceValue
        .split("\n")
        .filter((line) => line.startsWith("> "))
        .at(-1),
    ).toBe("> study ");
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 语言直接互切：旧语言译文不冒充新视图，读取期间显示原文锚点", async () => {
  const { created, ids } = await englishProject("语言互切工程");
  const { server, calls } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await expect(abstractSentence).toContainText("译文：We study progressive reading");
    const before = calls.length;

    // 中文 → English 直接互切：源语言即英文，不创建任务；
    // 旧中文投影立即退出渲染，不得以 English 视图显示中文 ready 译文。
    await readerPanel().getByRole("button", { name: "English", exact: true }).click();
    await expect(reader).toHaveAttribute("data-language-view", "en");
    await expect(abstractSentence).not.toContainText("译文：");
    await expect(reader.locator(".reader-translation-status")).toContainText("目标语言与原文相同");
    expect(calls.length).toBe(before);

    // 切回中文：已有译文只切换视图，不重复请求。
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(abstractSentence).toContainText("译文：We study progressive reading", { timeout: 30000 });
    expect(calls.length).toBe(before);
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 跨旧译文与最新原文对照区的选区不产出译文工具条", async () => {
  const { created, ids, tree } = await englishProject("跨界选区工程");
  const { server } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });

    // 修正原文发布新 current：abstract 句 stale，展开最新原文对照区。
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await openCorrection(page, ids.abstract);
    const host = reader.locator(".correction-host");
    const original = unitEditText(tree, ids.abstract);
    await host.locator(".correction-text").fill(original.replace("progressive reading", "progressive close reading"));
    await host.getByRole("button", { name: "预览修正" }).click();
    await expect(host.locator(".correction-preview")).toBeVisible();
    await host.getByRole("button", { name: "确认发布" }).click();
    await expect(host).toHaveCount(0);
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "stale", { timeout: 15000 });
    await abstractSentence.getByRole("button", { name: "查看最新原文" }).click();
    const comparison = abstractSentence.locator(".reader-stale-source");
    await expect(comparison).toContainText("progressive close reading");

    // 选区从旧译文片段开始、在对照区原文结束：共同祖先在对照区外，仍须拒绝。
    await page.evaluate((sentenceId) => {
      const sentence = document.querySelector(`[data-sentence-id="${sentenceId}"]`)!;
      const translated = sentence.querySelector('[data-start="0"]')!;
      const source = sentence.querySelector("[data-stale-source] [data-start]")!;
      if (!translated.firstChild || !source.firstChild) throw new Error("选区端点片段不存在");
      const range = document.createRange();
      range.setStart(translated.firstChild, 0);
      range.setEnd(source.firstChild, Math.min(10, source.firstChild.textContent?.length ?? 0));
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      document.querySelector(".full-reader")!.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    }, ids.abstractSentence);
    await expect(page.locator(".reader-selection-toolbar")).toHaveCount(0);
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("translation stale 对照区展开态跨阅读器重载保留", async () => {
  const { created, ids, tree } = await englishProject("对照区持久工程");
  const { server } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await waitTranslationIdle(
      created.root,
      (await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root })).currentRevision!.revisionId,
    );

    // 修正 abstract 发布新 current：仅 abstract 句 stale。
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await openCorrection(page, ids.abstract);
    const host = reader.locator(".correction-host");
    const original = unitEditText(tree, ids.abstract);
    await host.locator(".correction-text").fill(original.replace("progressive reading", "progressive close reading"));
    await host.getByRole("button", { name: "预览修正" }).click();
    await expect(host.locator(".correction-preview")).toBeVisible();
    await host.getByRole("button", { name: "确认发布" }).click();
    await expect(host).toHaveCount(0);
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "stale", { timeout: 15000 });

    await abstractSentence.getByRole("button", { name: "查看最新原文" }).click();
    const comparison = abstractSentence.locator(".reader-stale-source");
    await expect(comparison).toContainText("progressive close reading");
    await page.getByRole("button", { name: "刷新工程", exact: true }).click();
    await expect(page.locator(".full-reader")).toBeVisible({ timeout: 15000 });
    const reloaded = page.locator(".full-reader");
    const reloadedSentence = reloaded.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    await expect(reloadedSentence).toHaveAttribute("data-translation-status", "stale", { timeout: 15000 });
    await expect(reloadedSentence.locator(".reader-stale-source")).toContainText("progressive close reading");
    await reloadedSentence.getByRole("button", { name: "收起原文" }).click();
    await expect(reloadedSentence.locator(".reader-stale-source")).toHaveCount(0);
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 纯 stale 无 gap：切回语言不空转重发，零新增模型请求", async () => {
  const { created, ids, tree } = await englishProject("纯stale工程");
  const { server, calls, metaCalls } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await expect(reader.locator(`[data-sentence-id="${ids.bodySentence}"]`)).toHaveAttribute(
      "data-translation-status",
      "ready",
    );
    await waitTranslationIdle(
      created.root,
      (await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root })).currentRevision!.revisionId,
    );

    // 修正 abstract 发布新 current：仅 abstract 句 stale，无 gap。
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await openCorrection(page, ids.abstract);
    const host = reader.locator(".correction-host");
    const original = unitEditText(tree, ids.abstract);
    await host.locator(".correction-text").fill(original.replace("progressive reading", "progressive close reading"));
    await host.getByRole("button", { name: "预览修正" }).click();
    await expect(host.locator(".correction-preview")).toBeVisible();
    await host.getByRole("button", { name: "确认发布" }).click();
    await expect(host).toHaveCount(0);
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "stale", { timeout: 15000 });
    const callsBefore = calls.length;
    const metaCallsBefore = metaCalls.length;

    // 语言往返：stale 不是 gap，不触发自动重译，也不空转重发 start。
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "stale", { timeout: 15000 });
    expect((await reader.locator(".reader-translation-status").allTextContents()).join(" ")).not.toContain("正在生成");
    expect(calls.length).toBe(callsBefore);
    expect(metaCalls.length).toBe(metaCallsBefore);
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 离线重开 ready＋stale＋gap 混合投影：各状态可读，gap 不触发恢复请求", async () => {
  const { created, ids, tree, revision } = await englishProject("混合离线工程", { extraParagraph: true });
  const { server, calls, metaCalls } = controlledServer({ failUnit: ids.body });
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = readerPanel();
    await expect(reader).toBeVisible();
    await reader.getByRole("button", { name: "中文", exact: true }).click();
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    const bodySentence = reader.locator(`[data-sentence-id="${ids.bodySentence}"]`);
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await expect(bodySentence).toHaveAttribute("data-translation-status", "gap", { timeout: 30000 });
    // 等首轮＋自动补试落定（task finished）：避免关闭应用与在途补试的计数竞态。
    await expect(reader.locator(".reader-translation-status")).toContainText("个单元暂为缺口", { timeout: 30000 });
    await waitTranslationIdle(created.root, revision.revisionId);
    expect(calls.filter((id) => id === ids.body)).toHaveLength(2);

    // 修正 abstract 原文：迁移后 abstract stale、body 仍 gap。
    await reader.getByRole("button", { name: "原文", exact: true }).click();
    await openCorrection(page, ids.abstract);
    const host = reader.locator(".correction-host");
    const original = unitEditText(tree, ids.abstract);
    await host.locator(".correction-text").fill(original.replace("progressive reading", "progressive close reading"));
    await host.getByRole("button", { name: "预览修正" }).click();
    await expect(host.locator(".correction-preview")).toBeVisible();
    await host.getByRole("button", { name: "确认发布" }).click();
    await expect(host).toHaveCount(0);
    const current = (await query<ProjectCoreSnapshot>({ type: "coreOpen", root: created.root })).currentRevision!
      .revisionId;
    expect(current).not.toBe(revision.revisionId);
    await expect(reader.locator(".full-reader")).toHaveAttribute("data-revision-id", current);
    const beforeGenerate = calls.length;
    await reader.getByRole("button", { name: "中文", exact: true }).click();
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "stale", { timeout: 15000 });
    await expect(bodySentence).toHaveAttribute("data-translation-status", "gap");
    await expect(reader.locator(".reader-translation-status")).toContainText("个单元暂为缺口", { timeout: 30000 });
    await waitTranslationIdle(created.root, current);
    expect(calls.slice(beforeGenerate)).toEqual([ids.body, ids.body]);

    const beforeReopen = calls.length;
    const metaBeforeReopen = metaCalls.length;
    await closeDesktopForCleanup();
    await launch();
    await openFolder(created.root);
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(readerPanel().locator(".reader-translation-status")).toContainText("个单元暂为缺口", {
      timeout: 30000,
    });
    await waitTranslationIdle(created.root, current);
    expect(calls.length).toBe(beforeReopen);
    expect(metaCalls.length - metaBeforeReopen).toBeLessThanOrEqual(1);

    await closeDesktopForCleanup();
    await stopServer(server);
    await launch();
    await openFolder(created.root);
    const reopened = page.locator(".full-reader");
    await expect(reopened).toHaveAttribute("data-revision-id", current);
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const reopenedAbstract = reopened.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    await expect(reopenedAbstract).toHaveAttribute("data-translation-status", "stale", { timeout: 30000 });
    await expect(reopenedAbstract).toContainText("译文：We study progressive reading");
    await expect(reopenedAbstract.locator(".reader-translation-note.stale")).toHaveText("已过期");
    const reopenedBody = reopened.locator(`[data-sentence-id="${ids.bodySentence}"]`);
    await expect(reopenedBody).toHaveAttribute("data-translation-status", "gap");
    await expect(reopenedBody).toContainText("Translations appear unit by unit");
    const reopenedReady = reopened
      .locator("[data-sentence-id]")
      .filter({ hasText: "译文：This paragraph is still queued." });
    await expect(reopenedReady).toHaveAttribute("data-translation-status", "ready");
    await expect(readerPanel().locator(".reader-translation-status")).toContainText("个单元暂为缺口", {
      timeout: 30000,
    });
    await waitTranslationIdle(created.root, current);
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("R3 close 翻译准备期关工程，重开不自动发送", async () => {
  const { created, revision } = await englishProject("准备中关工程");
  const root = created.root;
  const { server } = controlledServer({});
  let posts = 0;
  server.on("request", (request) => {
    if (request.method === "POST") posts++;
  });
  try {
    await configureModel(await startServer(server));
    const sample = await page.evaluate(
      async ({ root, operationId, revisionId }) => {
        await window.desktop.invoke({ type: "open", root });
        const status = () => window.desktop.query({ type: "coreTaskStatus", operationId });
        const run = window.desktop
          .invoke({ type: "coreTranslationStart", root, language: "zh", operationId, expectedBaseRevision: revisionId })
          .then(
            () => true,
            () => false,
          );
        const accepted = status();
        const start = performance.now();
        await window.desktop.invoke({ type: "closeProject", root });
        const closeMs = performance.now() - start;
        const final = await status();
        const initial = await accepted;
        if (!final || !initial) throw new Error("关闭前后的任务状态必须可查。");
        const { phase } = final;
        return {
          closeMs,
          accepted: initial.phase,
          phase,
          startResolved: await run,
        };
      },
      { root, operationId: randomUUID(), revisionId: revision.revisionId },
    );
    const released = await withProjectWriteLock(root, async () => true, "operation").catch(() => false);
    const before = posts;
    await openFolder(root);
    await expect(page.locator(".full-reader")).toBeVisible();
    const read = await query<TranslationReadCommandResult>({
      type: "coreTranslationRead",
      root,
      language: "zh",
      revisionId: revision.revisionId,
    });
    console.log(
      "R3_CLOSE",
      JSON.stringify({ kind: "translation", ...sample, released, before, added: posts - before }),
    );
    expect(sample).toMatchObject({ accepted: "preparing", phase: "cancelled" });
    expect(released).toBe(true);
    expect(before).toBe(0);
    expect(posts).toBe(0);
    expect(read.running).toBe(false);
    expect(read.units).toEqual([]);
  } finally {
    await stopServer(server);
  }
});

for (const stage of ["preparing", "running"] as const) {
  test(`translation R3 任务停止 ${stage}：按操作身份核对落定与模型请求`, async () => {
    const { created, ids, revision } = await englishProject("任务停止", { extraParagraph: true });
    const operationId = randomUUID();
    const target = { root: created.root, language: "zh" as const };
    const read = () =>
      query<TranslationReadCommandResult>({ type: "coreTranslationRead", ...target, revisionId: revision.revisionId });
    const hold = Promise.withResolvers<void>();
    const { server, calls, metaCalls } = controlledServer({
      holdUnit: stage === "running" ? new Map([[ids.body, hold.promise]]) : new Map(),
    });
    const count = () => calls.length + metaCalls.length;
    try {
      await configureModel(await startServer(server));
      const task = await page.evaluateHandle(
        ({ target, operationId, revisionId, stage }) => {
          const status = () => window.desktop.query({ type: "coreTaskStatus", operationId });
          const sent = performance.now();
          const started = window.desktop.invoke({
            type: "coreTranslationStart",
            ...target,
            expectedBaseRevision: revisionId,
            operationId,
          });
          const accepted = status().then((state) => ({ phase: state?.phase, elapsed: performance.now() - sent }));
          async function stop() {
            const stopping = performance.now();
            await Promise.all([started, window.desktop.invoke({ type: "coreTranslationStop", ...target })]);
            const settledMs = performance.now() - stopping;
            return { accepted: await accepted, settledMs, terminal: await status() };
          }
          const immediate = stage === "preparing" ? stop() : null;
          return { finish: () => immediate ?? stop() };
        },
        { target, operationId, revisionId: revision.revisionId, stage },
      );
      if (stage === "running") {
        await expect.poll(() => calls.includes(ids.body)).toBe(true);
        await expect
          .poll(async () => (await read()).units.find((unit) => unit.unitId === ids.abstract)?.sentences[0].status)
          .toBe("ready");
      }
      const before = stage === "running" ? count() : 0;
      const sample = await task.evaluate((state) => state.finish());
      await task.dispose();
      hold.resolve();
      const projection = await read();
      const added = count() - before;
      console.log("R3_STOP", JSON.stringify({ stage, operationId, ...sample, before, added }));
      expect(projection.running).toBe(false);
      expect(["preparing", "running"]).toContain(sample.accepted.phase);
      expect(sample.terminal).toMatchObject({ operationId, phase: "cancelled" });
      expect(added).toBe(0);
      if (stage === "running") {
        expect(calls).toEqual([ids.abstract, ids.body]);
        expect(projection.units.find((unit) => unit.unitId === ids.abstract)?.sentences[0]).toMatchObject({
          status: "ready",
          content: [{ kind: "text", text: "译文：We study progressive reading of scientific papers." }],
        });
        expect(projection.units.map((unit) => unit.unitId)).toEqual([ids.abstract]);
      }
    } finally {
      hold.resolve();
      await stopServer(server);
    }
  });
}

test("translation 用户停止：未发送批次取消，合法完成项保留，同指纹不再自动请求", async () => {
  const { created, ids, revision } = await englishProject("停止工程");
  const abstractHold = Promise.withResolvers<void>();
  const bodyHold = Promise.withResolvers<void>();
  const { server, calls } = controlledServer({
    holdUnit: new Map([
      [ids.abstract, abstractHold.promise],
      [ids.body, bodyHold.promise],
    ]),
  });
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    const bodySentence = reader.locator(`[data-sentence-id="${ids.bodySentence}"]`);
    await expect(reader.locator(".reader-translation-status")).toContainText("可能产生模型费用");

    // 放行 abstract 使其合法完成；body 仍在途时停止。
    abstractHold.resolve();
    await expect(abstractSentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await reader.getByRole("button", { name: "停止翻译" }).click();
    await expect(reader.locator(".reader-translation-status")).toContainText("已停止翻译", { timeout: 30000 });
    // 合法完成项保留；body 未发送/被取消，保持 gap 原文。
    await expect(abstractSentence).toContainText("译文：We study progressive reading");
    await expect(bodySentence).toHaveAttribute("data-translation-status", "gap");
    const afterStop = calls.length;

    // 停止后切回再切中文：同指纹不再自动请求。
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(abstractSentence).toContainText("译文：We study progressive reading", { timeout: 30000 });
    // 等主进程任务真正落定（running=false），避免显式补译被 busy-skip。
    await waitTranslationIdle(created.root, revision.revisionId);
    expect(calls.length).toBe(afterStop);

    // 手动补译缺口仍可显式发起。
    bodyHold.resolve();
    await reader.getByRole("button", { name: /补译缺口/ }).click();
    await expect(bodySentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    expect(calls.length).toBeGreaterThan(afterStop);
  } finally {
    abstractHold.resolve();
    bodyHold.resolve();
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 语言视图显示标题与 raw 文本投影；标题修正后仅标题 stale", async () => {
  const { created, ids, tree, revision, source } = await englishProject("标题视图工程");
  const { server, calls, metaCalls } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(reader.locator(`[data-sentence-id="${ids.bodySentence}"]`)).toHaveAttribute(
      "data-translation-status",
      "ready",
      { timeout: 30000 },
    );
    // 论文标题、section 标题与 raw 文本投影进入语言视图。
    await expect(reader.locator("[data-paper-title]")).toContainText("译文：Progressive Reading");
    await expect(reader.locator(`[data-section-id="${ids.section}"]`)).toContainText("译文：1 Introduction");
    const rawTranslation = reader.locator(`[data-block-id="${ids.rawBlock}"] .reader-raw-translation`);
    await expect(rawTranslation).toHaveAttribute("data-raw-translation-status", "ready");
    await expect(rawTranslation).toContainText("译文：Quoted source line.");
    await expect(rawTranslation).toContainText("raw 仅文本投影");
    expect(metaCalls).toHaveLength(1);

    // 标题修正发布新 current：仅标题 stale，正文句与 raw 不受影响。
    const changed: DocumentTree = {
      ...tree,
      sections: {
        ...tree.sections,
        [ids.section]: { ...tree.sections[ids.section], title: "1 Introduction and Motivation" },
      },
    };
    const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
    await page.evaluate(
      ({ root, baseRevision, sourceSnapshotId, files }) =>
        window.desktop.invoke<ProjectRevisionRecord>({
          type: "coreCommit",
          root,
          baseRevision,
          sourceSnapshotId,
          files,
        }),
      {
        root: created.root,
        baseRevision: revision.revisionId,
        sourceSnapshotId: source.sourceSnapshotId,
        files: {
          "document.json": json(changed),
          "source-base.json": json(changed),
          "tombstones.json": json([]),
          "changeset.json": json({ baseRevision: revision.revisionId }),
        },
      },
    );
    const sectionHeading = reader.locator(`[data-section-id="${ids.section}"]`);
    await expect(sectionHeading.locator(".reader-translation-note.stale")).toHaveText("已过期", { timeout: 15000 });
    await expect(sectionHeading).toContainText("译文：1 Introduction");
    await expect(reader.locator(`[data-sentence-id="${ids.bodySentence}"]`)).toHaveAttribute(
      "data-translation-status",
      "ready",
    );
    await expect(rawTranslation).toHaveAttribute("data-raw-translation-status", "ready");

    // 显式更新过期译文：标题恢复 ready，正文不重发。
    const beforeUpdate = calls.length;
    const beforeMetaUpdate = metaCalls.length;
    await reader.getByRole("button", { name: /更新过期译文/ }).click();
    await expect(sectionHeading).toContainText("译文：1 Introduction and Motivation", { timeout: 30000 });
    await expect(sectionHeading.locator(".reader-translation-note.stale")).toHaveCount(0);
    expect(calls.length).toBe(beforeUpdate);
    expect(metaCalls.length).toBe(beforeMetaUpdate + 1);
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 全文重译单独确认：取消零请求，确认后逐单元原子替换 ready", async () => {
  const { created, ids, revision } = await englishProject("全文重译工程");
  const { server, calls, metaCalls } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const abstractSentence = reader.locator(`[data-sentence-id="${ids.abstractSentence}"]`);
    const bodySentence = reader.locator(`[data-sentence-id="${ids.bodySentence}"]`);
    await expect(bodySentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await expect(abstractSentence).toContainText("译文：We study progressive reading");
    await waitTranslationIdle(created.root, revision.revisionId);
    const callsAfterGenerate = calls.length;
    const metaAfterGenerate = metaCalls.length;
    const revisionBefore = await query<{ translationRevision: string | null }>({
      type: "coreTranslationRead",
      root: created.root,
      revisionId: revision.revisionId,
      language: "zh",
    });

    // 取消前先切到缓存未命中的新模型/端点：若取消误启动重译，请求必然可观察。
    const cancelProbe = controlledServer({ prefix: "取消探针：" });
    const cancelProbeEndpoint = await startServer(cancelProbe.server);
    try {
      await configureModel(cancelProbeEndpoint, "controlled-translate-cancel");
      await reader.getByRole("button", { name: "重译全文", exact: true }).click();
      const confirm = reader.getByRole("alertdialog", { name: "全文重译确认" });
      await expect(confirm).toContainText("可能产生较高模型费用");
      await confirm.getByRole("button", { name: "取消", exact: true }).click();
      await expect(confirm).toHaveCount(0);
      // unit 与 meta 均零请求，translationRevision 不变，译文不变。
      expect(cancelProbe.calls).toEqual([]);
      expect(cancelProbe.metaCalls).toEqual([]);
      expect(calls.length).toBe(callsAfterGenerate);
      expect(metaCalls.length).toBe(metaAfterGenerate);
      const revisionAfterCancel = await query<{ translationRevision: string | null }>({
        type: "coreTranslationRead",
        root: created.root,
        revisionId: revision.revisionId,
        language: "zh",
      });
      expect(revisionAfterCancel.translationRevision).toBe(revisionBefore.translationRevision);
      await expect(abstractSentence).toContainText("译文：We study progressive reading");
    } finally {
      await stopServer(cancelProbe.server).catch(() => undefined);
    }

    // 确认：切换到新模型（SPEC §8.4 改变模型场景）重译；缓存键含模型，真实重新请求。
    const retranslate = controlledServer({ prefix: "重译：" });
    const retranslateEndpoint = await startServer(retranslate.server);
    try {
      await configureModel(retranslateEndpoint, "controlled-translate-v2");
      await reader.getByRole("button", { name: "重译全文", exact: true }).click();
      await reader
        .getByRole("alertdialog", { name: "全文重译确认" })
        .getByRole("button", { name: "确认全文重译", exact: true })
        .click();
      await expect(abstractSentence).toContainText("重译：We study progressive reading", { timeout: 30000 });
      await expect(bodySentence).toContainText("重译：Translations appear unit by unit");
      await expect(reader.locator("[data-paper-title]")).toContainText("重译：Progressive Reading");
      await waitTranslationIdle(created.root, revision.revisionId);
      // 两个单元整单元重译（各一次请求），元数据一次覆盖标题/section/raw。
      expect(retranslate.calls.filter((unitId) => unitId === ids.abstract)).toHaveLength(1);
      expect(retranslate.calls.filter((unitId) => unitId === ids.body)).toHaveLength(1);
      expect(retranslate.metaCalls).toHaveLength(1);
      await expect(reader.locator(".reader-translation-status")).toContainText("全文重译完成");
    } finally {
      await stopServer(retranslate.server).catch(() => undefined);
    }
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 单元重译入口：只替换目标单元；失败单元保留旧 ready 不制造新 gap", async () => {
  const { created, ids, revision } = await englishProject("单元重译工程");
  const { server } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const abstractUnit = reader.locator(`[data-unit-id="${ids.abstract}"]`);
    const bodyUnit = reader.locator(`[data-unit-id="${ids.body}"]`);
    const bodySentence = reader.locator(`[data-sentence-id="${ids.bodySentence}"]`);
    await expect(bodySentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await waitTranslationIdle(created.root, revision.revisionId);
    // 语言视图逐单元提供重译入口；原文视图不提供。
    await expect(bodyUnit.getByRole("button", { name: /重译单元/ })).toBeVisible();
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await expect(bodyUnit.getByRole("button", { name: /重译单元/ })).toHaveCount(0);
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(bodySentence).toHaveAttribute("data-translation-status", "ready", { timeout: 30000 });
    await waitTranslationIdle(created.root, revision.revisionId);

    // 成功路径：切换新模型只重译 body 单元（缓存键含模型，真实请求），abstract 保留旧译文。
    const ok = controlledServer({ prefix: "重译：" });
    const okEndpoint = await startServer(ok.server);
    try {
      await configureTranslationModel(page, okEndpoint, "controlled-translate-v2", "第二翻译服务");
      await bodyUnit.getByRole("button", { name: /重译单元/ }).click();
      await expect(bodySentence).toContainText("重译：Translations appear unit by unit", { timeout: 30000 });
      await waitTranslationIdle(created.root, revision.revisionId);
      expect(ok.calls).toEqual([ids.body]);
      await expect(abstractUnit).toContainText("译文：We study progressive reading");
      await expect(reader.locator(".reader-translation-status")).toContainText("单元重译完成");
      await expect(bodySentence).toHaveAttribute(
        "title",
        /^译文来源 · 第二翻译服务 · controlled-translate-v2 · 服务标识 [0-9a-f]{10}$/,
      );
      await expect(abstractUnit.locator("[data-sentence-id]").first()).toHaveAttribute(
        "title",
        /^译文来源 · 受控翻译服务 · controlled-translate · 服务标识 [0-9a-f]{10}$/,
      );
      await reader.getByRole("button", { name: "查看译文来源" }).click();
      const details = page.getByRole("dialog", { name: "译文来源" });
      await expect(details.getByRole("searchbox", { name: "搜索译文来源" })).toBeFocused();
      const revised = details.getByRole("listitem").filter({ hasText: "重译：Translations appear" });
      await expect(revised).toContainText("第二翻译服务 · controlled-translate-v2");
      await expect(revised).toContainText("提示词 v3");
      await expect(details.getByRole("listitem").filter({ hasText: "译文：We study" })).toContainText(
        "受控翻译服务 · controlled-translate",
      );
      await expect(details.getByRole("listitem").filter({ hasText: "重译：Progressive Reading" })).toContainText(
        "第二翻译服务",
      );
      await details.getByRole("searchbox", { name: "搜索译文来源" }).fill("We study");
      await expect(details.getByRole("listitem")).toHaveCount(1);
      await expect(details.getByRole("listitem")).toContainText("受控翻译服务 · controlled-translate");
      await page.keyboard.press("Escape");
      await expect(details).toBeHidden();
      await expect(reader.getByRole("button", { name: "查看译文来源" })).toBeFocused();
    } finally {
      await stopServer(ok.server).catch(() => undefined);
    }

    // 失败路径：再换模型使请求真实发出；body 首轮＋补试均失败，旧 ready 保留，不制造新 gap。
    const failing = controlledServer({ prefix: "再译：", failUnit: ids.body });
    const failEndpoint = await startServer(failing.server);
    try {
      await configureModel(failEndpoint, "controlled-translate-v3");
      await bodyUnit.getByRole("button", { name: /重译单元/ }).click();
      await expect(reader.locator(".reader-translation-status")).toContainText("1 个单元重译失败，旧译文保留", {
        timeout: 30000,
      });
      await waitTranslationIdle(created.root, revision.revisionId);
      expect(failing.calls.filter((unitId) => unitId === ids.body)).toHaveLength(2);
      await expect(bodySentence).toHaveAttribute("data-translation-status", "ready");
      await expect(bodySentence).toContainText("重译：Translations appear unit by unit");
    } finally {
      await stopServer(failing.server).catch(() => undefined);
    }
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 在途任务期间的显式重译不被静默丢弃：busy 明确返回，落定后可完成", async () => {
  const { created, ids, revision, tree, source } = await englishProject("重译排队工程", { long: true });
  const { server } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(reader.locator(`[data-unit-id="${ids.body}"]`)).toContainText(
      "译文：Translations appear unit by unit",
      {
        timeout: 30000,
      },
    );
    await waitTranslationIdle(created.root, revision.revisionId);

    // 追加新句并发布新 current：再次生成只处理该 gap（挂起），制造确定的在途窗口。
    const added = randomUUID();
    const withAdded: DocumentTree = {
      ...tree,
      units: {
        ...tree.units,
        [ids.abstract]: { ...tree.units[ids.abstract], sentenceIds: [...tree.units[ids.abstract].sentenceIds, added] },
      },
      sentences: {
        ...tree.sentences,
        [added]: {
          id: added,
          unitId: ids.abstract,
          content: [{ kind: "text", text: "A newly added sentence awaits translation." }],
        },
      },
    };
    const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
    const second = await page.evaluate(
      ({ root, baseRevision, sourceSnapshotId, files }) =>
        window.desktop.invoke<ProjectRevisionRecord>({
          type: "coreCommit",
          root,
          baseRevision,
          sourceSnapshotId,
          files,
        }),
      {
        root: created.root,
        baseRevision: revision.revisionId,
        sourceSnapshotId: source.sourceSnapshotId,
        files: {
          "document.json": json(withAdded),
          "source-base.json": json(withAdded),
          "tombstones.json": json([]),
          "changeset.json": json({ baseRevision: revision.revisionId }),
        },
      },
    );
    const gapHold = Promise.withResolvers<void>();
    const held = controlledServer({
      prefix: "二次生成：",
      hold: gapHold.promise,
      holdUnit: new Map([[ids.abstract, gapHold.promise]]),
    });
    const heldEndpoint = await startServer(held.server);
    const queued = controlledServer({ prefix: "排队重译：" });
    const queuedEndpoint = await startServer(queued.server);
    try {
      await configureModel(heldEndpoint, "controlled-translate-second");
      await expect(reader).toHaveAttribute("data-revision-id", second.revisionId, { timeout: 30000 });
      // 直接经命令面启动挂起的 generate（不依赖 UI busy 渲染时序）。
      const generatePromise = invoke<{ status: string }>({
        type: "coreTranslationStart",
        root: created.root,
        language: "zh",
        expectedBaseRevision: second.revisionId,
      });
      await expect.poll(() => held.calls.length + held.metaCalls.length, { timeout: 30000 }).toBeGreaterThanOrEqual(1);
      // 在途期间发起两个单元重译：主进程以 busy 明确返回（不静默丢弃、不悬挂）。
      const busyA = await invoke<{ status: string; reason?: string }>({
        type: "coreTranslationRetranslate",
        root: created.root,
        language: "zh",
        scope: { kind: "unit", unitId: ids.abstract },
        expectedBaseRevision: second.revisionId,
      });
      const busyB = await invoke<{ status: string; reason?: string }>({
        type: "coreTranslationRetranslate",
        root: created.root,
        language: "zh",
        scope: { kind: "unit", unitId: ids.body },
        expectedBaseRevision: second.revisionId,
      });
      expect(busyA).toMatchObject({ status: "skipped", reason: "busy" });
      expect(busyB).toMatchObject({ status: "skipped", reason: "busy" });
      // 放行 generate 并落定。
      gapHold.resolve();
      await generatePromise;
      await waitTranslationIdle(created.root, second.revisionId);
      // 落定后显式重译可完成：两个单元都被整单元重译（renderer 排队动作即在此后执行）。
      await configureModel(queuedEndpoint, "controlled-translate-queue");
      const doneA = await invoke<{ status: string }>({
        type: "coreTranslationRetranslate",
        root: created.root,
        language: "zh",
        scope: { kind: "unit", unitId: ids.abstract },
        expectedBaseRevision: second.revisionId,
      });
      const doneB = await invoke<{ status: string }>({
        type: "coreTranslationRetranslate",
        root: created.root,
        language: "zh",
        scope: { kind: "unit", unitId: ids.body },
        expectedBaseRevision: second.revisionId,
      });
      expect(doneA).toMatchObject({ status: "finished" });
      expect(doneB).toMatchObject({ status: "finished" });
      expect(queued.calls).toEqual([ids.abstract, ids.body]);
      // 命令面确定性验证重译结果（renderer DOM 渐进刷新由其他用例覆盖，避免 CI 刷新时序抖动）。
      const afterRetranslate = await query<{
        units: Array<{
          unitId: string;
          sentences: Array<{ status: string; content: Array<{ kind: string; text?: string }> | null }>;
        }>;
      }>({ type: "coreTranslationRead", root: created.root, revisionId: second.revisionId, language: "zh" });
      const abstractProjection = afterRetranslate.units.find((unit) => unit.unitId === ids.abstract)!;
      const bodyProjection = afterRetranslate.units.find((unit) => unit.unitId === ids.body)!;
      expect(abstractProjection.sentences[0].content?.[0]).toMatchObject({
        kind: "text",
        text: "排队重译：We study progressive reading of scientific papers.",
      });
      expect(bodyProjection.sentences[0].content?.[0]).toMatchObject({
        kind: "text",
        text: "排队重译：Translations appear unit by unit while the task runs.",
      });
    } finally {
      gapHold.resolve();
      await stopServer(held.server).catch(() => undefined);
      await stopServer(queued.server).catch(() => undefined);
    }
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 全文重译确认期间正文推进：确认按新 current 复核，旧授权不跨 revision 收费", async () => {
  const { created, ids, revision, tree, source } = await englishProject("重译确认revision工程");
  const { server } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(reader.locator(`[data-sentence-id="${ids.bodySentence}"]`)).toHaveAttribute(
      "data-translation-status",
      "ready",
      { timeout: 30000 },
    );
    await waitTranslationIdle(created.root, revision.revisionId);

    // 打开全文重译确认框后发布新 current（正文句变化）。
    await reader.getByRole("button", { name: "重译全文", exact: true }).click();
    const confirm = reader.getByRole("alertdialog", { name: "全文重译确认" });
    await expect(confirm).toBeVisible();
    const changed: DocumentTree = {
      ...tree,
      sentences: {
        ...tree.sentences,
        [ids.bodySentence]: {
          ...tree.sentences[ids.bodySentence],
          content: [{ kind: "text", text: "Translations appear unit by unit while the task runs, now revised." }],
        },
      },
    };
    const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
    const second = await page.evaluate(
      ({ root, baseRevision, sourceSnapshotId, files }) =>
        window.desktop.invoke<ProjectRevisionRecord>({
          type: "coreCommit",
          root,
          baseRevision,
          sourceSnapshotId,
          files,
        }),
      {
        root: created.root,
        baseRevision: revision.revisionId,
        sourceSnapshotId: source.sourceSnapshotId,
        files: {
          "document.json": json(changed),
          "source-base.json": json(changed),
          "tombstones.json": json([]),
          "changeset.json": json({ baseRevision: revision.revisionId }),
        },
      },
    );
    // 核心契约（命令面确定性）：旧 expectedBaseRevision 的重译被主进程复核拒绝，零请求，
    // 旧授权不跨 revision 收费。确认框随 revision 推进关闭由 renderer 身份守卫承担（DOM 刷新时序见其他用例）。
    const probe = controlledServer({ prefix: "越权探针：" });
    const probeEndpoint = await startServer(probe.server);
    try {
      await configureModel(probeEndpoint, "controlled-translate-stale");
      const stale = await invoke<{ status: string; reason?: string }>({
        type: "coreTranslationRetranslate",
        root: created.root,
        language: "zh",
        scope: { kind: "full" },
        expectedBaseRevision: revision.revisionId,
      });
      expect(stale).toMatchObject({ status: "skipped", reason: "revision-changed" });
      expect(probe.calls).toEqual([]);
      expect(probe.metaCalls).toEqual([]);
      // 按新 current 重新发起可正常重译（命令面），译文按新原文整单元替换。
      const fresh = await invoke<{ status: string }>({
        type: "coreTranslationRetranslate",
        root: created.root,
        language: "zh",
        scope: { kind: "full" },
        expectedBaseRevision: second.revisionId,
      });
      expect(fresh).toMatchObject({ status: "finished" });
      await waitTranslationIdle(created.root, second.revisionId);
      const afterFresh = await query<{
        units: Array<{ unitId: string; sentences: Array<{ content: Array<{ kind: string; text?: string }> | null }> }>;
      }>({ type: "coreTranslationRead", root: created.root, revisionId: second.revisionId, language: "zh" });
      const bodyProjection = afterFresh.units.find((unit) => unit.unitId === ids.body)!;
      expect(bodyProjection.sentences[0].content?.[0]).toMatchObject({
        kind: "text",
        text: "越权探针：Translations appear unit by unit while the task runs, now revised.",
      });
    } finally {
      await stopServer(probe.server).catch(() => undefined);
    }
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

test("translation 表格单元与表标题提供重译入口：单元级替换不影响其他单元", async () => {
  const created = await invoke<ProjectCoreSnapshot>({ type: "coreCreate", parent: sandbox, name: "表格重译工程" });
  const paperId = created.manifest.paper.id;
  const ids = {
    section: randomUUID(),
    body: randomUUID(),
    bodySentence: randomUUID(),
    caption: randomUUID(),
    captionSentence: randomUUID(),
    cell: randomUUID(),
    cellSentence: randomUUID(),
  };
  const tree: DocumentTree = {
    documentFormatVersion: 1,
    paperId,
    sections: {
      [ids.section]: {
        id: ids.section,
        parentSectionId: null,
        title: "1 Results",
        childSectionIds: [],
        unitIds: [ids.body, ids.caption, ids.cell],
      },
    },
    units: {
      [ids.body]: { id: ids.body, sectionId: ids.section, kind: "paragraph", sentenceIds: [ids.bodySentence] },
      [ids.caption]: { id: ids.caption, sectionId: ids.section, kind: "caption", sentenceIds: [ids.captionSentence] },
      [ids.cell]: { id: ids.cell, sectionId: ids.section, kind: "table-cell", sentenceIds: [ids.cellSentence] },
    },
    sentences: {
      [ids.bodySentence]: {
        id: ids.bodySentence,
        unitId: ids.body,
        content: [{ kind: "text", text: "The results are summarized below." }],
      },
      [ids.captionSentence]: {
        id: ids.captionSentence,
        unitId: ids.caption,
        content: [{ kind: "text", text: "Table 1: measured accuracy." }],
      },
      [ids.cellSentence]: {
        id: ids.cellSentence,
        unitId: ids.cell,
        content: [{ kind: "text", text: "0.98" }],
      },
    },
    atoms: {},
    blocks: [
      { id: randomUUID(), sectionId: ids.section, kind: "unit", unitId: ids.body },
      {
        id: randomUUID(),
        sectionId: ids.section,
        kind: "table",
        captionUnitId: ids.caption,
        rows: [[{ unitId: ids.cell, rowSpan: 1, columnSpan: 1 }]],
      },
    ],
  };
  const source = await page.evaluate(
    ({ root }) =>
      window.desktop.invoke<SourceSnapshotRecord>({
        type: "corePublishSource",
        root,
        files: { "document.html": new TextEncoder().encode("<html>paper</html>") },
        metadata: { kind: "arxiv", canonicalId: "2401.00009v1", title: "Table Retranslation" },
      }),
    { root: created.root },
  );
  const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
  const revision = await page.evaluate(
    ({ root, sourceSnapshotId, files }) =>
      window.desktop.invoke<ProjectRevisionRecord>({
        type: "coreCommit",
        root,
        baseRevision: null,
        sourceSnapshotId,
        files,
      }),
    {
      root: created.root,
      sourceSnapshotId: source.sourceSnapshotId,
      files: {
        "document.json": json(tree),
        "source-base.json": json(tree),
        "tombstones.json": json([]),
        "changeset.json": json({ baseRevision: null }),
      },
    },
  );
  const { server } = controlledServer({});
  const endpoint = await startServer(server);
  try {
    await configureModel(endpoint);
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader).toBeVisible();
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    const cellUnit = reader.locator(`[data-unit-id="${ids.cell}"]`);
    const captionUnit = reader.locator(`[data-unit-id="${ids.caption}"]`);
    const bodyUnit = reader.locator(`[data-unit-id="${ids.body}"]`);
    await expect(cellUnit).toContainText("译文：0.98", { timeout: 30000 });
    await waitTranslationIdle(created.root, revision.revisionId);
    // 表格单元与表标题都有重译入口。
    await expect(cellUnit.getByRole("button", { name: /重译单元/ })).toBeVisible();
    await expect(captionUnit.getByRole("button", { name: /重译单元/ })).toBeVisible();

    const ok = controlledServer({ prefix: "重译：" });
    const okEndpoint = await startServer(ok.server);
    try {
      await configureModel(okEndpoint, "controlled-translate-v2");
      await cellUnit.getByRole("button", { name: /重译单元/ }).click();
      await expect(cellUnit).toContainText("重译：0.98", { timeout: 30000 });
      await waitTranslationIdle(created.root, revision.revisionId);
      expect(ok.calls).toEqual([ids.cell]);
      // 表标题与正文单元不受影响。
      await expect(captionUnit).toContainText("译文：Table 1: measured accuracy.");
      await expect(bodyUnit).toContainText("译文：The results are summarized below.");
    } finally {
      await stopServer(ok.server).catch(() => undefined);
    }
  } finally {
    await stopServer(server).catch(() => undefined);
  }
});

async function observeTranslationCommands(failStart = false) {
  return desktop.evaluateHandle(({ ipcMain }, fail) => {
    if (!("_invokeHandlers" in ipcMain) || !(ipcMain._invokeHandlers instanceof Map))
      throw new Error("Electron 未暴露 IPC 处理表");
    const handlers = ipcMain._invokeHandlers;
    const original = handlers.get("project:command");
    if (typeof original !== "function") throw new Error("工程命令未注册");
    const commands: string[] = [];
    handlers.set("project:command", async (event: Electron.IpcMainInvokeEvent, command: ProjectCommand) => {
      if (command.type === "coreTranslationStart" || command.type === "coreTranslationStop") {
        commands.push(command.type);
        if (fail && command.type === "coreTranslationStart") throw new Error("受控启动失败");
      }
      return original(event, command);
    });
    return commands;
  }, failStart);
}

async function expectTranslationPublished(
  root: string,
  revisionId: string,
  scenario: string,
  requests: { calls: string[]; metaCalls: string[] },
) {
  const reader = page.locator(".full-reader");
  await expect(reader.getByRole("button", { name: "停止翻译" })).toHaveCount(0);
  await expect(reader.getByRole("button", { name: /补译缺口/ })).toHaveCount(0);
  await expect(reader.locator('[data-translation-status="ready"]')).toHaveCount(2);
  await expect(reader).not.toContainText("正在生成");
  const disk = await readTranslationProjection(root, revisionId, "zh");
  const runtime = await query<TranslationReadCommandResult>({
    type: "coreTranslationRead",
    root,
    revisionId,
    language: "zh",
  });
  expect(runtime.running).toBe(false);
  expect(disk.task).toMatchObject({ status: "finished", gaps: [] });
  expect(disk.units.flatMap((unit) => unit.sentences.map((sentence) => sentence.status))).toEqual(["ready", "ready"]);
  expect(runtime.translationRevision).toBe(disk.translationRevision);
  console.log(
    "translation-replay",
    JSON.stringify({
      scenario,
      units: requests.calls.length,
      meta: requests.metaCalls.length,
      disk: disk.task,
      running: runtime.running,
      ready: await reader.locator('[data-translation-status="ready"]').count(),
    }),
  );
}

async function checkLanguageSwitch(refresh: boolean | "focus") {
  const { created, ids, revision } = await englishProject("切换语言");
  const { server, calls, metaCalls } = controlledServer({});
  try {
    await configureModel(await startServer(server));
    await openFolder(created.root);
    const reader = page.locator(".full-reader");
    await expect(reader.locator(`[data-unit-id="${ids.abstract}"]`)).toContainText("We study progressive reading");
    const chinese = readerPanel().getByRole("button", { name: "中文", exact: true });
    const commands = await observeTranslationCommands();
    if (refresh) {
      const gate = await desktop.evaluateHandle(({ ipcMain }) => {
        type Handler = (event: Electron.IpcMainInvokeEvent, request: ProjectQuery) => Promise<unknown>;
        const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers;
        const original = handlers.get("project:query")!;
        const releaseFirstRead = Promise.withResolvers<void>();
        const state = {
          reading: false,
          refreshed: false,
          release() {
            handlers.set("project:query", original);
            releaseFirstRead.resolve();
          },
        };
        handlers.set("project:query", async (event, request) => {
          if (request.type === "coreTranslationRead" && !state.reading) {
            state.reading = true;
            const [response] = await Promise.all([original(event, request), releaseFirstRead.promise]);
            return response;
          }
          const response = await original(event, request);
          if (request.type === "refresh" && state.reading) state.refreshed = true;
          return response;
        });
        return state;
      });
      try {
        await chinese.click();
        await expect.poll(() => gate.evaluate((state) => state.reading)).toBe(true);
        await expect(reader.locator(".reader-translation-status")).toContainText("正在读取译文");
        const refreshButton = page.getByRole("button", { name: "刷新工程", exact: true });
        if (refresh === "focus") await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        else await refreshButton.click();
        await expect.poll(() => gate.evaluate((state) => state.refreshed)).toBe(true);
        await expect(refreshButton).toBeEnabled();
        await expect(reader).toHaveAttribute("data-revision-id", revision.revisionId);
      } finally {
        await gate.evaluate((state) => state.release());
        await gate.dispose();
      }
    } else {
      await chinese.click();
    }
    await expect(reader).toHaveAttribute("data-language-view", "zh");
    await expect.poll(() => ({ units: calls.length, meta: metaCalls.length })).toEqual({ units: 2, meta: 1 });
    await waitTranslationIdle(created.root, revision.revisionId);
    await expect(reader.locator(`[data-unit-id="${ids.body}"]`)).toContainText(
      "译文：Translations appear unit by unit",
    );
    await expect(reader).not.toContainText("正在读取译文");
    await expect(reader).not.toContainText("正在生成");
    await expectTranslationPublished(created.root, revision.revisionId, `生成状态-${refresh}`, { calls, metaCalls });
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await chinese.click();
    await expect(reader.locator(`[data-unit-id="${ids.abstract}"]`)).toContainText(
      "译文：We study progressive reading",
    );
    await expect(chinese).toBeEnabled();
    expect(await commands.jsonValue()).toEqual(["coreTranslationStart"]);
    expect([...calls].sort()).toEqual([ids.abstract, ids.body].sort());
    expect(metaCalls).toHaveLength(1);
  } finally {
    await stopServer(server);
  }
}

test("R0 control 无刷新切换中文", async () => checkLanguageSwitch(false));
test("R0 audit 工程刷新与切换中文重叠", async () => checkLanguageSwitch(true));
test("translation 焦点刷新与切换中文重叠，缓存回切不再启动", async () => checkLanguageSwitch("focus"));

test("双开正文同时切换中文只启动一次翻译，保留各自的语言和位置", { tag: "@good" }, async () => {
  const { created, ids, revision } = await englishProject("双开翻译", { long: true });
  const { server, calls, metaCalls } = controlledServer({});
  try {
    await configureModel(await startServer(server));
    await page.setViewportSize({ width: 1560, height: 720 });
    await openFolder(created.root);
    const left = page.getByRole("region", { name: "左侧窗格" });
    const right = page.getByRole("region", { name: "右侧窗格" });
    await left.getByRole("button", { name: "更多操作" }).click();
    await page.getByRole("menuitem", { name: "在新视图中打开" }).click();
    await expect(right.getByRole("main")).toBeFocused();
    const commands = await observeTranslationCommands();
    const gate = await desktop.evaluateHandle(({ ipcMain }) => {
      type Handler = (event: Electron.IpcMainInvokeEvent, command: ProjectCommand) => Promise<unknown>;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers;
      const original = handlers.get("project:command")!;
      const started = Promise.withResolvers<void>();
      handlers.set("project:command", async (event, command) => {
        if (command.type === "coreTranslationStart") await started.promise;
        return original(event, command);
      });
      return () => {
        handlers.set("project:command", original);
        started.resolve();
      };
    });
    try {
      for (const pane of [right, left]) {
        await pane.getByRole("button", { name: "中文", exact: true }).click();
        await expect(pane.getByText(/正在生成中文译文/)).toBeVisible();
      }
    } finally {
      await gate.evaluate((release) => release());
      await gate.dispose();
    }
    for (const pane of [left, right])
      await expect(pane.locator(`[data-unit-id="${ids.body}"]`)).toContainText("译文：Translations appear", {
        timeout: 30000,
      });
    await waitTranslationIdle(created.root, revision.revisionId);
    await left.getByRole("button", { name: "原文", exact: true }).click();
    const original = left.locator(`[data-unit-id="${ids.abstract}"]`);
    const translated = right.locator(`[data-unit-id="${ids.abstract}"]`);
    await expect(original).not.toContainText("译文：");
    await expect(translated).toContainText("译文：We study progressive reading");
    const leftMain = left.getByRole("main");
    const rightMain = right.getByRole("main");
    await leftMain.evaluate((el) => (el.scrollTop = 314));
    await rightMain.evaluate((el) => (el.scrollTop = 652));
    await rightMain.focus();
    await page.getByRole("button", { name: "笔记", exact: true }).click();
    await right.getByRole("tab", { name: "原始论文" }).click();
    await expect(translated).toContainText("译文：We study progressive reading");
    await expect(rightMain).toHaveJSProperty("scrollTop", 652);
    await expect(leftMain).toHaveJSProperty("scrollTop", 314);
    await right.getByRole("button", { name: "原文", exact: true }).click();
    await right.getByRole("button", { name: "中文", exact: true }).click();
    await expect(translated).toContainText("译文：We study progressive reading");
    await left.getByRole("button", { name: "关闭 原始论文" }).click();
    await expect(right).toHaveCount(0);
    await expect(page.locator(`[data-unit-id="${ids.abstract}"]`)).toContainText("译文：We study progressive reading");
    expect(await commands.jsonValue()).toEqual(["coreTranslationStart"]);
    expect([...calls].sort()).toEqual([ids.abstract, ids.body].sort());
    expect(metaCalls).toHaveLength(1);
  } finally {
    await stopServer(server);
  }
});

test("translation 启动失败显示原因并结束等待", async () => {
  const { created } = await englishProject("启动失败");
  await openFolder(created.root);
  const reader = page.locator(".full-reader");
  const commands = await observeTranslationCommands(true);
  const chinese = readerPanel().getByRole("button", { name: "中文", exact: true });
  await chinese.click();
  await expect(reader.locator(".reader-translation-status")).toContainText("受控启动失败");
  await expect(chinese).toBeEnabled();
  await expect(reader.getByRole("button", { name: "停止翻译" })).toHaveCount(0);
  expect(await commands.jsonValue()).toEqual(["coreTranslationStart"]);
  await page.getByRole("button", { name: "所有工程" }).click();
  await openFolder(created.root);
  await expect(reader).toHaveAttribute("data-language-view", "zh");
  await expect(reader.getByRole("button", { name: /补译缺口/ })).toBeEnabled();
  expect(await commands.jsonValue()).toEqual(["coreTranslationStart"]);
  await chinese.click();
  await expect(reader.locator(".reader-translation-status")).toContainText("受控启动失败");
  expect(await commands.jsonValue()).toEqual(["coreTranslationStart", "coreTranslationStart"]);
});

test("translation 在途切换不停止，回到运行中的语言不重复启动", async () => {
  const { created, ids, revision } = await englishProject("在途互切");
  const hold = Promise.withResolvers<void>();
  const { server, calls, metaCalls } = controlledServer({ holdUnit: new Map([[ids.body, hold.promise]]) });
  try {
    await configureModel(await startServer(server));
    await openFolder(created.root);
    const commands = await observeTranslationCommands();
    const reader = page.locator(".full-reader");
    const chinese = readerPanel().getByRole("button", { name: "中文", exact: true });
    const english = readerPanel().getByRole("button", { name: "English", exact: true });
    await chinese.click();
    await expect.poll(() => calls.includes(ids.body)).toBe(true);
    await english.click();
    await expect(reader.locator(".reader-translation-status")).toContainText("目标语言与原文相同");
    await chinese.click();
    await expect(reader.getByRole("button", { name: "停止翻译" })).toBeVisible();
    await expect(reader).not.toContainText("正在读取译文");
    await english.click();
    await expect(reader).toHaveAttribute("data-language-view", "en");
    hold.resolve();
    await waitTranslationIdle(created.root, revision.revisionId);
    const first = reader.locator(`[data-unit-id="${ids.abstract}"]`);
    await expect(first).not.toContainText("译文：");
    await expect(reader.locator(".reader-translation-status")).toContainText("目标语言与原文相同");
    await chinese.click();
    await expect(first).toContainText("译文：We study progressive reading");
    await expect(chinese).toBeEnabled();
    expect(await commands.jsonValue()).toEqual(["coreTranslationStart"]);
    expect([...calls].sort()).toEqual([ids.abstract, ids.body].sort());
    expect(metaCalls).toHaveLength(1);
  } finally {
    hold.resolve();
    await stopServer(server);
  }
});

test("translation 回切后最后一个单元失败，没有新译文也能结束等待", async () => {
  const { created, ids, revision } = await englishProject("回切后任务落定");
  const body = Promise.withResolvers<void>();
  const options: { holdUnit: Map<string, Promise<void>>; failUnit?: string } = {
    holdUnit: new Map([[ids.body, body.promise]]),
    failUnit: ids.body,
  };
  const { server, calls, metaCalls } = controlledServer(options);
  try {
    await configureModel(await startServer(server));
    await openFolder(created.root);
    const commands = await observeTranslationCommands();
    const reader = page.locator(".full-reader");
    const chinese = readerPanel().getByRole("button", { name: "中文", exact: true });
    const first = reader.locator(`[data-unit-id="${ids.abstract}"]`);
    await chinese.click();
    await expect(first).toContainText("译文：We study progressive reading");
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await chinese.click();
    await expect(first).toContainText("译文：We study progressive reading");
    await expect(reader.getByRole("button", { name: "停止翻译" })).toBeVisible();
    body.resolve();
    await waitTranslationIdle(created.root, revision.revisionId);
    await expect(reader.getByRole("button", { name: /补译缺口/ })).toBeEnabled();
    await expect(reader.getByRole("button", { name: "停止翻译" })).toHaveCount(0);
    await expect(reader).not.toContainText("正在生成");
    expect(await commands.jsonValue()).toEqual(["coreTranslationStart"]);
    expect(calls.filter((id) => id === ids.body)).toHaveLength(2);
    const failed = await readTranslationProjection(created.root, revision.revisionId, "zh");
    expect(failed.task).toMatchObject({ status: "finished", gaps: [{ unitId: ids.body }] });
    delete options.failUnit;
    const repair = Promise.withResolvers<void>();
    options.holdUnit.set(ids.body, repair.promise);
    try {
      await reader.getByRole("button", { name: /补译缺口/ }).click();
      await expect.poll(() => calls.filter((id) => id === ids.body).length).toBe(3);
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(reader.getByRole("button", { name: "停止翻译" })).toBeVisible();
    } finally {
      repair.resolve();
    }
    await expect(reader.locator(`[data-sentence-id="${ids.bodySentence}"]`)).toContainText("译文：Translations");
    await expectTranslationPublished(created.root, revision.revisionId, "最后一个缺口手动补译", { calls, metaCalls });
    expect(calls.filter((id) => id === ids.body)).toHaveLength(3);
    expect(calls.filter((id) => id === ids.abstract)).toHaveLength(1);
    expect(metaCalls).toHaveLength(1);
  } finally {
    body.resolve();
    await stopServer(server);
  }
});

test("R7 丢失会话快照时恢复在途回复，重复与迟到通知不覆盖终态", async () => {
  const {
    created: { root },
  } = await englishProject("恢复对话");
  const hold = Promise.withResolvers<void>();
  const { server, chatModels } = controlledServer({ chatHold: hold.promise });
  try {
    await configureModel(await startServer(server));
    await openFolder(root);
    const composer = page.getByLabel("Agent 消息");
    await composer.fill("恢复测试");
    const replay = await desktop.evaluateHandle(({ BrowserWindow }) => {
      const web = BrowserWindow.getAllWindows()[0].webContents;
      const send = web.send.bind(web);
      const held: ChatUpdate[] = [];
      web.send = (channel, ...args) => {
        if (channel === "agent:changed") {
          const update = args[0] as ChatUpdate;
          if (update.busy) {
            held.push(update);
            if ("messages" in update) return;
            send(channel, update);
          }
        }
        send(channel, ...args);
      };
      return () => {
        for (const event of held.toReversed()) send("agent:changed", event);
        return held.filter((event) => "messages" in event).length;
      };
    });
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
    const messages = page.locator(".chat-message .message-text");
    await expect(messages).toHaveText(["恢复测试", "并发回复1"]);
    hold.resolve();
    await expect(messages).toHaveText(["恢复测试", "并发回复1已完成"]);
    await expect(page.getByRole("button", { name: "停止回复" })).toHaveCount(0);
    expect(await replay.evaluate((fn) => fn())).toBeGreaterThan(0);
    await composer.fill("恢复后仍可输入");
    await expect(messages).toHaveText(["恢复测试", "并发回复1已完成"]);
    await expect(page.getByRole("button", { name: "发送消息", exact: true })).toBeEnabled();
    expect(chatModels).toEqual(["controlled-translate"]);
  } finally {
    hold.resolve();
    await stopServer(server);
  }
});

test("R7 长对话输出期间阅读与输入，停止后重开保留完整片段", async () => {
  const {
    created: { root },
    ids,
  } = await englishProject("长对话", { long: true });
  const history = "Previously discussed reading evidence. ".repeat(800);
  const pieces = Array.from({ length: 120 }, (_, i) => "段落" + i + " " + "Paper evidence ".repeat(8) + "\n\n");
  const resume = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  let requests = 0;
  const server = createServer(async (request, response) => {
    request.resume();
    const round = ++requests;
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (content: string | null) =>
      response.write(
        "data: " +
          JSON.stringify({
            id: "long",
            object: "chat.completion.chunk",
            model: "controlled-translate",
            choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: content ? null : "stop" }],
          }) +
          "\n\n",
      );
    if (round === 1) send(history);
    else {
      for (const [index, piece] of pieces.entries()) {
        if (index === 70) await resume.promise;
        if (response.destroyed) return;
        send(piece);
        await delay(16);
      }
      await finish.promise;
    }
    send(null);
    response.end("data: [DONE]\n\n");
  });
  try {
    await configureModel(await startServer(server));
    await openFolder(root);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const composer = page.getByLabel("Agent 消息");
    const stop = button("停止回复");
    const cdp = await page.context().newCDPSession(page);
    const heap = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      return (await cdp.send("Runtime.getHeapUsage")).usedSize;
    };
    await expect(composer).toBeVisible();
    const before = await heap();
    const meters = await page.evaluateHandle(() => {
      const rounds = [0, 0];
      let round = 0;
      const encoder = new TextEncoder();
      const unsubscribe = window.desktop.watchAgent((event) => {
        rounds[round] += encoder.encode(JSON.stringify(event)).length;
      });
      return { rounds, next: () => round++, unsubscribe };
    });
    await composer.fill("历史问题");
    await button("发送消息").click();
    await expect(page.locator(".message-text").last()).toHaveText(history);
    await expect(stop).toHaveCount(0);
    await meters.evaluate((m) => m.next());
    const id = await page.getByLabel("会话", { exact: true }).inputValue();
    const mutations = await page.evaluateHandle(() => {
      const counts = { history: 0, live: 0 };
      const old = document.querySelector(".assistant .message-text")!;
      const observer = new MutationObserver((records) => {
        for (const r of records) {
          if (r.target === old) counts.history++;
          else if (r.target instanceof Element && r.target.matches(".assistant .message-text")) counts.live++;
        }
      });
      observer.observe(document.querySelector(".chat")!, { subtree: true, childList: true });
      return { counts, stop: () => observer.disconnect() };
    });
    await composer.fill("继续讨论");
    await button("发送消息").click();
    const last = page.locator(".message-text").last();
    await expect(last).toContainText("段落0 ");
    const reader = page.locator(".main");
    const top = await reader.evaluate((el) => {
      el.scrollTop = 150;
      return el.scrollTop;
    });
    expect(top).toBeGreaterThan(0);
    const timings: number[] = [];
    await composer.focus();
    for (let i = 0; i < 20; i++) {
      const start = performance.now();
      await page.keyboard.insertText("字");
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      timings.push(performance.now() - start);
    }
    await expect(composer).toHaveValue("字".repeat(20));
    const selected = await page
      .locator(`[data-sentence-id="${ids.abstractSentence}"]`)
      .first()
      .evaluate((el) => {
        const selection = getSelection()!;
        selection.selectAllChildren(el);
        return selection.toString();
      });
    expect(selected).toContain("We study");
    await expect(last).toContainText("段落69 ");
    await page.locator(".chat").hover();
    await page.mouse.wheel(0, -100000);
    await expect(button("回到最新消息")).toBeVisible();
    const chatTop = await page.locator(".chat").evaluate(async (el) => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return el.scrollTop;
    });
    expect(chatTop).toBeLessThan(500);
    resume.resolve();
    await expect(last).toContainText("段落119 ", { timeout: 30000 });
    expect(await page.evaluate(() => getSelection()?.toString())).toBe(selected);
    expect(await reader.evaluate((el) => el.scrollTop)).toBe(top);
    expect(await page.locator(".chat").evaluate((el) => el.scrollTop)).toBe(chatTop);
    const during = await heap();
    await stop.click();
    await expect(stop).toHaveCount(0);
    const bytes = await meters.evaluate((m) => {
      m.unsubscribe();
      return m.rounds;
    });
    const changes = await mutations.evaluate((m) => {
      m.stop();
      return m.counts;
    });
    await mutations.dispose();
    await meters.dispose();
    await composer.fill("");
    await button("所有工程").click();
    await expect(button("打开工程文件夹")).toBeVisible();
    const closed = await heap();
    await openFolder(root);
    await expect(page.getByLabel("会话", { exact: true })).toHaveValue(id);
    await expect(page.locator(".chat-message")).toHaveCount(4);
    await expect(last).toContainText("段落119 ");
    const session = await page.evaluate(
      ({ root, id }) => window.desktop.agent<ChatSession>({ type: "open", root, id }),
      { root, id },
    );
    expect(session.messages.map((m) => m.text)).toEqual(["历史问题", history, "继续讨论", pieces.join("")]);
    expect(session.messages.at(-1)?.status).toBe("aborted");
    expect(requests).toBe(2);
    expect(changes.history).toBe(0);
    expect(changes.live).toBeGreaterThan(0);
    expect(bytes[0]).toBeGreaterThan(history.length);
    expect(bytes[1]).toBeGreaterThan(pieces.join("").length);
    console.log(
      "R72",
      JSON.stringify({
        bytes,
        changes,
        before,
        during,
        closed,
        ms: timings,
        p95: timings.toSorted((a, b) => a - b)[18],
      }),
    );
  } finally {
    resume.resolve();
    finish.resolve();
    await stopServer(server);
  }
});

for (const cancel of ["翻译", "回复"]) {
  test(`R7 并发停止${cancel}，同一模型配置变更后按原会话重开`, async () => {
    await expect(page.getByRole("button", { name: "打开工程文件夹", exact: true })).toBeEnabled();
    const frame = () =>
      page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
    await frame();
    const launchMs = Date.now() - launchAt;
    const { created, ids, revision } = await englishProject("并发工程");
    const { root } = created;
    const translate = Promise.withResolvers<void>();
    const chat = Promise.withResolvers<void>();
    const { server, calls, chatModels, translationModels, firstChunk } = controlledServer({
      holdUnit: new Map([[ids.abstract, translate.promise]]),
      chatHold: chat.promise,
    });
    const sessions = () => page.evaluate((root) => window.desktop.agent<ChatSession[]>({ type: "list", root }), root);
    const send = async (text: string, button = "发送消息") => {
      await page.getByLabel("Agent 消息").fill(text);
      await page.getByRole("button", { name: button, exact: true }).click();
    };
    try {
      const endpoint = await startServer(server);
      await configureModel(endpoint, "original");
      await openFolder(root);
      const reader = page.locator(".full-reader");
      await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
      await expect.poll(() => calls).toEqual([ids.abstract]);
      await send("并发测试");
      await page.waitForFunction(
        () => document.querySelector(".chat-message.assistant")?.textContent?.includes("并发回复1"),
        undefined,
        { timeout: 10000 },
      );
      await frame();
      const displayMs = Date.now() - firstChunk[0];
      const [active] = await sessions();
      expect(active.busy).toBe(true);
      await configureModel(endpoint, "updated");
      if (cancel === "翻译") await send("继续", "补充消息");
      const stopAt = Date.now();
      await page.getByRole("button", { name: "停止" + cancel, exact: true }).click();
      const stopChat = page.getByRole("button", {
        name: "停止回复",
        exact: true,
      });
      const stopped = reader.locator(".reader-translation-status");
      if (cancel === "翻译") {
        await expect(stopped).toContainText("已停止翻译");
        await expect(stopChat).toBeVisible();
      } else {
        await expect(stopChat).toHaveCount(0);
        await expect(reader.getByRole("button", { name: "停止翻译" })).toBeVisible();
      }
      const cancelMs = Date.now() - stopAt;
      chat.resolve();
      translate.resolve();
      if (cancel === "翻译") {
        await expect(page.locator(".chat-message").last()).toContainText("并发回复2已完成");
        expect(calls).toEqual([ids.abstract]);
      } else {
        await expect(reader.locator(`[data-sentence-id="${ids.bodySentence}"]`)).toHaveAttribute(
          "data-translation-status",
          "ready",
        );
        expect(calls).toEqual([ids.abstract, ids.body]);
        await expect(page.locator(".chat-message small")).toHaveText("已停止");
      }
      await expect(stopChat).toHaveCount(0);
      expect(chatModels).toEqual(cancel === "翻译" ? ["original", "original"] : ["original"]);
      expect(translationModels).toEqual(Array(calls.length + 1).fill("original"));
      await desktop.close();
      await launch();
      await openFolder(root);
      await expect(page.locator(".chat-message").first()).toContainText("并发测试");
      expect(await sessions()).toMatchObject([{ id: active.id, busy: false }]);
      await send("新一轮");
      await expect(page.locator(".chat-message").last()).toContainText(
        "并发回复" + (cancel === "翻译" ? 3 : 2) + "已完成",
      );
      expect(chatModels.at(-1)).toBe("updated");
      expect(chatModels).toHaveLength(cancel === "翻译" ? 3 : 2);
      await invoke({
        type: "coreTranslationRetranslate",
        root,
        language: "zh",
        scope: { kind: "unit", unitId: ids.abstract },
        expectedBaseRevision: revision.revisionId,
      });
      expect(translationModels).toEqual(
        cancel === "翻译"
          ? ["original", "original", "updated", "updated"]
          : ["original", "original", "original", "updated", "updated"],
      );
      console.log(
        "R7 sample",
        JSON.stringify({
          cancel,
          launchMs,
          displayMs,
          cancelMs,
          chatModels,
          translationModels,
        }),
      );
    } finally {
      chat.resolve();
      translate.resolve();
      await stopServer(server);
    }
  });
}

async function createChat(root: string) {
  const dispatch = (command: Extract<AgentCommand, { type: "create" | "open" | "send" | "stop" }>) =>
    page.evaluate((c) => window.desktop.agent<ChatSession>(c), command);
  const { id } = await dispatch({ type: "create", root });
  return {
    id,
    send: (text: string) => dispatch({ type: "send", root, id, text }),
    stop: () => dispatch({ type: "stop", root, id }),
    open: async () => {
      const state = await dispatch({ type: "open", root, id });
      const { busy, stopping, queued, error } = state;
      const messages = state.messages.map(({ role, text, status }) => ({ role, text, status }));
      return { id: state.id, busy, stopping, queued, error, messages };
    },
  };
}

test("D6 同工程两条会话都在准备时只停止 A，B 正常回复，重开不重发", async () => {
  const { root } = await invoke<ProjectCoreSnapshot>({ type: "coreCreate", parent: sandbox, name: "准备期停止" });
  const { server, chatCalls } = controlledServer({ chatHold: new Map() });
  try {
    await configureModel(await startServer(server));
    const a = await createChat(root);
    const b = await createChat(root);
    await a.send("A历史");
    await expect.poll(async () => (await a.open()).busy).toBe(false);

    const settings = await desktop.evaluateHandle(({ app }) => {
      const load = process.getBuiltinModule("node:module").createRequire(app.getAppPath() + "/package.json");
      const { AgentSettingsStore } = load(
        "./dist/main/agent-settings.js",
      ) as typeof import("../src/main/agent-settings");
      const read = Object.getOwnPropertyDescriptors(AgentSettingsStore.prototype).read.value!;
      const waiting: Array<() => void> = [];
      AgentSettingsStore.prototype.read = async function () {
        await new Promise<void>((resolve) => waiting.push(resolve));
        return read.call(this);
      };
      return {
        count: () => waiting.length,
        release: (index: number) => waiting[index](),
        restore() {
          AgentSettingsStore.prototype.read = read;
          for (const release of waiting) release();
        },
      };
    });
    try {
      const waiting = () => settings.evaluate((gate) => gate.count());
      const stopped = expect(a.send("A撤回")).rejects.toThrow();
      await expect.poll(waiting).toBe(1);
      const continuing = b.send("B提问");
      await expect.poll(waiting).toBe(2);
      await a.stop();
      await settings.evaluate((gate) => gate.release(0));
      await stopped;
      expect(chatCalls).toEqual(["A历史"]);
      await settings.evaluate((gate) => gate.release(1));
      await continuing;
    } finally {
      await settings.evaluate((gate) => gate.restore());
      await settings.dispose();
    }
    const check = async () => {
      await expect.poll(b.open).toEqual({
        id: b.id,
        busy: false,
        stopping: false,
        queued: [],
        messages: [
          { role: "user", text: "B提问" },
          { role: "assistant", text: "回复B提问已完成" },
        ],
      });
      expect(await a.open()).toEqual({
        id: a.id,
        busy: false,
        stopping: false,
        queued: [],
        messages: [
          { role: "user", text: "A历史" },
          { role: "assistant", text: "回复A历史已完成" },
        ],
      });
      expect(chatCalls).toEqual(["A历史", "B提问"]);
    };
    await check();
    await desktop.close();
    await launch();
    await check();
  } finally {
    await stopServer(server);
  }
});

for (const target of ["A", "B", "翻译"] as const) {
  test(`D6 同工程同时运行两条会话和翻译，只停止${target}，重开核对结果`, async () => {
    const {
      created: { root },
      revision,
      ids,
      tree,
    } = await englishProject("并发停止", { extraParagraph: true });
    const translation = Promise.withResolvers<void>();
    const replies = { A: Promise.withResolvers<void>(), B: Promise.withResolvers<void>() };
    const { server, calls, metaCalls, chatCalls, interrupted } = controlledServer({
      chatHold: new Map([
        ["A", replies.A.promise],
        ["B", replies.B.promise],
      ]),
      holdUnit: new Map([[ids.body, translation.promise]]),
    });
    try {
      await configureModel(await startServer(server));
      await openFolder(root);
      await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
      await expect.poll(() => calls).toEqual([ids.abstract, ids.body]);
      const [task] = await query<TaskStatus[]>({ type: "coreTasks", root });
      expect(task).toMatchObject({ command: "coreTranslationStart", phase: "running" });
      const chats = { A: await createChat(root), B: await createChat(root) };
      const names = ["A", "B"] as const;
      for (const name of names) {
        const chat = chats[name];
        await chat.send(name);
        await expect.poll(chat.open).toMatchObject({ busy: true, messages: [{ text: name }, { text: "回复" + name }] });
        expect((await chat.send(name + "补充")).queued).toEqual([name + "补充"]);
      }
      expect(chatCalls).toEqual(["A", "B"]);
      if (target === "翻译") {
        await readerPanel().getByRole("button", { name: "停止翻译" }).click();
        await expect(readerPanel().locator(".reader-translation-status")).toContainText("已停止翻译");
      } else {
        await chats[target].stop();
      }
      await expect.poll(() => interrupted).toEqual([target === "翻译" ? ids.body : target]);
      const status = () => query<TaskStatus>({ type: "coreTaskStatus", operationId: task.operationId });
      await expect.poll(status).toMatchObject({ phase: target === "翻译" ? "cancelled" : "running" });
      for (const name of names) {
        const chat = chats[name];
        expect(await chat.open()).toMatchObject({
          busy: name !== target,
          queued: name === target ? [] : [name + "补充"],
        });
        replies[name].resolve();
        if (name !== target) await expect.poll(async () => (await chat.open()).busy).toBe(false);
      }
      translation.resolve();
      await expect.poll(status).toMatchObject({ phase: target === "翻译" ? "cancelled" : "completed" });
      const check = async () => {
        for (const name of names) {
          const chat = chats[name];
          const messages =
            name === target
              ? [
                  { role: "user", text: name },
                  { role: "assistant", text: "回复" + name, status: "aborted" },
                  { role: "user", text: name + "补充", status: "unsent" },
                ]
              : [
                  { role: "user", text: name },
                  { role: "assistant", text: "回复" + name + "已完成" },
                  { role: "user", text: name + "补充" },
                  { role: "assistant", text: "回复" + name + "补充已完成" },
                ];
          expect(await chat.open()).toEqual({ id: chat.id, busy: false, stopping: false, queued: [], messages });
        }
        const projection = await query<TranslationReadCommandResult>({
          type: "coreTranslationRead",
          root,
          language: "zh",
          revisionId: revision.revisionId,
        });
        const translated = target === "翻译" ? [ids.abstract] : tree.sections[ids.section].unitIds;
        expect(projection).toMatchObject({ running: false, task: { status: "finished" } });
        expect(projection.units.map((unit) => unit.unitId)).toEqual(translated);
        expect(projection.units.flatMap((unit) => unit.sentences)).toMatchObject(
          translated.map((id) => ({
            status: "ready",
            content: [{ kind: "text", text: "译文：" + unitEditText(tree, id) }],
          })),
        );
        expect(chatCalls).toEqual([...names, ...names.filter((name) => name !== target).map((name) => name + "补充")]);
        expect(metaCalls).toHaveLength(1);
        expect(calls).toEqual(target === "翻译" ? [ids.abstract, ids.body] : translated);
      };
      await check();
      await desktop.close();
      await launch();
      await openFolder(root);
      await expect(readerPanel().locator(`[data-sentence-id="${ids.abstractSentence}"]`)).toContainText(
        "译文：We study",
      );
      await check();
    } finally {
      replies.A.resolve();
      replies.B.resolve();
      translation.resolve();
      await stopServer(server);
    }
  });
}

test("translation 按操作身份停止一个工程，另一个工程继续生成", async () => {
  const a = await englishProject("停止目标");
  const b = await englishProject("继续翻译");
  const hold = Promise.withResolvers<void>();
  const { server, calls } = controlledServer({
    holdUnit: new Map([
      [a.ids.abstract, hold.promise],
      [b.ids.abstract, hold.promise],
    ]),
  });
  try {
    await configureModel(await startServer(server));
    const start = (root: string) => invoke({ type: "coreTranslationStart", root, language: "zh" });
    const first = start(a.created.root);
    const second = start(b.created.root);
    await expect.poll(() => calls.slice().sort()).toEqual([a.ids.abstract, b.ids.abstract].sort());
    const list = (root: string) => query<Array<{ operationId: string; phase: string }>>({ type: "coreTasks", root });
    const [target] = await list(a.created.root);
    expect(target.phase).toBe("running");
    expect(await invoke({ type: "coreTaskCancel", operationId: target.operationId })).toEqual({ cancelled: true });
    await first;
    expect(await list(a.created.root)).toMatchObject([{ phase: "cancelled" }]);
    expect(await list(b.created.root)).toMatchObject([{ phase: "running" }]);
    hold.resolve();
    await second;
    expect(await list(b.created.root)).toMatchObject([{ phase: "completed" }]);
    expect(calls).toContain(b.ids.body);
    expect(calls).not.toContain(a.ids.body);
  } finally {
    hold.resolve();
    await stopServer(server);
  }
});

test("project-changes 笔记、批注和译文局部刷新，外部 current 更新正文", { tag: "@good" }, async () => {
  await page.addInitScript(() => {
    let commits = 0;
    Object.assign(window, {
      __REACT_DEVTOOLS_GLOBAL_HOOK__: {
        supportsFiber: true,
        inject: () => 1,
        onCommitFiberRoot: () => commits++,
      },
      readCommits: () => commits,
    });
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Paper30Min" })).toBeVisible();
  const {
    created: { root },
    ids,
    tree,
    revision: { revisionId },
  } = await englishProject("按对象更新", { long: true, extraParagraph: true });
  const manifest = path.join(root, "paper30min.json");
  const initial = await fs.readFile(manifest);
  const updated = "The external revision is now visible.";
  const request = {
    root,
    baseRevision: revisionId,
    corrections: [{ type: "unit-text", unitId: ids.body, expected: unitEditText(tree, ids.body), text: updated }],
  };
  const { revisionId: next, impact } = await query<CorrectionPreview>({ type: "coreCorrectionPreview", ...request });
  await invoke({ type: "coreCorrectionPublish", ...request, revisionId: next, expectedImpact: impact });
  const advanced = await fs.readFile(manifest);
  await fs.writeFile(manifest, initial);
  await fs.mkdir(path.join(root, "notes"), { recursive: true });
  const note = path.join(root, "notes", "观察.md");
  await fs.writeFile(note, "第一版");
  const hold = Promise.withResolvers<void>();
  const lastUnit = tree.sections[ids.section].unitIds.at(-1)!;
  const finish = Promise.withResolvers<void>();
  const { server, calls } = controlledServer({
    holdUnit: new Map([
      [ids.body, hold.promise],
      [lastUnit, finish.promise],
    ]),
  });
  try {
    await configureModel(await startServer(server));
    await openFolder(root);
    const reader = page.locator(".full-reader");
    await expect(reader).toHaveAttribute("data-revision-id", revisionId);
    const traffic = await desktop.evaluateHandle(({ ipcMain, BrowserWindow }) => {
      type Handler = (event: Electron.IpcMainInvokeEvent, request: ProjectQuery) => Promise<unknown>;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })._invokeHandlers;
      const query = handlers.get("project:query")!;
      const contents = BrowserWindow.getAllWindows()[0].webContents;
      const send = contents.send.bind(contents);
      const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
      const init = () => ({ reads: [] as string[], queryBytes: 0, notifications: 0, eventBytes: 0 });
      let sample = init();
      handlers.set("project:query", async (event, request) => {
        const current = sample;
        current.reads.push(request.type);
        const result = await query(event, request);
        current.queryBytes += size([request, result]);
        return result;
      });
      contents.send = (channel, ...args) => {
        if (channel === "project:changed") {
          sample.notifications++;
          sample.eventBytes += size(args);
        }
        send(channel, ...args);
      };
      return {
        notified: () => sample.notifications > 0,
        reset() {
          const previous = sample;
          sample = init();
          return previous;
        },
      };
    });
    const commits = () => page.evaluate(() => (window as unknown as { readCommits(): number }).readCommits());
    expect(await commits()).toBeGreaterThan(0);
    const sentenceId = tree.units[ids.abstract].sentenceIds.at(-1)!;
    const measure = async (action: string, change: () => Promise<void>) => {
      await reader.locator(`[data-sentence-id="${sentenceId}"]`).evaluate((sentence) => {
        sentence.scrollIntoView({ block: "center", behavior: "instant" });
      });
      await selectTranslated(sentenceId, 0, 4, 14);
      await page.waitForTimeout(350);
      const before = await reader.evaluateHandle((element) => ({
        element,
        top: element.parentElement!.scrollTop,
        quote: window.getSelection()!.toString(),
      }));
      const { top, quote } = await before.evaluate(({ top, quote }) => ({ top, quote }));
      expect(top).toBeGreaterThan(0);
      expect(quote).not.toBe("");
      await traffic.evaluate((meter) => meter.reset());
      const start = await commits();
      await change();
      await page.waitForTimeout(300);
      const sample = await traffic.evaluate((meter) => meter.reset());
      const after = await before.evaluate(({ element }) => ({
        attached: element.isConnected,
        top: element.parentElement?.scrollTop,
        quote: window.getSelection()!.toString(),
      }));
      await before.dispose();
      const reactCommits = (await commits()) - start;
      console.log("project-changes-sample", JSON.stringify({ action, ...sample, reactCommits, ...after }));
      expect.soft(sample.notifications).toBeGreaterThan(0);
      if (action === "current") {
        expect(sample.reads).toContain("coreReadDocument");
        expect(reactCommits).toBeGreaterThan(0);
        return;
      }
      if (action === "translation") {
        expect(sample.reads.filter((type) => type === "coreTranslationRead")).toHaveLength(1);
        await page.screenshot({ path: test.info().outputPath("reading.png") });
      }
      expect.soft(sample.reads).not.toContain("coreOpen");
      expect.soft(after.attached).toBe(true);
      expect.soft(after.quote).toBe(quote);
      expect.soft(Math.abs((after.top ?? 0) - top)).toBeLessThanOrEqual(4);
      expect.soft(sample.reads).not.toContain("coreReadDocument");
      expect.soft(sample.reads).not.toContain("coreReadSource");
    };
    await measure("note", async () => {
      await fs.writeFile(note, "外部编辑");
      await expect.poll(() => traffic.evaluate((meter) => meter.notified())).toBe(true);
    });
    await measure("annotation", async () => {
      await invoke({
        type: "coreAnnotationMutate",
        root,
        revisionId,
        mutation: {
          action: "create",
          kind: "note",
          comment: "来自另一处的批注",
          selection: {
            baseRevision: revisionId,
            originalAnchors: [{ kind: "sentence", unitId: ids.body, sentenceId: ids.bodySentence }],
            view: { kind: "source" },
          },
        },
      });
      const reader = readerPanel();
      await expect.soft(reader.getByRole("button", { name: "高亮与批注（1）" })).toBeVisible({ timeout: 4000 });
    });
    await readerPanel().getByRole("button", { name: "中文", exact: true }).click();
    await expect(reader.locator(`[data-sentence-id="${sentenceId}"]`)).toHaveAttribute(
      "data-translation-status",
      "ready",
    );
    const body = reader.locator(`[data-sentence-id="${ids.bodySentence}"]`);
    await expect(body).toHaveAttribute("data-translation-status", "gap");
    await measure("translation", async () => {
      hold.resolve();
      await expect(body).toContainText("译文：Translations appear unit by unit");
    });
    finish.resolve();
    await expect(reader).toContainText("译文：This paragraph is still queued.");
    await waitTranslationIdle(root, revisionId);
    expect(calls.sort()).toEqual([ids.abstract, ids.body, lastUnit].sort());
    await readerPanel().getByRole("button", { name: "原文", exact: true }).click();
    await measure("current", async () => {
      await fs.writeFile(manifest, advanced);
      await expect(reader).toHaveAttribute("data-revision-id", next);
      await expect(reader).toContainText(updated);
    });
    await traffic.dispose();
  } finally {
    hold.resolve();
    finish.resolve();
    await stopServer(server);
  }
});
