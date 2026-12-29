// 翻译任务编排回归（SPEC-translation §1/§4/§6，paper-30min-crd.2/crd.5）：
// 受控模型响应驱动真实工程：按需启动、逐单元原子发布、首轮补试一次、
// 恢复不重复请求、同 revision＋language 单任务、离线重开读取已提交内容。
// crd.5：current 推进停止旧任务、用户停止零新增请求、全失败同会话限次。
import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { dispatchCoreCommand } from "../src/main/core-commands";
import {
  runProjectTranslation,
  settleTranslationTasks,
  stopTranslationTasks,
  translationSourceUnits,
} from "../src/main/translation/run";
import { detectSourceLanguage } from "../src/shared/translation/contracts";
import {
  commitTranslationMeta,
  readTranslationProjection,
  writeTranslationTaskRecord,
} from "../src/main/translation/store";
import { parseDocumentTree, type DocumentTree } from "../src/shared/document/tree";
import { createDocumentChangeset } from "../src/shared/document/changeset";
import { defaultAgentSettings, type TranslationStartCommandResult } from "../src/shared/contracts";
import type { ModelConfig } from "../src/main/agent-settings";
import { controlledServer } from "./fixtures/translation-server";

let sandbox: string;

test.beforeEach(async () => {
  sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-translation-run-"));
});

test.afterEach(async () => {
  await fs.rm(sandbox, { recursive: true, force: true });
});

/** 两个英文单元的真实树：摘要＋正文段落，各一句。 */
function englishTree(paperId: string) {
  const ids = {
    section: randomUUID(),
    abstract: randomUUID(),
    abstractSentence: randomUUID(),
    body: randomUUID(),
    bodySentence: randomUUID(),
  };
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
        sentenceIds: [ids.abstractSentence],
      },
      [ids.body]: { id: ids.body, sectionId: ids.section, kind: "paragraph", sentenceIds: [ids.bodySentence] },
    },
    sentences: {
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
    },
    atoms: {},
    blocks: [
      { id: randomUUID(), sectionId: ids.section, kind: "unit", unitId: ids.abstract },
      { id: randomUUID(), sectionId: ids.section, kind: "unit", unitId: ids.body },
    ],
  };
  return { tree: parseDocumentTree(tree, paperId), ids };
}

async function projectWithTree(name: string, tree: DocumentTree) {
  const created = await createProject({ parent: sandbox, name });
  const source = await publishSourceSnapshot({
    root: created.root,
    files: { "document.html": Buffer.from("<html>paper</html>") },
    metadata: { kind: "arxiv", canonicalId: "2401.00001v1" },
  });
  // 树身份必须与工程主论文一致：fixture 的占位 paperId 在此重基。
  const committedTree = parseDocumentTree({ ...tree, paperId: created.manifest.paper.id }, created.manifest.paper.id);
  const json = (value: unknown) => Buffer.from(JSON.stringify(value));
  const revision = await commitRevision({
    root: created.root,
    baseRevision: null,
    sourceSnapshotId: source.sourceSnapshotId,
    files: {
      "document.json": json(committedTree),
      "source-base.json": json(committedTree),
      "tombstones.json": json([]),
      "changeset.json": json({ baseRevision: null }),
    },
    metadata: { normalizationVersion: 1 },
  });
  return { created, revision, source, tree: committedTree };
}

function modelConfig(baseUrl = "https://example.invalid/v1"): ModelConfig {
  return {
    ...defaultAgentSettings,
    services: [{ id: "default", name: "受控", api: "openai-completions", baseUrl, hasKey: true }],
    models: [
      {
        id: "default",
        serviceId: "default",
        name: "受控翻译",
        model: "controlled-translate",
        contextWindow: 128_000,
        maxTokens: 4096,
        availableThinking: ["off"],
        thinking: "off",
      },
    ],
    keys: { default: "controlled-key" },
    unreadableKeys: [],
  };
}

const json = (value: unknown) => Buffer.from(JSON.stringify(value));

/** 受控模型端点：记录逐单元请求；可挂起指定单元、按单元注入 HTTP 失败。 */
function controlledModelServer(options: { holdUnits?: Map<string, Promise<void>>; failUnits?: Set<string> } = {}) {
  const calls: Array<{ unitId: string; sentenceIds: string[] }> = [];
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const part of request) raw += part;
    const body = JSON.parse(raw) as { messages: Array<{ role: string; content: string }> };
    const prompt = JSON.parse(body.messages.find((message) => message.role === "user")!.content) as {
      unit?: { unitId: string; sentences: Array<{ sentenceId: string; content: string }> };
      paperTitle?: string | null;
      sections?: Array<{ sectionId: string; title: string }>;
      rawBlocks?: Array<{ blockId: string; text: string }>;
    };
    let content: string;
    if (!prompt.unit) {
      // 元数据请求：返回合法标题/raw 译文（不影响单元级断言）。
      content = JSON.stringify({
        paperTitle: prompt.paperTitle == null ? null : `译文：${prompt.paperTitle}`,
        sections: (prompt.sections ?? []).map((s) => ({ sectionId: s.sectionId, title: `译文：${s.title}` })),
        rawBlocks: (prompt.rawBlocks ?? []).map((r) => ({ blockId: r.blockId, text: `译文：${r.text}` })),
      });
    } else {
      calls.push({ unitId: prompt.unit.unitId, sentenceIds: prompt.unit.sentences.map((s) => s.sentenceId) });
      const hold = options.holdUnits?.get(prompt.unit.unitId);
      if (hold) await hold;
      if (options.failUnits?.has(prompt.unit.unitId)) {
        response.writeHead(500, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: { message: "受控失败" } }));
        return;
      }
      content = JSON.stringify({
        unitId: prompt.unit.unitId,
        sentences: prompt.unit.sentences.map((sentence) => ({
          sentenceId: sentence.sentenceId,
          content: `译文：${sentence.content}`,
        })),
      });
    }
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.write(
      `data: ${JSON.stringify({ id: "t", object: "chat.completion.chunk", model: "controlled-translate", choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`,
    );
    response.write(
      `data: ${JSON.stringify({ id: "t", object: "chat.completion.chunk", model: "controlled-translate", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
    );
    response.end("data: [DONE]\n\n");
  });
  return { server, calls };
}

async function startServer(server: Server) {
  const listening = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", listening.resolve);
  await listening.promise;
  return `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
}

async function stopServer(server: Server) {
  server.closeAllConnections();
  const closed = Promise.withResolvers<void>();
  server.close(() => closed.resolve());
  await closed.promise;
}

/** 修改一句内容并经生产命令面发布新 current（触发译文迁移）。 */
async function publishChangedSentence(input: {
  root: string;
  baseRevision: string;
  sourceSnapshotId: string;
  tree: DocumentTree;
  sentenceId: string;
}) {
  const next = structuredClone(input.tree);
  next.sentences[input.sentenceId].content = [{ kind: "text", text: "A revised sentence changes the current tree." }];
  const revisionId = randomUUID();
  const changeset = createDocumentChangeset({
    base: input.tree,
    current: next,
    baseRevision: input.baseRevision,
    revisionId,
  });
  const revision = (await dispatchCoreCommand({
    type: "coreCommit",
    root: input.root,
    baseRevision: input.baseRevision,
    sourceSnapshotId: input.sourceSnapshotId,
    revisionId,
    files: {
      "document.json": json(next),
      "source-base.json": json(next),
      "tombstones.json": json([]),
      "changeset.json": json(changeset),
    },
    metadata: { normalizationVersion: 1 },
  })) as { revisionId: string };
  return revision;
}

test.describe("translation 任务编排", () => {
  test("源语言确定性判断：英文正文为 en，中文正文为 zh，无法确定不创建任务", () => {
    const paperId = randomUUID();
    const { tree } = englishTree(paperId);
    expect(detectSourceLanguage(tree)).toBe("en");

    const chinese = structuredClone(tree);
    for (const sentence of Object.values(chinese.sentences))
      sentence.content = [{ kind: "text", text: "我们研究科学论文的渐进阅读，译文按单元逐步出现。" }];
    expect(detectSourceLanguage(chinese)).toBe("zh");

    const tiny = structuredClone(tree);
    for (const sentence of Object.values(tiny.sentences)) sentence.content = [{ kind: "text", text: "Hi." }];
    expect(detectSourceLanguage(tiny)).toBeNull();
  });

  test("翻译源单元按阅读顺序包含摘要与正文", () => {
    const paperId = randomUUID();
    const { tree, ids } = englishTree(paperId);
    const units = translationSourceUnits(tree);
    expect(units.map((unit) => unit.unitId)).toEqual([ids.abstract, ids.body]);
  });

  test("英文判断需要不同词的共同证据，短英文摘要也可识别", () => {
    const { tree, ids } = metaTree(randomUUID());
    for (const [text, language] of [
      ["Was wir wissen und was wir in Zukunft untersuchen wollen.", null],
      ["We weten nog niet of deze methode veilig was voor de deelnemers.", null],
      ["Wir zeigen, was dieses Paper zu aktuellen Fragen beiträgt.", null],
      ["Les auteurs citent «The Study» dans une longue liste de travaux récents.", null],
      [
        "Les auteurs citent «The Study» dans une longue liste de travaux récents. " +
          "Ils proposent ensuite une nouvelle approche pour leurs expériences et présentent leurs résultats.",
        null,
      ],
      [
        "We study progressive reading of scientific papers. ".repeat(50) +
          "Wir zeigen, wie die Ergebnisse unserer Forschung im Zusammenhang mit bisherigen Untersuchungen stehen. ".repeat(
            140,
          ),
        null,
      ],
      ["We study progressive reading.", "en"],
      ["Deep neural networks are an important part of machine learning.", "en"],
      ["We study the effects of Deep Learning in the Wild.", "en"],
      ["We introduce Deep Learning in the Wild as a new method.", "en"],
      ["We propose a novel approach to multilingual summarization.", "en"],
      ["We present an efficient algorithm for sentiment classification.", "en"],
      ["Our results show improved performance.", "en"],
      ["The paper describes a new algorithm.", "en"],
    ] as const) {
      tree.sentences[ids.sentence].content = [{ kind: "text", text }];
      expect(detectSourceLanguage(tree), text).toBe(language);
    }
  });

  test("未配置模型时明确报错，不产生部分译文", async () => {
    const paperId = randomUUID();
    const { tree } = englishTree(paperId);
    const { created, revision } = await projectWithTree("无配置", tree);
    await expect(
      runProjectTranslation({
        root: created.root,
        language: "zh",
        config: { ...defaultAgentSettings, keys: {}, unreadableKeys: [] },
      }),
    ).rejects.toThrow(/配置模型/);
    const projection = await readTranslationProjection(created.root, revision.revisionId, "zh");
    expect(projection.translationRevision).toBeNull();
  });

  test("源目标同语言不创建任务", async () => {
    const paperId = randomUUID();
    const { tree } = englishTree(paperId);
    const { created } = await projectWithTree("同语言", tree);
    const same = await runProjectTranslation({ root: created.root, language: "en", config: modelConfig() });
    expect(same).toMatchObject({ status: "skipped", reason: "same-language" });
  });

  for (const [name, text] of [
    ["德语正文中的 was", "Diese Studie zeigt, was neue Methoden bewirken und wie unsere Ergebnisse zu verstehen sind."],
    ["德语正文中的 was 和 Paper", "Wir zeigen, was dieses Paper zu aktuellen Fragen beiträgt."],
    ["法语正文中的英文引用", "Les auteurs citent «The Study» dans une longue liste de travaux récents."],
    ["法语正文中带介词的方法名称", "La méthode de Deep Learning in the Wild est utilisée ici."],
    ["法语句末的英文论文名", "Les auteurs citent The Study of Reading."],
    ["法语句中的英文论文名", "Nous comparons The Study and Research dans les essais."],
    ["法语句中用引号标出的英文", "Les auteurs citent «the study of reading» dans le texte."],
    ["法语正文的单引号引文", "Les auteurs citent 'the study of reading' dans le texte."],
    ["法语正文的弯单引号引文", "Les auteurs citent ‘the study of reading’ dans le texte."],
    ["法语中的小写术语", "Cette étude utilise deep learning in the wild pour l'analyse des données."],
    ["西语中的小写术语", "El modelo emplea state of the art methods in deep learning."],
    [
      "德语正文中的多处引文",
      "Die Methode des Lernens wird im Artikel 'a new approach to the study of language and linguistics' vorgestellt. " +
        "Wir untersuchen den Ansatz 'the state of the art in machine learning'.",
    ],
  ])
    test(`${name} 不代表英文，选择中文时标题和正文均不发送`, { tag: "@good" }, async () => {
      const { tree, ids } = metaTree(randomUUID());
      tree.sentences[ids.sentence].content = [{ kind: "text", text }];
      const { created, revision } = await projectWithTree(name, tree);
      const { server, calls } = metaModelServer();
      const config = modelConfig(await startServer(server));
      process.env.PAPER30MIN_TEST_WINDOW = "hidden";
      try {
        const input = { root: created.root, language: "zh", config } as const;
        const result = await runProjectTranslation(input);
        expect(calls).toEqual([]);
        expect(result).toMatchObject({ status: "skipped", reason: "unknown-language" });
        expect((await readTranslationProjection(created.root, revision.revisionId, "zh")).task).toBeNull();
        expect(await runProjectTranslation({ ...input, sourceLanguage: "en" })).toMatchObject({ status: "finished" });
        expect(calls.map((call) => call.kind)).toEqual(["meta", "unit"]);
      } finally {
        delete process.env.PAPER30MIN_TEST_WINDOW;
        await stopServer(server);
      }
    });

  test("未知或不支持的正文不提交，更正原文语言后才按指定方向翻译", async () => {
    const { tree } = englishTree(randomUUID());
    for (const text of [
      "Este trabajo presenta nuevos resultados para nuestros lectores.",
      "日本語の資料を読みながら新しい研究成果を紹介する論文です。",
      "Неизвестный язык документа с фрагментом text in Latin letters for reference.",
      "123",
    ]) {
      for (const sentence of Object.values(tree.sentences)) sentence.content = [{ kind: "text", text }];
      expect(detectSourceLanguage(tree)).toBeNull();
    }
    const { created, revision } = await projectWithTree("语言更正", tree);
    const { server, calls } = metaModelServer();
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const command = {
        type: "coreTranslationStart",
        root: created.root,
        expectedBaseRevision: revision.revisionId,
        language: "en",
      } as const;
      const config = modelConfig(endpoint);
      expect(await dispatchCoreCommand(command, undefined, { config })).toMatchObject({ reason: "unknown-language" });
      expect(await dispatchCoreCommand({ ...command, sourceLanguage: "en" }, undefined, { config })).toMatchObject({
        reason: "same-language",
      });
      await expect(
        dispatchCoreCommand({ ...command, sourceLanguage: JSON.parse('"fr"') }, undefined, { config }),
      ).rejects.toThrow(/只支持/);
      expect(calls).toHaveLength(0);
      const result = await dispatchCoreCommand({ ...command, sourceLanguage: "zh" }, undefined, { config });
      expect(result).toMatchObject({ status: "finished", projection: { sourceLanguage: "zh", language: "en" } });
      expect(calls.filter((call) => call.kind === "unit")).toHaveLength(2);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("受控模型服务：逐单元渐进发布，首轮失败自动补试一次，恢复不重复请求", async () => {
    const paperId = randomUUID();
    const { tree, ids } = englishTree(paperId);
    const { created, revision } = await projectWithTree("渐进工程", tree);

    const calls: string[] = [];
    const failFirst = new Set<string>([ids.abstract]);
    const indexChecks: number[] = [];
    const sidecarIndex = path.join(
      created.root,
      ".paper30min",
      "revisions",
      revision.revisionId,
      "translations",
      "zh",
      "index.json",
    );
    const server: Server = createServer(async (request, response) => {
      let raw = "";
      for await (const part of request) raw += part;
      const body = JSON.parse(raw) as { messages: Array<{ role: string; content: string }> };
      const userPrompt = JSON.parse(body.messages.find((message) => message.role === "user")!.content) as {
        unit?: { unitId: string; sentences: Array<{ sentenceId: string; content: string }> };
        paperTitle?: string | null;
        sections?: Array<{ sectionId: string; title: string }>;
        rawBlocks?: Array<{ blockId: string; text: string }>;
      };
      let content: string;
      if (!userPrompt.unit) {
        content = JSON.stringify({
          paperTitle: userPrompt.paperTitle == null ? null : `译文：${userPrompt.paperTitle}`,
          sections: (userPrompt.sections ?? []).map((s) => ({ sectionId: s.sectionId, title: `译文：${s.title}` })),
          rawBlocks: (userPrompt.rawBlocks ?? []).map((r) => ({ blockId: r.blockId, text: `译文：${r.text}` })),
        });
      } else {
        calls.push(userPrompt.unit.unitId);
        // body 请求到达时，首轮唯一合法单元尚未产生（abstract 首轮失败）；
        // 渐进发布的正向证据由补试请求时的 index 检查承担。
        if (userPrompt.unit.unitId === ids.body) {
          const index = JSON.parse(await fs.readFile(sidecarIndex, "utf8").catch(() => "null"));
          indexChecks.push(index ? index.units.length : 0);
        }
        // 补试请求到达时，body 译文必须已经提交可见。
        if (userPrompt.unit.unitId === ids.abstract && calls.filter((id) => id === ids.abstract).length === 2) {
          const index = JSON.parse(await fs.readFile(sidecarIndex, "utf8"));
          indexChecks.push(index.units.length);
        }
        if (failFirst.has(userPrompt.unit.unitId)) {
          failFirst.delete(userPrompt.unit.unitId);
          response.writeHead(500, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ error: { message: "受控首轮失败" } }));
          return;
        }
        content = JSON.stringify({
          unitId: userPrompt.unit.unitId,
          sentences: userPrompt.unit.sentences.map((sentence) => ({
            sentenceId: sentence.sentenceId,
            content: `译文：${sentence.content}`,
          })),
        });
      }
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.write(
        `data: ${JSON.stringify({ id: "t", object: "chat.completion.chunk", model: "controlled-translate", choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({ id: "t", object: "chat.completion.chunk", model: "controlled-translate", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
      );
      response.end("data: [DONE]\n\n");
    });
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const result = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(result.status).toBe("finished");
      if (result.status !== "finished") throw new Error("任务未完成。");
      expect(result.units.map((unit) => unit.status)).toEqual(["ready", "ready"]);
      // abstract 首轮失败＋补试一次；body 一次成功。补试不重发已保存单元。
      expect(calls).toEqual([ids.abstract, ids.body, ids.abstract]);
      expect(indexChecks).toEqual([0, 1]);
      expect(result.projection.units).toHaveLength(2);
      expect(result.projection.units.every((unit) => unit.sentences.every((s) => s.status === "ready"))).toBe(true);

      // 恢复：全部已提交且摘要一致 → 不再请求模型。
      const before = calls.length;
      const again = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(again).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(calls.length).toBe(before);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("current 推进停止旧任务：后续单元零请求，补试零请求，已完成结果只经迁移继承", async () => {
    const paperId = randomUUID();
    const { tree, ids } = englishTree(paperId);
    const { created, revision, source, tree: committed } = await projectWithTree("revision推进", tree);
    const bodyHold = Promise.withResolvers<void>();
    const { server, calls } = controlledModelServer({
      holdUnits: new Map([[ids.body, bodyHold.promise]]),
    });
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const running = runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      // abstract 合法完成并提交，body 挂起在途。
      await expect
        .poll(async () => {
          const projection = await readTranslationProjection(created.root, revision.revisionId, "zh");
          return projection.units.find((unit) => unit.unitId === ids.abstract)?.sentences[0]?.status ?? "gap";
        })
        .toBe("ready");

      // 发布新 current：旧 baseRevision 任务必须停止调度新批次。
      const second = await publishChangedSentence({
        root: created.root,
        baseRevision: revision.revisionId,
        sourceSnapshotId: source.sourceSnapshotId,
        tree: committed,
        sentenceId: ids.bodySentence,
      });
      bodyHold.resolve();
      const result = await running;
      expect(result.status).toBe("finished");
      // 只有挂起前的两个请求；旧任务不重发 body、不补试、不调度新批次。
      expect(calls.map((call) => call.unitId)).toEqual([ids.abstract, ids.body]);

      // 已完成的合法结果留在旧 A 侧车；新 current 只经 changeset 迁移继承。
      const oldSidecar = await readTranslationProjection(created.root, revision.revisionId, "zh");
      expect(oldSidecar.units.find((unit) => unit.unitId === ids.abstract)?.sentences[0].status).toBe("ready");
      const migrated = await readTranslationProjection(created.root, second.revisionId, "zh");
      const byUnit = new Map(migrated.units.map((unit) => [unit.unitId, unit]));
      expect(byUnit.get(ids.abstract)?.sentences[0]).toMatchObject({
        status: "ready",
        content: [{ kind: "text", text: "译文：We study progressive reading of scientific papers." }],
      });
      // 在途被停止的 body 不冒充译文：新 current 下保持 gap，不直写 B。
      expect(byUnit.get(ids.body)?.sentences[0]?.status ?? "gap").toBe("gap");
    } finally {
      bodyHold.resolve();
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("外部 signal 预先 aborted：零请求，不产生译文", async () => {
    const paperId = randomUUID();
    const { tree } = englishTree(paperId);
    const { created, revision } = await projectWithTree("预先取消", tree);
    const { server, calls } = controlledModelServer();
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const controller = new AbortController();
      controller.abort();
      const result = await runProjectTranslation({
        root: created.root,
        language: "zh",
        config: modelConfig(endpoint),
        signal: controller.signal,
      });
      expect(result.status).toBe("finished");
      expect(calls).toHaveLength(0);
      const projection = await readTranslationProjection(created.root, revision.revisionId, "zh");
      expect(projection.translationRevision).toBeNull();
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("准备中停止只影响目标工程，重开不请求标题或正文，手动补译可继续", async () => {
    const a = await projectWithTree("准备停止", englishTree(randomUUID()).tree);
    const b = await projectWithTree("独立工程", englishTree(randomUUID()).tree);
    const first = controlledModelServer();
    const other = controlledModelServer();
    let requests = 0;
    first.server.on("request", () => requests++);
    const input = {
      root: a.created.root,
      language: "zh" as const,
      config: modelConfig(await startServer(first.server)),
    };
    const second = {
      root: b.created.root,
      language: "zh" as const,
      config: modelConfig(await startServer(other.server)),
    };
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const running = runProjectTranslation(input);
      const independent = runProjectTranslation(second);
      await stopTranslationTasks(a.created.root, "zh");
      await running;
      expect(await runProjectTranslation(input)).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(requests).toBe(0);
      expect(await independent).toMatchObject({ status: "finished" });
      expect(other.calls).toHaveLength(2);
      expect(await runProjectTranslation({ ...input, mode: "fill-gaps" })).toMatchObject({ status: "finished" });
      expect(first.calls).toHaveLength(2);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(first.server);
      await stopServer(other.server);
    }
  });

  test("用户在提交时停止，已进入提交的标题仍可读，后续正文不发送", async () => {
    const { created, revision } = await projectWithTree("提交中停止", englishTree(randomUUID()).tree);
    const { server, calls } = controlledModelServer();
    const input = { root: created.root, language: "zh" as const, config: modelConfig(await startServer(server)) };
    const controller = new AbortController();
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      await runProjectTranslation({
        ...input,
        signal: controller.signal,
        onPhase: (phase) => {
          if (phase === "committing") controller.abort("user-stop");
        },
      });
      const projection = await readTranslationProjection(created.root, revision.revisionId, "zh");
      expect(projection.sections?.[0].status).toBe("ready");
      expect(await runProjectTranslation(input)).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(calls).toHaveLength(0);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  if (process.env.PAPER30MIN_AUDIT === "1") {
    for (const action of ["立即停止", "准备期间关闭"] as const) {
      test(`R0 audit 翻译${action}不会发送请求`, async () => {
        const { tree } = englishTree(randomUUID());
        const { created } = await projectWithTree(action, tree);
        const { server } = controlledModelServer();
        let requests = 0;
        server.on("request", () => requests++);
        const endpoint = await startServer(server);
        const previous = process.env.PAPER30MIN_TEST_WINDOW;
        process.env.PAPER30MIN_TEST_WINDOW = "hidden";
        try {
          const running = runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
          const stopping = action === "立即停止" ? stopTranslationTasks(created.root, "zh") : settleTranslationTasks();
          await Promise.all([running, stopping]);
          expect(requests).toBe(0);
        } finally {
          if (previous === undefined) delete process.env.PAPER30MIN_TEST_WINDOW;
          else process.env.PAPER30MIN_TEST_WINDOW = previous;
          await stopServer(server);
        }
      });
    }
  }

  test("用户停止：未发送批次零新增请求，合法完成项保留，同指纹不再自动启动，手动补译可发起", async () => {
    const paperId = randomUUID();
    const { tree, ids } = englishTree(paperId);
    const { created, revision } = await projectWithTree("用户停止", tree);
    const bodyHold = Promise.withResolvers<void>();
    const { server, calls } = controlledModelServer({
      holdUnits: new Map([[ids.body, bodyHold.promise]]),
    });
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const running = runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      await expect
        .poll(async () => {
          const projection = await readTranslationProjection(created.root, revision.revisionId, "zh");
          return projection.units.find((unit) => unit.unitId === ids.abstract)?.sentences[0]?.status ?? "gap";
        })
        .toBe("ready");

      await stopTranslationTasks(created.root, "zh");
      await running;
      const afterStop = calls.length;

      // 停止后再次打开同指纹：不自动启动，零新增请求。
      const reopened = await runProjectTranslation({
        root: created.root,
        language: "zh",
        config: modelConfig(endpoint),
      });
      expect(reopened).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(calls.length).toBe(afterStop);

      // 合法完成项保留；body 保持 gap。
      const projection = await readTranslationProjection(created.root, revision.revisionId, "zh");
      const byUnit = new Map(projection.units.map((unit) => [unit.unitId, unit]));
      expect(byUnit.get(ids.abstract)?.sentences[0].status).toBe("ready");
      expect(byUnit.get(ids.body)?.sentences[0]?.status ?? "gap").toBe("gap");

      // 手动补译缺口不受停止指纹限制。
      bodyHold.resolve();
      const manual = await dispatchCoreCommand(
        { type: "coreTranslationFillGaps", root: created.root, language: "zh" },
        undefined,
        { config: modelConfig(endpoint) },
      );
      expect(manual).toMatchObject({ status: "finished" });
      expect(calls.length).toBeGreaterThan(afterStop);
      const afterManual = await readTranslationProjection(created.root, revision.revisionId, "zh");
      expect(afterManual.units.find((unit) => unit.unitId === ids.body)?.sentences[0].status).toBe("ready");
    } finally {
      bodyHold.resolve();
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("旧版停止记录没有服务标识时仍保留自动补缺限制", async () => {
    const { tree, ids } = englishTree(randomUUID());
    const { created, revision } = await projectWithTree("旧版停止", tree);
    const { server, calls } = controlledModelServer();
    const config = modelConfig(await startServer(server));
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const legacy = {
        root: await fs.realpath(created.root),
        baseRevision: revision.revisionId,
        language: "zh",
        model: config.models[0].model,
        gaps: [
          { unitId: ids.abstract, sentenceIds: [ids.abstractSentence] },
          { unitId: ids.body, sentenceIds: [ids.bodySentence] },
        ],
        meta: null,
      };
      await writeTranslationTaskRecord(created.root, revision.revisionId, "zh", {
        status: "finished",
        gaps: [],
        autoAttemptFingerprint: createHash("sha256").update(JSON.stringify(legacy)).digest("hex"),
      });
      const outcome = await runProjectTranslation({ root: created.root, language: "zh", config });
      expect(outcome).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(calls).toHaveLength(0);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("同名模型切换翻译服务可再补缺，原服务更改端点或切回仍遵守限次", async () => {
    const { tree, ids } = englishTree(randomUUID());
    const { created } = await projectWithTree("服务补缺", tree);
    const failed = controlledModelServer({ failUnits: new Set([ids.abstract, ids.body]) });
    const recovered = controlledModelServer();
    const first = await startServer(failed.server);
    const second = await startServer(recovered.server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const config = modelConfig(first);
      const open = () => runProjectTranslation({ root: created.root, language: "zh", config });
      expect(await open()).toMatchObject({ status: "finished" });
      expect(failed.calls).toHaveLength(4);
      config.services[0].baseUrl = first + "/";
      expect(await open()).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(failed.calls).toHaveLength(4);
      config.services.push({ ...config.services[0], id: "alternate" });
      config.keys.alternate = config.keys.default;
      config.models[0].serviceId = "alternate";
      expect(await open()).toMatchObject({ status: "finished" });
      expect(failed.calls).toHaveLength(8);
      config.models[0].serviceId = "default";
      expect(await open()).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(failed.calls).toHaveLength(8);
      config.services[0].baseUrl = second;
      expect(await open()).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(recovered.calls).toHaveLength(0);
      config.services.push({ ...config.services[0], id: "replacement" });
      config.keys.replacement = config.keys.default;
      config.models[0].serviceId = "replacement";
      expect(await open()).toMatchObject({ status: "finished" });
      expect(recovered.calls).toHaveLength(2);
      expect(await open()).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(recovered.calls).toHaveLength(2);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await Promise.all([stopServer(failed.server), stopServer(recovered.server)]);
    }
  });

  test("全部单元持续失败：同会话连续两次打开零重复自动请求，手动补译才新增", async () => {
    const paperId = randomUUID();
    const { tree, ids } = englishTree(paperId);
    const { created } = await projectWithTree("全失败限次", tree);
    const { server, calls } = controlledModelServer({ failUnits: new Set([ids.abstract, ids.body]) });
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const first = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(first.status).toBe("finished");
      // 每单元首轮一次＋补试一次；没有任何 index 提交。
      expect(calls.filter((call) => call.unitId === ids.abstract)).toHaveLength(2);
      expect(calls.filter((call) => call.unitId === ids.body)).toHaveLength(2);

      const before = calls.length;
      const second = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(second).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(calls.length).toBe(before);

      const manual = await dispatchCoreCommand(
        { type: "coreTranslationFillGaps", root: created.root, language: "zh" },
        undefined,
        { config: modelConfig(endpoint) },
      );
      expect(manual).toMatchObject({ status: "finished" });
      expect(calls.length).toBe(before + 4);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });
});

/** 标题/raw 元数据受控端点：unit 与 meta 请求分别记录与响应。 */
function metaModelServer(options: { failMeta?: boolean } = {}) {
  const calls: Array<{ kind: "unit" | "meta"; id: string }> = [];
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const part of request) raw += part;
    const body = JSON.parse(raw) as { messages: Array<{ role: string; content: string }> };
    const prompt = JSON.parse(body.messages.find((message) => message.role === "user")!.content) as {
      unit?: { unitId: string; sentences: Array<{ sentenceId: string; content: string }> };
      paperTitle?: string | null;
      sections?: Array<{ sectionId: string; title: string }>;
      rawBlocks?: Array<{ blockId: string; text: string }>;
    };
    let content: string;
    if (prompt.unit) {
      calls.push({ kind: "unit", id: prompt.unit.unitId });
      content = JSON.stringify({
        unitId: prompt.unit.unitId,
        sentences: prompt.unit.sentences.map((sentence) => ({
          sentenceId: sentence.sentenceId,
          content: `译文：${sentence.content}`,
        })),
      });
    } else {
      calls.push({ kind: "meta", id: "meta" });
      if (options.failMeta) {
        response.writeHead(500, { "Content-Type": "application/json" });
        response.end(JSON.stringify({ error: { message: "受控元数据失败" } }));
        return;
      }
      content = JSON.stringify({
        paperTitle: prompt.paperTitle === null ? null : `译文：${prompt.paperTitle}`,
        sections: (prompt.sections ?? []).map((section) => ({
          sectionId: section.sectionId,
          title: `译文：${section.title}`,
        })),
        rawBlocks: (prompt.rawBlocks ?? []).map((block) => ({
          blockId: block.blockId,
          text: `译文：${block.text}`,
        })),
      });
    }
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.write(
      `data: ${JSON.stringify({ id: "t", object: "chat.completion.chunk", model: "controlled-translate", choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`,
    );
    response.write(
      `data: ${JSON.stringify({ id: "t", object: "chat.completion.chunk", model: "controlled-translate", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
    );
    response.end("data: [DONE]\n\n");
  });
  return { server, calls };
}

/** 带标题与 raw block 的工程树（单句正文，便于聚焦元数据路径）。 */
function metaTree(paperId: string) {
  const ids = { section: randomUUID(), unit: randomUUID(), sentence: randomUUID(), rawBlock: randomUUID() };
  const tree: DocumentTree = {
    documentFormatVersion: 1,
    paperId,
    sections: {
      [ids.section]: {
        id: ids.section,
        parentSectionId: null,
        title: "1 Introduction",
        childSectionIds: [],
        unitIds: [ids.unit],
      },
    },
    units: { [ids.unit]: { id: ids.unit, sectionId: ids.section, kind: "paragraph", sentenceIds: [ids.sentence] } },
    sentences: {
      [ids.sentence]: {
        id: ids.sentence,
        unitId: ids.unit,
        content: [{ kind: "text", text: "We study progressive reading." }],
      },
    },
    atoms: {},
    blocks: [
      { id: randomUUID(), sectionId: ids.section, kind: "unit", unitId: ids.unit },
      {
        id: ids.rawBlock,
        sectionId: ids.section,
        kind: "raw",
        html: "<blockquote><p>Quoted source line.</p></blockquote>",
        text: "Quoted source line.",
        limitations: ["复杂排版按白名单投影。"],
      },
    ],
  };
  return { tree: parseDocumentTree(tree, paperId), ids };
}

async function metaProject(name: string) {
  const created = await createProject({ parent: sandbox, name });
  const placeholder = randomUUID();
  const draft = metaTree(placeholder);
  const source = await publishSourceSnapshot({
    root: created.root,
    files: { "document.html": Buffer.from("<html>paper</html>") },
    metadata: { kind: "arxiv", canonicalId: "2401.00001v1", title: "Progressive Reading" },
  });
  const committedTree = { ...draft.tree, paperId: created.manifest.paper.id };
  const revision = await commitRevision({
    root: created.root,
    baseRevision: null,
    sourceSnapshotId: source.sourceSnapshotId,
    files: {
      "document.json": json(committedTree),
      "source-base.json": json(committedTree),
      "tombstones.json": json([]),
      "changeset.json": json({ baseRevision: null }),
    },
    metadata: { normalizationVersion: 1 },
  });
  return { created, revision, ids: draft.ids };
}

const generatedBy = {
  provider: "openai-completions",
  service: "受控",
  serviceFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
  model: "controlled-translate",
  promptVersion: 3,
  schemaVersion: 2,
  normalizationVersion: 1,
};

test.describe("translation 标题与 raw 元数据编排", () => {
  test("generate 同时翻译标题/raw 与单元；重开同指纹零新增请求", async () => {
    const { created, ids } = await metaProject("元数据编排工程");
    const { server, calls } = metaModelServer();
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const result = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(result.status).toBe("finished");
      if (result.status !== "finished") throw new Error("任务未完成。");
      expect(result.projection.paperTitle).toMatchObject({ status: "ready", content: "译文：Progressive Reading" });
      expect(result.projection.sections).toEqual([
        {
          sectionId: ids.section,
          status: "ready",
          source: "1 Introduction",
          content: "译文：1 Introduction",
          generator: generatedBy,
        },
      ]);
      expect(result.projection.rawBlocks).toEqual([
        {
          blockId: ids.rawBlock,
          status: "ready",
          source: "Quoted source line.",
          content: "译文：Quoted source line.",
          generator: generatedBy,
        },
      ]);
      expect(calls.filter((call) => call.kind === "meta")).toHaveLength(1);

      const before = calls.length;
      const again = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(again).toMatchObject({ status: "skipped", reason: "already-generated" });
      expect(calls.length).toBe(before);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("仅剩标题缺口时，同一组合只自动补一次，手动补译仍可用", async () => {
    const { created } = await metaProject("仅标题缺口");
    const { server, calls } = metaModelServer({ failMeta: true });
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const request = { root: created.root, language: "zh", config: modelConfig(endpoint) } as const;
      await runProjectTranslation(request);
      await runProjectTranslation(request);
      const result = await runProjectTranslation(request);
      expect(calls.filter((call) => call.kind === "meta")).toHaveLength(2);
      expect(result).toMatchObject({ status: "skipped", reason: "already-generated" });
      await runProjectTranslation({ ...request, mode: "fill-gaps" });
      expect(calls.filter((call) => call.kind === "meta")).toHaveLength(3);
      expect(calls.filter((call) => call.kind === "unit")).toHaveLength(1);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("元数据失败不丢弃已提交单元；诊断可见且手动补译可重试", async () => {
    const { created } = await metaProject("元数据失败工程");
    const { server } = metaModelServer({ failMeta: true });
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const result = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(result.status).toBe("finished");
      if (result.status !== "finished") throw new Error("任务未完成。");
      expect(result.units.some((unit) => unit.status === "ready")).toBe(true);
      const metaGap = result.units.find((unit) => unit.unitId === "meta");
      expect(metaGap).toMatchObject({ status: "gap" });
      expect(result.projection.paperTitle?.status).toBe("gap");
      await stopServer(server);
      const healthy = metaModelServer();
      const healthyEndpoint = await startServer(healthy.server);
      try {
        const manual = (await dispatchCoreCommand(
          { type: "coreTranslationFillGaps", root: created.root, language: "zh" },
          undefined,
          { config: modelConfig(healthyEndpoint) },
        )) as TranslationStartCommandResult;
        expect(manual).toMatchObject({ status: "finished" });
        if (manual.status !== "finished") throw new Error("补译未完成。");
        expect(manual.projection.paperTitle).toMatchObject({ status: "ready", content: "译文：Progressive Reading" });
        expect(healthy.calls.filter((call) => call.kind === "meta")).toHaveLength(1);
        // 单元已提交：补译只重试元数据，不重发单元请求。
        expect(healthy.calls.filter((call) => call.kind === "unit")).toHaveLength(0);
      } finally {
        await stopServer(healthy.server);
      }
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });
});

test("generate 只请求 gap 元数据：ready 的论文标题不重译、不被覆盖", async () => {
  const { created, revision, ids } = await metaProject("混合元数据工程");
  // 预置论文标题 ready；section/raw 仍 gap。
  await commitTranslationMeta({
    root: created.root,
    baseRevision: revision.revisionId,
    language: "zh",
    generator: { provider: "controlled", model: "old-model", promptVersion: 3, schemaVersion: 2 },
    sources: { paperTitle: "Progressive Reading", sections: [], rawBlocks: [] },
    translated: { paperTitle: "旧标题译文", sections: [], rawBlocks: [] },
  });
  const { server, calls } = metaModelServer();
  const endpoint = await startServer(server);
  process.env.PAPER30MIN_TEST_WINDOW = "hidden";
  try {
    const result = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
    expect(result.status).toBe("finished");
    if (result.status !== "finished") throw new Error("任务未完成。");
    // 论文标题非目标：保留旧译文与旧 generator，不被本次模型覆盖。
    expect(result.projection.paperTitle).toMatchObject({ status: "ready", content: "旧标题译文" });
    expect(result.projection.paperTitle?.generator).toEqual({
      provider: "controlled",
      model: "old-model",
      promptVersion: 3,
      schemaVersion: 2,
    });
    expect(result.projection.sections).toEqual([
      {
        sectionId: ids.section,
        status: "ready",
        source: "1 Introduction",
        content: "译文：1 Introduction",
        generator: generatedBy,
      },
    ]);
    expect(result.projection.rawBlocks?.[0]).toMatchObject({ status: "ready", content: "译文：Quoted source line." });
    expect(calls.filter((call) => call.kind === "meta")).toHaveLength(1);
  } finally {
    delete process.env.PAPER30MIN_TEST_WINDOW;
    await stopServer(server);
  }
});

test.describe("translation 模型响应缓存", () => {
  const sentenceStatuses = (projection: { units: Array<{ sentences: Array<{ status: string }> }> }) =>
    projection.units.flatMap((unit) => unit.sentences.map((sentence) => sentence.status));

  test("同名同模型换服务或修改端点分别请求，回切等价端点复用原响应", { tag: "@good" }, async () => {
    const { created, revision } = await metaProject("同名服务");
    const first = controlledServer({ prefix: "甲译：" });
    const second = controlledServer({ prefix: "乙译：" });
    const initial = await startServer(first.server);
    const other = await startServer(second.server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const config = modelConfig(initial);
      const input = { root: created.root, language: "zh", config, expectedBaseRevision: revision.revisionId } as const;
      const retranslate = () => runProjectTranslation({ ...input, mode: "retranslate", scope: { kind: "full" } });
      const generated = await runProjectTranslation(input);
      expect(first.directions).toEqual(["en-zh", "en-zh"]);
      config.services.push({ ...config.services[0], id: "second", baseUrl: other });
      config.models.push({ ...config.models[0], id: "second", serviceId: "second" });
      config.keys.second = config.keys.default;
      config.selectedModelId = "second";
      const changed = await retranslate();
      expect(second.directions).toEqual(["en-zh", "en-zh"]);
      expect(changed.projection?.paperTitle?.content).toBe("乙译：Progressive Reading");
      expect(changed.projection?.units[0].sentences[0].content).toEqual([
        { kind: "text", text: "乙译：We study progressive reading." },
      ]);
      config.services[1].baseUrl = initial;
      const moved = await retranslate();
      expect(first.directions).toHaveLength(4);
      expect(moved.projection?.paperTitle?.content).toBe("甲译：Progressive Reading");
      expect(moved.projection?.paperTitle?.generator).not.toEqual(generated.projection?.paperTitle?.generator);
      expect(moved.projection?.paperTitle?.generator).not.toEqual(changed.projection?.paperTitle?.generator);
      config.services[1].baseUrl = other + "/";
      const restored = await retranslate();
      expect(second.directions).toHaveLength(2);
      expect(restored.projection?.paperTitle).toEqual(changed.projection?.paperTitle);
      expect(restored.projection?.units).toEqual(changed.projection?.units);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await Promise.all([stopServer(first.server), stopServer(second.server)]);
    }
  });

  test("完整合法响应写入缓存；手动补译命中零新增请求且投影一致", async () => {
    const { tree } = englishTree(randomUUID());
    const { created, revision } = await projectWithTree("缓存命中工程", tree);
    const { server, calls } = controlledModelServer();
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const first = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(first.status).toBe("finished");
      if (first.status !== "finished") throw new Error("任务未完成。");
      expect(calls).toHaveLength(2);
      const entries = await fs.readdir(path.join(created.root, ".paper30min", "cache", "translation"));
      // 2 个正文单元＋1 个元数据请求（标题＋section）各一条完整合法缓存。
      expect(entries.filter((entry) => entry.endsWith(".json"))).toHaveLength(3);
      // 已提交译文清空后手动补译：全部命中缓存，零新增模型请求，译文与首轮一致。
      await fs.rm(path.join(created.root, ".paper30min", "revisions", revision.revisionId, "translations"), {
        recursive: true,
        force: true,
      });
      const second = await runProjectTranslation({
        root: created.root,
        language: "zh",
        config: modelConfig(endpoint),
        mode: "fill-gaps",
      });
      expect(second.status).toBe("finished");
      if (second.status !== "finished") throw new Error("补译未完成。");
      expect(calls).toHaveLength(2);
      expect(sentenceStatuses(second.projection)).toEqual(["ready", "ready"]);
      expect(second.projection.units).toEqual(first.projection.units);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("模型配置变化键隔离：换模型后不复用旧缓存，重新请求", async () => {
    const { tree } = englishTree(randomUUID());
    const { created, revision } = await projectWithTree("缓存键隔离工程", tree);
    const { server, calls } = controlledModelServer();
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(calls).toHaveLength(2);
      await fs.rm(path.join(created.root, ".paper30min", "revisions", revision.revisionId, "translations"), {
        recursive: true,
        force: true,
      });
      const otherConfig = modelConfig(endpoint);
      otherConfig.models[0].model = "other-translate";
      const second = await runProjectTranslation({
        root: created.root,
        language: "zh",
        config: otherConfig,
        mode: "fill-gaps",
      });
      expect(second.status).toBe("finished");
      expect(calls).toHaveLength(4);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("缓存损坏降级重新请求：已提交译文保持可读，缓存重建", async () => {
    const { tree } = englishTree(randomUUID());
    const { created, revision } = await projectWithTree("缓存损坏工程", tree);
    const { server, calls } = controlledModelServer();
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const first = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(first.status).toBe("finished");
      if (first.status !== "finished") throw new Error("任务未完成。");
      expect(calls).toHaveLength(2);
      const cacheDir = path.join(created.root, ".paper30min", "cache", "translation");
      for (const entry of await fs.readdir(cacheDir)) await fs.writeFile(path.join(cacheDir, entry), "{broken");
      // 损坏不影响已提交译文：离线读取仍 ready。
      const offline = await readTranslationProjection(created.root, revision.revisionId, "zh");
      expect(sentenceStatuses(offline)).toEqual(["ready", "ready"]);
      // 清空已提交译文模拟缺口；损坏条目使补译重新请求并重建缓存。
      await fs.rm(path.join(created.root, ".paper30min", "revisions", revision.revisionId, "translations"), {
        recursive: true,
        force: true,
      });
      const second = await runProjectTranslation({
        root: created.root,
        language: "zh",
        config: modelConfig(endpoint),
        mode: "fill-gaps",
      });
      expect(second.status).toBe("finished");
      expect(calls).toHaveLength(4);
      // 重建后的缓存再次命中：清空译文后补译零新增请求。
      await fs.rm(path.join(created.root, ".paper30min", "revisions", revision.revisionId, "translations"), {
        recursive: true,
        force: true,
      });
      const third = await runProjectTranslation({
        root: created.root,
        language: "zh",
        config: modelConfig(endpoint),
        mode: "fill-gaps",
      });
      expect(third.status).toBe("finished");
      expect(calls).toHaveLength(4);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("无效响应不写缓存：持续失败单元零缓存条目，成功单元与元数据正常缓存", async () => {
    const { tree } = englishTree(randomUUID());
    const { created } = await projectWithTree("无效响应缓存工程", tree);
    const failedUnitId = Object.keys(tree.units)[0];
    const { server, calls } = controlledModelServer({ failUnits: new Set([failedUnitId]) });
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const first = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(first.status).toBe("finished");
      if (first.status !== "finished") throw new Error("任务未完成。");
      expect(first.units.find((unit) => unit.unitId === failedUnitId)?.status).toBe("gap");
      const entries = await fs.readdir(path.join(created.root, ".paper30min", "cache", "translation"));
      // 失败单元（含自动补试）零缓存条目；成功单元＋元数据各一条。
      expect(entries.filter((entry) => entry.endsWith(".json"))).toHaveLength(2);
      expect(calls.filter((call) => call.unitId === failedUnitId)).toHaveLength(2);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("缓存不含凭据；凭据变化不影响命中与已提交译文", async () => {
    const { tree } = englishTree(randomUUID());
    const { created, revision } = await projectWithTree("缓存凭据工程", tree);
    const { server, calls } = controlledModelServer();
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      const cacheDir = path.join(created.root, ".paper30min", "cache", "translation");
      for (const entry of await fs.readdir(cacheDir)) {
        const raw = await fs.readFile(path.join(cacheDir, entry), "utf8");
        expect(raw).not.toContain("controlled-key");
        expect(raw).not.toContain("Authorization");
      }
      await fs.rm(path.join(created.root, ".paper30min", "revisions", revision.revisionId, "translations"), {
        recursive: true,
        force: true,
      });
      const rotated = modelConfig(endpoint);
      rotated.keys.default = "rotated-key";
      const second = await runProjectTranslation({
        root: created.root,
        language: "zh",
        config: rotated,
        mode: "fill-gaps",
      });
      expect(second.status).toBe("finished");
      expect(calls).toHaveLength(2);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });

  test("元数据响应缓存命中：标题/raw 重建零新增请求，损坏后重新请求", async () => {
    const { created, revision } = await metaProject("元数据缓存工程");
    const { server, calls } = metaModelServer();
    const endpoint = await startServer(server);
    process.env.PAPER30MIN_TEST_WINDOW = "hidden";
    try {
      const first = await runProjectTranslation({ root: created.root, language: "zh", config: modelConfig(endpoint) });
      expect(first.status).toBe("finished");
      if (first.status !== "finished") throw new Error("任务未完成。");
      expect(calls.filter((call) => call.kind === "meta")).toHaveLength(1);
      // 首轮论文标题已 ready：其投影作为缓存重建后的断言基准。
      const firstTitle = first.projection.paperTitle;
      expect(firstTitle).toMatchObject({ status: "ready", content: "译文：Progressive Reading" });
      await fs.rm(path.join(created.root, ".paper30min", "revisions", revision.revisionId, "translations"), {
        recursive: true,
        force: true,
      });
      const second = await runProjectTranslation({
        root: created.root,
        language: "zh",
        config: modelConfig(endpoint),
        mode: "fill-gaps",
      });
      expect(second.status).toBe("finished");
      if (second.status !== "finished") throw new Error("补译未完成。");
      // 元数据缓存命中：重建标题/section/raw 零新增 meta 请求。
      expect(calls.filter((call) => call.kind === "meta")).toHaveLength(1);
      expect(second.projection.paperTitle).toEqual(firstTitle);
      expect(second.projection.rawBlocks?.[0]).toMatchObject({ status: "ready", content: "译文：Quoted source line." });
      // 损坏全部缓存并清空译文：元数据重新请求（第二次），重建后投影一致。
      const cacheDir = path.join(created.root, ".paper30min", "cache", "translation");
      for (const entry of await fs.readdir(cacheDir)) await fs.writeFile(path.join(cacheDir, entry), "{broken");
      await fs.rm(path.join(created.root, ".paper30min", "revisions", revision.revisionId, "translations"), {
        recursive: true,
        force: true,
      });
      const third = await runProjectTranslation({
        root: created.root,
        language: "zh",
        config: modelConfig(endpoint),
        mode: "fill-gaps",
      });
      expect(third.status).toBe("finished");
      expect(calls.filter((call) => call.kind === "meta")).toHaveLength(2);
    } finally {
      delete process.env.PAPER30MIN_TEST_WINDOW;
      await stopServer(server);
    }
  });
});
