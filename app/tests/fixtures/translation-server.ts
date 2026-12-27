import { createServer, type Server } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import type { AgentSettings } from "../../src/shared/contracts";

export function controlledServer(options: {
  chatHold?: Promise<void> | Map<string, Promise<void>>;
  hold?: Promise<void>;
  holdUnit?: Map<string, Promise<void>>;
  failUnit?: string;
  prefix?: string;
}) {
  const prefix = options.prefix ?? "译文：";
  const calls: string[] = [];
  const metaCalls: string[] = [];
  const chatModels: string[] = [];
  const chatCalls: string[] = [];
  const interrupted: string[] = [];
  const translationModels: string[] = [];
  const directions: string[] = [];
  const firstChunk: number[] = [];
  const server: Server = createServer(async (request, response) => {
    let raw = "";
    for await (const part of request) raw += part;
    const body = JSON.parse(raw) as {
      model: string;
      tools?: unknown[];
      messages: Array<{ role: string; content: string | Array<{ type: string; text: string }> }>;
    };
    const track = (id: string) =>
      response.once("close", () => {
        if (!response.writableEnded) interrupted.push(id);
      });
    if (body.tools?.length && options.chatHold) {
      const content = body.messages.findLast((message) => message.role === "user")?.content;
      if (!content) throw new Error("受控会话缺少 user 消息");
      const text =
        typeof content === "string"
          ? content
          : content
              .filter((part) => part.type === "text")
              .map((part) => part.text)
              .join("");
      chatCalls.push(text);
      track(text);
      chatModels.push(body.model);
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      const chunk = (delta: object, finish_reason: string | null) =>
        "data: " +
        JSON.stringify({
          id: "c",
          object: "chat.completion.chunk",
          model: body.model,
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        "\n\n";
      firstChunk.push(Date.now());
      const hold = options.chatHold;
      const keyed = hold instanceof Map;
      response.write(
        chunk({ role: "assistant", content: keyed ? "回复" + text : "并发回复" + chatModels.length }, null),
      );
      await (keyed ? hold.get(text) : hold);
      response.end(chunk({ content: "已完成" }, null) + chunk({}, "stop") + "data: [DONE]\n\n");
      return;
    }
    translationModels.push(body.model);
    const userMessage = body.messages.find((message) => message.role === "user");
    if (typeof userMessage?.content !== "string") throw new Error("受控请求缺少 user 消息");
    const prompt = JSON.parse(userMessage.content) as {
      sourceLanguage: string;
      targetLanguage: string;
      unit?: { unitId: string; sentences: Array<{ sentenceId: string; content: string }> };
      paperTitle?: string | null;
      sections?: Array<{ sectionId: string; title: string }>;
      rawBlocks?: Array<{ blockId: string; text: string }>;
    };
    directions.push(`${prompt.sourceLanguage}-${prompt.targetLanguage}`);
    if (!prompt.unit) {
      metaCalls.push("meta");
      if (options.hold) await options.hold;
      const metaContent = JSON.stringify({
        paperTitle: prompt.paperTitle == null ? null : `${prefix}${prompt.paperTitle}`,
        sections: (prompt.sections ?? []).map((section) => ({
          sectionId: section.sectionId,
          title: `${prefix}${section.title}`,
        })),
        rawBlocks: (prompt.rawBlocks ?? []).map((block) => ({
          blockId: block.blockId,
          text: `${prefix}${block.text}`,
        })),
      });
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.write(
        `data: ${JSON.stringify({ id: "t", object: "chat.completion.chunk", model: "controlled-translate", choices: [{ index: 0, delta: { content: metaContent }, finish_reason: null }] })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({ id: "t", object: "chat.completion.chunk", model: "controlled-translate", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
      );
      response.end("data: [DONE]\n\n");
      return;
    }
    calls.push(prompt.unit.unitId);
    track(prompt.unit.unitId);
    if (options.hold) await options.hold;
    const unitHold = options.holdUnit?.get(prompt.unit.unitId);
    if (unitHold) await unitHold;
    if (options.failUnit === prompt.unit.unitId) {
      response.writeHead(500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: { message: "受控单元失败" } }));
      return;
    }
    const content = JSON.stringify({
      unitId: prompt.unit.unitId,
      sentences: prompt.unit.sentences.map((sentence) => ({
        sentenceId: sentence.sentenceId,
        content: `${prefix}${sentence.content}`,
      })),
    });
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.write(
      `data: ${JSON.stringify({ id: "t", object: "chat.completion.chunk", model: "controlled-translate", choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`,
    );
    response.write(
      `data: ${JSON.stringify({ id: "t", object: "chat.completion.chunk", model: "controlled-translate", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
    );
    response.end("data: [DONE]\n\n");
  });
  return { server, calls, metaCalls, chatModels, chatCalls, interrupted, translationModels, directions, firstChunk };
}

export async function configureTranslationModel(
  page: Page,
  endpoint: string,
  model = "controlled-translate",
  serviceName = "受控翻译服务",
) {
  await page.evaluate(
    async ({ url, modelName, serviceName }) => {
      const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
      await window.desktop.agent({
        type: "saveSettings",
        apiKey: "controlled-key",
        settings: {
          ...settings,
          services: settings.services.map((service) => ({ ...service, name: serviceName, baseUrl: url })),
          models: settings.models.map((entry) => ({ ...entry, model: modelName })),
        },
      });
    },
    { url: endpoint, modelName: model, serviceName },
  );
}

export async function startServer(server: Server) {
  const listening = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", listening.resolve);
  await listening.promise;
  return `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
}

export async function stopServer(server: Server) {
  server.closeAllConnections();
  const closed = Promise.withResolvers<void>();
  server.close(() => closed.resolve());
  await closed.promise;
}

export async function importTranslationService(page: Page, root: string) {
  const hold = Promise.withResolvers<void>();
  const fixture = controlledServer({ hold: hold.promise });
  const revisions: Array<string | null> = [];
  const manifest = path.join(root, "paper30min.json");
  fixture.server.on("request", () => {
    revisions.push(existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")).paper.currentRevision : null);
  });
  const endpoint = await startServer(fixture.server);
  try {
    await configureTranslationModel(page, endpoint);
  } catch (error) {
    await stopServer(fixture.server);
    throw error;
  }
  return {
    ...fixture,
    revisions,
    release: hold.resolve,
    close() {
      hold.resolve();
      return stopServer(fixture.server);
    },
  };
}
