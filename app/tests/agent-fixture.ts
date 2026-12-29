import { createServer } from "node:http";
import { commitRevision } from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import type { AgentSettings } from "../src/shared/contracts";
import type { DocumentTree } from "../src/shared/document/tree";
import { page } from "./desktop-fixture";

export interface Request {
  messages: { role: string; content: string | { text: string }[] }[];
  tools: { function: { name: string } }[];
}

export type ToolCall =
  | { targetId?: string; revisionId: string; offset?: number }
  | { path: string; page?: number }
  | { tool: string; args: Record<string, unknown> };

export function messageText({ content }: Request["messages"][number]) {
  return typeof content === "string" ? content : content.map((part) => part.text).join("");
}

function translate(request: Request, prefix: string) {
  const input = JSON.parse(messageText(request.messages.find((message) => message.role === "user")!));
  if (input.unit)
    return JSON.stringify({
      unitId: input.unit.unitId,
      sentences: input.unit.sentences.map((sentence: { sentenceId: string; content: string }) => ({
        ...sentence,
        content: prefix + sentence.content,
      })),
    });
  return JSON.stringify({ paperTitle: input.paperTitle, sections: input.sections, rawBlocks: input.rawBlocks });
}

export type Reply = ToolCall | ToolCall[] | ((request: Request) => ToolCall) | undefined;

export async function model(answers: Reply[] = [], hold?: Promise<void>) {
  const requests: Request[] = [];
  const translations: Request[] = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const part of request) raw += part;
    const payload: Request & { model: string } = JSON.parse(raw);
    const chat = !!payload.tools?.length;
    (chat ? requests : translations).push(payload);
    const answer = chat ? answers.shift() : undefined;
    const reply = typeof answer === "function" ? answer(payload) : answer;
    const calls = reply ? (Array.isArray(reply) ? reply : [reply]) : [];
    const delta = calls.length
      ? {
          tool_calls: calls.map((call, index) => ({
            index,
            id: "read-" + requests.length + "-" + index,
            type: "function",
            function: {
              name:
                "tool" in call ? call.tool : "page" in call ? "read_pdf" : "path" in call ? "read" : "read_document",
              arguments: JSON.stringify("tool" in call ? call.args : call),
            },
          })),
        }
      : { content: chat ? "已完成讨论" : translate(payload, payload.model === "controlled" ? "受控译文" : "修订译文") };
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const chunk = (delta: object, finish_reason: string | null) =>
      "data: " +
      JSON.stringify({ id: "reading", model: "controlled", choices: [{ index: 0, delta, finish_reason }] }) +
      "\n\n";
    response.write(chunk(delta, null));
    if (chat && hold) await hold;
    response.end(chunk({}, calls.length ? "tool_calls" : "stop") + "data: [DONE]\n\n");
  });
  const ready = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", ready.resolve);
  await ready.promise;
  const port = (server.address() as { port: number }).port;
  await page.evaluate(async (port) => {
    const settings = await window.desktop.agent<AgentSettings>({ type: "settings" });
    settings.services[0].baseUrl = `http://127.0.0.1:${port}/v1`;
    settings.models[0].model = "controlled";
    settings.models[0].vision = true;
    await window.desktop.agent({ type: "saveSettings", settings, apiKey: "controlled-chat" });
  }, port);
  return {
    requests,
    translations,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

export async function publish(root: string, sourceSnapshotId: string, tree: DocumentTree) {
  const document = Buffer.from(JSON.stringify(tree));
  const { revisionId } = await commitRevision({
    root,
    sourceSnapshotId,
    baseRevision: null,
    files: {
      "document.json": document,
      "source-base.json": document,
      "tombstones.json": Buffer.from("[]"),
      "changeset.json": Buffer.from('{"baseRevision":null}'),
    },
  });
  await releaseProjectWriter(root);
  return revisionId;
}
