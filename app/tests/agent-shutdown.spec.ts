import { expect, test } from "@playwright/test";
import { createServer, type ServerResponse } from "node:http";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { AgentService } from "../src/main/agent-service";
import { ProjectService } from "../src/main/project-service";
import { createProject } from "../src/main/project-core";
import { defaultAgentSettings, type ChatSession } from "../src/shared/contracts";
import { mergeChatUpdate } from "../src/shared/chat-updates";

test("Pi 回首页仍能接收回复，应用退出时停止准备和流式，保留片段与排队输入", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-pi-close-"));
  const projects = new ProjectService(path.join(directory, "config.json"));
  const updates: ChatSession[] = [];
  const agent = new AgentService((event) => {
    const previous = updates.findLast((state) => state.root === event.root && state.id === event.id);
    const next = mergeChatUpdate(previous, event);
    if (!next) throw new Error("缺少会话快照");
    updates.push(next);
  }, projects);
  const requests: ServerResponse[] = [];
  const server = createServer((req, res) => {
    req.resume();
    requests.push(res);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(
      'data: {"id":"s","object":"chat.completion.chunk","model":"controlled","choices":[{"index":0,"delta":{"role":"assistant","content":"已收到"},"finish_reason":null}]}\n\n',
    );
  });
  const listening = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", listening.resolve);
  await listening.promise;
  const port = (server.address() as { port: number }).port;
  const config = { ...structuredClone(defaultAgentSettings), keys: { default: "fixture" }, unreadableKeys: [] };
  config.models[0].model = "controlled";
  config.services[0].baseUrl = `http://127.0.0.1:${port}/v1`;
  const noSettings = async (): Promise<never> => {
    throw new Error("会话管理不应读取模型设置");
  };
  const create = async (name: string) => {
    const { root } = await createProject({ parent: directory, name });
    return (await agent.dispatch({ type: "create", root }, noSettings)) as ChatSession;
  };
  const send = ({ root, id }: ChatSession, text: string) =>
    agent.dispatch({ type: "send", root, id, text }, async () => config);
  try {
    const a = await create("A");
    const b = await create("B");
    expect(await agent.dispatch({ type: "list", root: a.root }, noSettings)).toMatchObject([{ id: a.id }]);
    const waiting = Promise.withResolvers<void>();
    const settings = Promise.withResolvers<typeof config>();
    const delayed = agent.dispatch({ type: "send", root: a.root, id: a.id, text: "已撤销的消息" }, () => {
      waiting.resolve();
      return settings.promise;
    });
    await waiting.promise;
    await agent.dispatch({ type: "stop", root: a.root, id: a.id }, noSettings);
    settings.resolve(config);
    await expect(delayed).rejects.toThrow();
    expect(requests).toHaveLength(0);
    await send(a, "后台运行");
    await expect.poll(() => updates.findLast((state) => state.root === a.root)?.messages.at(-1)?.text).toBe("已收到");
    await projects.dispatch({ type: "closeProject", root: a.root });
    await expect(send(a, "关闭后拒绝新消息")).rejects.toThrow();
    await send(b, "等待退出");
    await expect.poll(() => updates.findLast((state) => state.root === b.root)?.messages.at(-1)?.text).toBe("已收到");
    await send(b, "排队输入");
    expect(requests[0].destroyed).toBe(false);
    const reading = Promise.withResolvers<void>();
    const release = Promise.withResolvers<typeof config>();
    const pending = agent.dispatch({ type: "send", root: b.root, id: b.id, text: "尚未批准的输入" }, () => {
      reading.resolve();
      return release.promise;
    });
    await reading.promise;
    const closing = agent.close();
    release.resolve(config);
    await expect(pending).rejects.toThrow();
    await closing;
    await expect.poll(() => requests[0].destroyed).toBe(true);
    await expect.poll(() => requests[1].destroyed).toBe(true);
    await expect(send(b, "迟到输入")).rejects.toThrow();
    expect(requests).toHaveLength(2);
    const reader = new AgentService(() => undefined, projects);
    try {
      const restored = (await reader.dispatch({ type: "open", root: b.root, id: b.id }, noSettings)) as ChatSession;
      expect(restored.busy).toBe(false);
      expect(restored.messages).toContainEqual(
        expect.objectContaining({ role: "assistant", text: "已收到", status: "aborted" }),
      );
      expect(restored.messages.at(-1)?.text).toContain("排队输入");
      expect(requests).toHaveLength(2);
    } finally {
      await reader.close();
    }
  } finally {
    await agent.close();
    await projects.close();
    server.closeAllConnections();
    server.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});
