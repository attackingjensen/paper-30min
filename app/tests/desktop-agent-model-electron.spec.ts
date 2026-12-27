import { test, expect } from "@playwright/test";
import path from "node:path";
import { createServer, type Server } from "node:http";
import type { AgentSettings, ChatSession } from "../src/shared/contracts";
import { sandbox, desktop, page, fixture, create, launch, registerDesktopFixture } from "./desktop-fixture";

registerDesktopFixture();

test.describe("多服务模型", () => {
  let requests: { path: string; key: string; model: string; reasoningEffort: string | undefined }[];
  let held: PromiseWithResolvers<void>;
  let server: Server;

  test.beforeEach(async () => {
    requests = [];
    held = Promise.withResolvers<void>();
    server = createServer(async (request, response) => {
      let raw = "";
      for await (const part of request) raw += part;
      const body: unknown = JSON.parse(raw);
      if (!body || typeof body !== "object" || !("model" in body) || typeof body.model !== "string") {
        throw new Error("受控模型请求缺少字符串 model");
      }
      const model = body.model;
      const reasoningEffort =
        "reasoning_effort" in body && typeof body.reasoning_effort === "string" ? body.reasoning_effort : undefined;
      const enableThinking = "enable_thinking" in body && body.enable_thinking === true;
      requests.push({
        path: request.url ?? "",
        key: request.headers.authorization ?? "",
        model,
        reasoningEffort,
      });
      if (model === "ultra-d") {
        response.writeHead(400, { "Content-Type": "application/json" });
        response.end(
          JSON.stringify({
            error: { message: "unsupported reasoning_effort ultra" },
          }),
        );
        return;
      }
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      const emit = (delta: object, finish_reason: string | null = null) =>
        response.write(
          `data: ${JSON.stringify({
            id: "multi",
            object: "chat.completion.chunk",
            model,
            choices: [{ index: 0, delta, finish_reason }],
          })}\n\n`,
        );
      if (model === "reasoning-b") {
        emit({ reasoning_content: "先核对证据。" });
        await held.promise;
      } else if (enableThinking) emit({ reasoning_content: "继续分析。" });
      emit({ content: `来自 ${model}` });
      emit({}, "stop");
      response.end("data: [DONE]\n\n");
    });
    const listening = Promise.withResolvers<void>();
    server.listen(0, "127.0.0.1", listening.resolve);
    await listening.promise;
    const address = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    await create(fixture, path.join(sandbox, "projects"), "多模型工程");
    await page.evaluate(
      async ({ address }) => {
        const settings = await window.desktop.agent<AgentSettings>({
          type: "settings",
        });
        await window.desktop.agent({
          type: "saveSettings",
          settings: {
            ...settings,
            services: [
              {
                id: "one",
                name: "共享服务",
                api: "openai-completions",
                baseUrl: `${address}/one`,
                hasKey: false,
              },
              {
                id: "two",
                name: "独立服务",
                api: "openai-completions",
                baseUrl: `${address}/two`,
                hasKey: false,
              },
            ],
            models: [
              {
                id: "a",
                serviceId: "one",
                name: "模型 A",
                model: "answer-a",
                contextWindow: 64000,
                maxTokens: 1024,
                availableThinking: ["off", "low"],
                thinking: "off",
              },
              {
                id: "b",
                serviceId: "one",
                name: "模型 B",
                model: "reasoning-b",
                contextWindow: 64000,
                maxTokens: 1024,
                availableThinking: ["off", "low"],
                thinking: "low",
              },
              {
                id: "c",
                serviceId: "two",
                name: "模型 C",
                model: "answer-c",
                contextWindow: 64000,
                maxTokens: 1024,
                availableThinking: ["off"],
                thinking: "off",
              },
              {
                id: "d",
                serviceId: "one",
                name: "模型 D",
                model: "ultra-d",
                contextWindow: 64000,
                maxTokens: 1024,
                availableThinking: ["off", "ultra"],
                thinking: "ultra",
              },
              {
                id: "e",
                serviceId: "one",
                name: "模型 E",
                model: "xhigh-e",
                contextWindow: 64000,
                maxTokens: 1024,
                availableThinking: ["off", "xhigh"],
                thinking: "xhigh",
              },
              {
                id: "f",
                serviceId: "one",
                name: "模型 F",
                model: "max-f",
                contextWindow: 64000,
                maxTokens: 1024,
                availableThinking: ["off", "max"],
                thinking: "max",
              },
            ],
            selectedModelId: "a",
          },
          apiKeys: { one: "shared-secret", two: "isolated-secret" },
        });
      },
      { address },
    );
    await page.getByRole("button", { name: "模型设置", exact: true }).click();
    await expect(page.locator(".agent-service-choice")).toHaveCount(2);
    await expect(page.locator(".agent-model-row")).toHaveCount(5);
    await page.getByRole("button", { name: "返回工作台" }).click();
  });

  test.afterEach(async () => {
    held.resolve();
    server.closeAllConnections();
    const closed = Promise.withResolvers<void>();
    server.close(() => closed.resolve());
    await closed.promise;
  });

  test("UI Agent 窄窗键盘选择模型、切换多个附件并保留草稿", { tag: "@good" }, async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 560, height: 780 });
    await page.getByRole("button", { name: "展开 Agent", exact: true }).click();
    const input = page.getByLabel("Agent 消息");
    const composer = page.locator(".composer");
    await input.click();
    await expect(input).toHaveCSS("outline-style", "none");
    await expect(composer).toHaveCSS("outline-style", "solid");
    await expect(composer).toHaveCSS("outline-width", "2px");
    await expect(composer).toHaveCSS("border-radius", "10px");
    await input.fill("这条消息还没写完");
    const model = page.getByRole("button", { name: "选择模型", exact: true });
    const attachments = page.getByRole("button", { name: "附件", exact: true });
    for (const trigger of [attachments, model, page.getByLabel("思考等级")]) {
      await expect(trigger).toBeInViewport({ ratio: 1 });
      await expect(trigger).toHaveCSS("font-size", "13px");
      await expect(trigger).toHaveCSS("border-radius", "6px");
    }
    await model.click();
    const menu = page.getByRole("dialog", { name: "选择模型" });
    await expect(menu).toBeInViewport({ ratio: 1 });
    const left = (await attachments.boundingBox())!.x;
    const modelMenu = (await menu.boundingBox())!;
    expect(modelMenu.x).toBeCloseTo(left, 0);
    const search = menu.getByLabel("搜索模型");
    await expect(search).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(menu.getByRole("button", { name: "关闭选择模型" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(model).toBeFocused();
    await expect(model).toHaveCSS("outline-width", "2px");
    await expect(composer).toHaveCSS("outline-style", "none");
    await expect(model).toHaveText("模型 A");
    await model.click();
    await expect(search).toBeFocused();
    await model.click();
    await expect(menu).toBeHidden();
    await model.click();
    await expect(search).toBeFocused();
    await search.fill("模型 B");
    await page.keyboard.press("ArrowDown");
    const next = menu.getByRole("button", { name: /模型 B.*共享服务/ });
    await expect(next).toBeFocused();
    await expect(next).toHaveCSS("height", "36px");
    await expect(next).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Enter");
    await expect(model).toHaveText("模型 B");
    await expect(model).toBeFocused();

    await attachments.click();
    const picker = page.getByRole("dialog", { name: "附件" });
    await expect(picker).toBeInViewport({ ratio: 1 });
    const attachmentMenu = (await picker.boundingBox())!;
    expect(attachmentMenu.x).toBeCloseTo(left, 0);
    expect(attachmentMenu.width).toBeCloseTo(modelMenu.width, 0);
    const paper = picker.getByRole("button", { name: /paper\.pdf/ });
    const skill = picker.getByRole("button", { name: /记忆卡片/ });
    await paper.click();
    await expect(paper).toHaveCSS("height", "36px");
    await expect(page.getByRole("button", { name: /移除 .*paper\.pdf/ })).toBeVisible();
    await skill.click();
    await expect(paper).toHaveAttribute("aria-pressed", "true");
    await expect(skill).toHaveAttribute("aria-pressed", "true");
    await paper.click();
    await expect(paper).toHaveAttribute("aria-pressed", "false");
    await page.keyboard.press("Escape");
    await expect(attachments).toBeFocused();
    await expect(page.getByRole("button", { name: "移除 记忆卡片" })).toBeVisible();
    await expect(page.getByRole("button", { name: /移除 .*paper\.pdf/ })).toHaveCount(0);
    await expect(input).toHaveValue("这条消息还没写完");
    await page.getByRole("button", { name: /Skill.*记忆卡片/ }).click();
    await expect(page.getByRole("region", { name: "附件预览" })).toContainText("# 记忆卡片");
    await expect(page.getByRole("button", { name: "发送消息" })).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "移除 记忆卡片" }).click();
    await expect(page.getByRole("region", { name: "附件预览" })).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(requests).toHaveLength(0);
  });

  test("UI Agent 无匹配的 @ 不误发，文档预览和草稿跟随会话", { tag: "@good" }, async () => {
    const createSession = page.getByRole("button", { name: "新会话", exact: true });
    const sessions = page.getByLabel("会话", { exact: true });
    const input = page.getByLabel("Agent 消息");
    await createSession.click();
    const first = await sessions.inputValue();
    await input.fill("核对 @查无此项");
    const choices = page.getByRole("listbox", { name: "选择文档或 Skill" });
    await expect(choices).toContainText("没有匹配材料");
    await input.press("Enter");
    await expect(input).toHaveValue("核对 @查无此项");
    await input.fill("核对 @paper.pdf");
    await expect(choices.getByRole("option")).toHaveCount(1);
    await input.press("Enter");
    await expect(input).toHaveValue("核对 ");
    const paper = page.getByRole("button", { name: /文档.*paper\.pdf/ });
    await paper.click();
    const preview = page.getByRole("region", { name: "附件预览" });
    await expect(preview).toContainText("paper.pdf");
    await createSession.click();
    await expect(sessions).not.toHaveValue(first);
    await expect(input).toHaveValue("");
    await expect(preview).toBeHidden();
    await expect(paper).toBeHidden();
    await sessions.selectOption(first);
    await page.getByRole("button", { name: "收起 Agent" }).click();
    await page.getByRole("button", { name: "展开 Agent" }).click();
    await page.getByRole("button", { name: "模型设置", exact: true }).click();
    await page.getByRole("button", { name: "返回工作台" }).click();
    await expect(input).toHaveValue("核对 ");
    await expect(paper).toBeVisible();
    await input.fill("核对 结尾");
    await input.press("ArrowLeft");
    await input.press("ArrowLeft");
    await page.keyboard.insertText("@paper.pdf");
    await expect(choices.getByRole("option")).toHaveCount(1);
    await input.press("Enter");
    await expect(choices).toBeHidden();
    await page.keyboard.insertText("论文");
    await expect(input).toHaveValue("核对 论文结尾");
    await expect(paper).toHaveCount(1);
    await expect(page.locator(".chat-message")).toHaveCount(0);
    expect(requests).toHaveLength(0);
    await input.press("Enter");
    await expect(page.locator(".chat-message.assistant")).toContainText("来自 answer-a");
    expect(requests).toHaveLength(1);
  });

  test("模型选择、思考流与切换期间补充", async () => {
    await page.getByRole("button", { name: "选择模型" }).click();
    await page.getByLabel("搜索模型").fill("模型 B");
    await page.screenshot({ path: "test-results/models-menu.png" });
    await page.getByRole("button", { name: /模型 B.*共享服务/ }).click();
    await expect(page.getByLabel("思考等级")).toHaveValue("low");
    await page.getByLabel("Agent 消息").fill("第一轮");
    await page.getByRole("button", { name: "发送消息" }).click();
    await expect(page.locator(".thinking-card")).toBeVisible();
    const stop = page.getByRole("button", { name: "停止回复", exact: true });
    const supplement = page.getByRole("button", { name: "补充消息", exact: true });
    await expect(stop).toBeVisible();
    const stopGeometry = await stop.evaluate((element) => {
      const style = getComputedStyle(element);
      return { width: style.width, height: style.height, borderRadius: style.borderTopLeftRadius };
    });
    const supplementGeometry = await supplement.evaluate((element) => {
      const style = getComputedStyle(element);
      return { width: style.width, height: style.height, borderRadius: style.borderTopLeftRadius };
    });
    expect(stopGeometry).toEqual(supplementGeometry);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator(".process-chevron").first()).toHaveCSS("transition-property", "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.locator(".thinking-card summary").click();
    await expect(page.locator(".thinking-content")).toHaveText("先核对证据。");
    await page.screenshot({ path: "test-results/thinking-expanded.png" });
    await page.getByRole("button", { name: "选择模型" }).click();
    await page.getByLabel("搜索模型").fill("模型 A");
    await page.getByRole("button", { name: /模型 A.*共享服务/ }).click();
    await page.getByLabel("Agent 消息").fill("切换期间补充");
    await page.getByRole("button", { name: "补充消息" }).click();
    await expect(page.getByRole("alert")).toContainText("等待当前回复完成");
    held.resolve();
    await expect(stop).toHaveCount(0);
    await page.getByLabel("Agent 消息").fill("第二轮");
    await page.getByRole("button", { name: "发送消息" }).click();
    await expect(page.locator(".chat-message.assistant")).toHaveCount(2);
    expect(requests.map((r) => [r.path, r.key, r.model])).toEqual([
      ["/one/chat/completions", "Bearer shared-secret", "reasoning-b"],
      ["/one/chat/completions", "Bearer shared-secret", "answer-a"],
    ]);
    expect(requests[0].reasoningEffort).toBe("low");
    await expect(page.locator(".thinking-card")).toHaveCount(1);
  });

  test("服务密钥与思考等级按所选模型路由", async () => {
    await page.getByRole("button", { name: "选择模型" }).click();
    await page.getByLabel("搜索模型").fill("模型 C");
    await page.getByRole("button", { name: /模型 C.*独立服务/ }).click();
    await page.getByLabel("Agent 消息").fill("第三轮");
    await page.getByRole("button", { name: "发送消息" }).click();
    await expect(page.locator(".chat-message.assistant")).toHaveCount(1);
    expect(requests[0].key).toBe("Bearer isolated-secret");
    expect(requests[0].path).toBe("/two/chat/completions");
    await expect(page.locator(".thinking-card")).toHaveCount(0);
    await page.getByRole("button", { name: "选择模型" }).click();
    await page.getByLabel("搜索模型").fill("模型 D");
    await page.getByRole("button", { name: /模型 D.*共享服务/ }).click();
    await page.getByLabel("Agent 消息").fill("测试 ultra");
    await page.getByRole("button", { name: "发送消息" }).click();
    await expect(page.getByRole("alert")).toContainText("模型请求失败");
    expect(requests[1].reasoningEffort).toBe("ultra");
    expect(requests).toHaveLength(2);
    for (const [name, level] of [
      ["模型 E", "xhigh"],
      ["模型 F", "max"],
    ]) {
      await page.getByRole("button", { name: "选择模型" }).click();
      await page.getByLabel("搜索模型").fill(name);
      await page.getByRole("button", { name: new RegExp(`${name}.*共享服务`) }).click();
      await page.getByLabel("Agent 消息").fill(`测试 ${level}`);
      await page.getByRole("button", { name: "发送消息" }).click();
      await expect(page.locator(".chat-message.assistant").last()).toContainText(`来自 ${level}-`);
      expect(requests.at(-1)?.reasoningEffort).toBe(level);
    }
  });

  test("思考内容在会话重开和分支中保留", async () => {
    await page.getByRole("button", { name: "选择模型" }).click();
    await page.getByLabel("搜索模型").fill("模型 B");
    await page.getByRole("button", { name: /模型 B.*共享服务/ }).click();
    await page.getByLabel("Agent 消息").fill("第一轮");
    await page.getByRole("button", { name: "发送消息" }).click();
    await expect(page.locator(".thinking-card")).toBeVisible();
    held.resolve();
    await expect(page.locator(".chat-message.assistant")).toContainText("来自 reasoning-b");
    const sessionId = await page.getByLabel("会话", { exact: true }).inputValue();
    await desktop.close();
    await launch();
    const sessions = await page.evaluate(
      async ({ root, sessionId }) =>
        window.desktop.agent<ChatSession>({
          type: "open",
          root,
          id: sessionId,
        }),
      { root: path.join(sandbox, "projects", "多模型工程"), sessionId },
    );
    expect(sessions.messages.some((message) => message.thinking === "先核对证据。")).toBe(true);
    const firstReply = sessions.messages.find((message) => message.thinking === "先核对证据。")!;
    const branch = await page.evaluate(
      async ({ root, sessionId, messageId }) =>
        window.desktop.agent<ChatSession>({
          type: "branch",
          root,
          id: sessionId,
          messageId,
        }),
      {
        root: path.join(sandbox, "projects", "多模型工程"),
        sessionId,
        messageId: firstReply.id,
      },
    );
    expect(branch.messages.some((message) => message.thinking === "先核对证据。")).toBe(true);
  });
});
