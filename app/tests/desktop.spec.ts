import { test, expect } from "@playwright/test";
import * as fs from "node:fs/promises";
import path from "node:path";
import type { AgentSettings } from "../src/shared/contracts";
import { sandbox, desktop, page, launch, registerDesktopFixture } from "./desktop-fixture";
registerDesktopFixture();

test("解析设置加密保存 Token，损坏配置可清除恢复", async () => {
  const endpoint = "https://paddleocr.aistudio-app.com/api/v2/ocr/jobs";
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "解析模型", exact: true }).click();
  await page.getByLabel("百度任务地址", { exact: true }).fill(endpoint);
  const token = page.getByLabel("百度 Token", { exact: true });
  await token.fill("desktop-parsing-secret");
  await page.getByRole("button", { name: "保存解析配置" }).click();
  await expect(page.getByRole("status")).toContainText("解析配置已保存");
  await page.screenshot({ path: "test-results/parsing-settings.png" });
  await page.setViewportSize({ width: 650, height: 850 });
  await page.screenshot({ path: "test-results/parsing-settings-narrow.png", animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 960 });
  const configured = page.getByText("已配置", { exact: true });
  await expect(configured).toBeVisible();
  const savedColor = await configured.evaluate((el) => getComputedStyle(el).color);
  await token.fill("replacement");
  const pending = page.getByText("待保存", { exact: true });
  await expect(pending).toBeVisible();
  await expect(pending).not.toHaveCSS("color", savedColor);
  await token.clear();
  await expect(configured).toHaveCSS("color", savedColor);
  expect(await fs.readFile(path.join(sandbox, "profile/parsing-settings.json"), "utf8")).not.toContain(
    "desktop-parsing-secret",
  );
  await fs.writeFile(path.join(sandbox, "profile/parsing-settings.json"), "damaged");
  await page.getByRole("button", { name: "返回论文库", exact: true }).click();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "解析模型", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("解析配置无法读取");
  await page.getByRole("button", { name: "清除百度 Token", exact: true }).click();
  await page.getByRole("button", { name: "保存解析配置" }).click();
  await expect(page.getByRole("status")).toContainText("解析配置已保存");
});

test("Exa 密钥设置支持加密保存、重开、独立恢复与清除", async () => {
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "Agent 模型", exact: true }).click();
  await expect(page.getByLabel("Exa API key", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "编辑模型 新模型" }).click();
  await page.getByLabel("模型名称").fill("search-test");
  await page.getByRole("button", { name: "保存配置" }).click();
  await expect(page.getByRole("status")).toHaveText("已保存");
  await page.getByRole("button", { name: "Agent 网络搜索", exact: true }).click();
  const keyInput = page.getByLabel("Exa API key", { exact: true });
  await expect(keyInput).toHaveAttribute("placeholder", "未配置，使用免费服务");
  await keyInput.fill("exa-settings-secret");
  await page.getByRole("button", { name: "保存配置" }).click();
  await expect(page.getByRole("status")).toHaveText("已保存");
  await expect(keyInput).toHaveValue("");
  const file = path.join(sandbox, "profile", "agent-settings.json");
  expect(await fs.readFile(file, "utf8")).not.toContain("exa-settings-secret");
  await page.evaluate(() => window.desktop.agent({ type: "selectModel", modelId: "default" }));
  await desktop.close();
  await launch();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "Agent 网络搜索", exact: true }).click();
  await expect(page.getByLabel("Exa API key", { exact: true })).toHaveAttribute("placeholder", "已保存，留空保留");
  const publicSettings = await page.evaluate(() => window.desktop.agent<AgentSettings>({ type: "settings" }));
  expect(publicSettings.search?.hasKey).toBe(true);
  expect(JSON.stringify(publicSettings)).not.toContain("exa-settings-secret");
  await desktop.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(560, 760));
  await page.getByLabel("Exa API key", { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/ste100-settings-narrow.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await desktop.close();
  const stored = JSON.parse(await fs.readFile(file, "utf8"));
  stored.encryptedExaKey = "broken-key";
  stored.encryptedKeys.default = "broken-model-key";
  await fs.writeFile(file, JSON.stringify(stored));
  await launch();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "Agent 网络搜索", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Exa 密钥无法读取");
  await page.getByLabel("移除 Exa 密钥").check();
  await page.getByRole("button", { name: "保存配置" }).click();
  await expect(page.getByRole("status")).toHaveText("已保存");
  await expect(page.getByLabel("Exa API key", { exact: true })).toHaveAttribute("placeholder", "未配置，使用免费服务");
  expect(JSON.parse(await fs.readFile(file, "utf8")).encryptedExaKey).toBeUndefined();
  expect(JSON.parse(await fs.readFile(file, "utf8")).encryptedKeys.default).toBe("broken-model-key");
  await page.getByRole("button", { name: "Agent 模型", exact: true }).click();
  await expect(page.getByText("此密钥无法读取，请替换或移除。")).toBeVisible();
  await page.getByLabel("API 密钥", { exact: true }).fill("recovered-model-key");
  await page.getByRole("button", { name: "保存配置" }).click();
  await expect(page.getByRole("status")).toHaveText("已保存");
  await expect(page.getByText("此密钥无法读取，请替换或移除。")).toHaveCount(0);
});

test("旧单模型配置读取后保留加密密钥", async () => {
  const encryptedKey = await desktop.evaluate(({ safeStorage }) =>
    safeStorage.encryptString("legacy-secret").toString("base64"),
  );
  await desktop.close();
  const file = path.join(sandbox, "profile", "agent-settings.json");
  await fs.writeFile(
    file,
    JSON.stringify({
      api: "openai-completions",
      baseUrl: "https://example.com/v1",
      model: "legacy-model",
      contextWindow: 32000,
      maxTokens: 1024,
      proxy: "direct",
      proxyUrl: "",
      encryptedKey,
    }),
  );
  await launch();
  const before = await page.evaluate(() => window.desktop.agent<AgentSettings>({ type: "settings" }));
  expect(before.services[0].hasKey).toBe(true);
  expect(before.models[0].model).toBe("legacy-model");
  expect(JSON.parse(await fs.readFile(file, "utf8")).formatVersion).toBeUndefined();
  await page.evaluate(async (settings) => window.desktop.agent({ type: "saveSettings", settings }), before);
  const stored = JSON.parse(await fs.readFile(file, "utf8"));
  expect(stored.formatVersion).toBe(2);
  expect(stored.encryptedKeys.default).toBeTruthy();
  expect(JSON.stringify(stored)).not.toContain("legacy-secret");
});

test("模型设置在服务和模型间保留草稿并在重开后显示保存结果", async () => {
  await page.evaluate(async () => {
    const original = await window.desktop.agent<AgentSettings>({
      type: "settings",
    });
    await window.desktop.agent({
      type: "saveSettings",
      settings: {
        ...original,
        services: [
          {
            id: "a",
            name: "服务 A",
            api: "openai-completions",
            baseUrl: "https://a.example/v1",
            hasKey: false,
          },
          {
            id: "b",
            name: "服务 B",
            api: "openai-completions",
            baseUrl: "https://b.example/v1",
            hasKey: false,
          },
        ],
        models: [
          {
            id: "a1",
            serviceId: "a",
            name: "模型 A",
            model: "a-model",
            contextWindow: 32000,
            maxTokens: 1024,
            availableThinking: ["off"],
            thinking: "off",
          },
          {
            id: "a2",
            serviceId: "a",
            name: "备用模型",
            model: "spare-model",
            contextWindow: 32000,
            maxTokens: 1024,
            availableThinking: ["off"],
            thinking: "off",
          },
          {
            id: "b1",
            serviceId: "b",
            name: "模型 B",
            model: "b-model",
            contextWindow: 64000,
            maxTokens: 2048,
            availableThinking: ["off"],
            thinking: "off",
          },
        ],
        selectedModelId: "a1",
      },
    });
  });
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "Agent 模型", exact: true }).click();
  await page.getByLabel("模型端点").fill("https://a-updated.example/v1");
  await page.getByLabel("API 密钥", { exact: true }).fill("secret-a");
  await page.getByRole("button", { name: "编辑模型 模型 A" }).click();
  await page.getByLabel("模型显示名称").fill("模型 A 已编辑");
  await page.getByLabel("上下文预算", { exact: true }).fill("");

  await page.getByRole("button", { name: "选择服务 服务 B" }).click();
  await page.getByLabel("模型端点").fill("https://b-updated.example/v1");
  await page.getByLabel("API 密钥", { exact: true }).fill("secret-b");
  await page.getByRole("button", { name: "编辑模型 模型 B" }).click();
  await page.getByLabel("模型名称").fill("b-model-updated");
  await page.getByRole("button", { name: "保存配置" }).click();
  await expect(page.getByRole("status")).toContainText("模型 A 已编辑 的预算无效");

  await page.getByRole("button", { name: "选择服务 服务 A" }).click();
  await expect(page.getByLabel("模型端点")).toHaveValue("https://a-updated.example/v1");
  await expect(page.getByLabel("API 密钥", { exact: true })).toHaveValue("secret-a");
  await page.getByLabel("API 密钥", { exact: true }).clear();
  await page.getByRole("button", { name: "选择服务 服务 B" }).click();
  await page.getByRole("button", { name: "选择服务 服务 A" }).click();
  await expect(page.getByLabel("API 密钥", { exact: true })).toHaveValue("");
  await page.getByLabel("API 密钥", { exact: true }).fill("secret-a");
  await page.getByRole("button", { name: "编辑模型 模型 A 已编辑" }).click();
  await expect(page.getByLabel("模型显示名称")).toHaveValue("模型 A 已编辑");
  await expect(page.getByLabel("上下文预算", { exact: true })).toHaveValue("");
  await page.getByLabel("上下文预算", { exact: true }).fill("48000");
  await page.getByRole("button", { name: "删除模型 备用模型", exact: true }).click();
  await page.getByRole("button", { name: "编辑模型 模型 A 已编辑", exact: true }).click();
  await expect(page.getByLabel("上下文预算", { exact: true })).toHaveValue("48000");
  await page.getByRole("button", { name: "保存配置" }).click();
  await expect(page.getByRole("status")).toHaveText("已保存");

  await desktop.close();
  await launch();
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "Agent 模型", exact: true }).click();
  await expect(page.getByLabel("模型端点")).toHaveValue("https://a-updated.example/v1");
  await page.getByRole("button", { name: "编辑模型 模型 A 已编辑" }).click();
  await expect(page.getByLabel("上下文预算", { exact: true })).toHaveValue("48000");
  await page.getByRole("button", { name: "选择服务 服务 B" }).click();
  await expect(page.getByLabel("模型端点")).toHaveValue("https://b-updated.example/v1");
  await page.getByRole("button", { name: "编辑模型 模型 B" }).click();
  await expect(page.getByLabel("模型名称")).toHaveValue("b-model-updated");
  const saved = await page.evaluate(() => window.desktop.agent<AgentSettings>({ type: "settings" }));
  expect(saved.services.every((service) => service.hasKey)).toBe(true);
});

test("UI 未保存提示词重新载入与离开经 renderer 确认", async () => {
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "产品 Skill", exact: true }).click();
  const skill = page.getByLabel("提示词", { exact: true });
  await expect(skill).toBeEnabled();
  const original = await skill.inputValue();
  const edited = original + "\n临时修改";
  await skill.fill(edited);

  const reload = page.getByRole("button", { name: "重新载入提示词", exact: true });
  const dialog = page.getByRole("dialog", { name: "未保存的提示词", exact: true });
  await reload.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "继续编辑", exact: true }).click();
  await expect(skill).toHaveValue(edited);
  await reload.click();
  // 离屏 Windows CI 可暂停动画帧；焦点恢复仍必须在重载完成后发生。
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0;
  });
  await dialog.getByRole("button", { name: "放弃并重新载入", exact: true }).click();
  await expect(skill).toHaveValue(original);
  await expect(reload).toBeFocused();

  await skill.fill(edited);
  const parsing = page.getByRole("button", { name: "解析模型", exact: true });
  await parsing.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "继续编辑", exact: true }).click();
  await expect(skill).toHaveValue(edited);
  await parsing.click();
  await dialog.getByRole("button", { name: "放弃并离开", exact: true }).click();
  await expect(page.getByLabel("百度任务地址", { exact: true })).toBeVisible();
});

test("UI 窄窗离开模型、搜索和解析设置前可继续编辑或放弃草稿", { tag: "@good" }, async () => {
  await page.setViewportSize({ width: 560, height: 720 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("设置").click();
  const confirm = page.getByRole("dialog", { name: "未保存的设置" });
  for (const [section, label] of [
    ["Agent 模型", "API 密钥"],
    ["Agent 网络搜索", "Exa API key"],
    ["解析模型", "百度 Token"],
  ]) {
    await button(section).click();
    const field = page.getByLabel(label, { exact: true });
    await expect(field).toHaveAttribute("type", "password");
    await expect(field).toHaveValue("");
    await field.fill("unsaved-draft");
    await button("返回论文库").click();
    await expect(confirm).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(field).toHaveValue("unsaved-draft");
    await expect(button("返回论文库")).toBeFocused();
    await button("论文库文件夹").click();
    await confirm.getByRole("button", { name: "放弃并离开" }).click();
    await button(section).click();
    await expect(field).toHaveValue("");
    await expect.poll(() => page.getByRole("main").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await button("返回论文库").click();
  await expect(button("设置")).toBeVisible();
});

test("UI Select 键盘选择与统一浮层语义色", async () => {
  await page.getByRole("button", { name: "设置", exact: true }).click();
  await page.getByRole("button", { name: "代理配置", exact: true }).click();
  const proxy = page.getByLabel("连接方式", { exact: true });
  await proxy.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(proxy).toHaveValue("environment");
  await expect(page.getByText("使用应用启动时的环境代理配置。")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(proxy).toHaveValue("custom");
  await expect(page.getByLabel("代理地址", { exact: true })).toBeVisible();
  const address = page.getByLabel("代理地址", { exact: true });
  await address.fill("invalid");
  await page.getByRole("button", { name: "保存配置" }).click();
  await expect(address).toHaveAttribute("aria-invalid", "true");
  await expect(address).toHaveAccessibleDescription(/HTTP 或 HTTPS/);

  await page.getByRole("button", { name: "Agent 模型", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "未保存的设置" });
  await confirm.getByRole("button", { name: "继续编辑" }).click();
  await expect(proxy).toHaveValue("custom");
  await expect(address).toHaveValue("invalid");
  await page.getByRole("button", { name: "Agent 模型", exact: true }).click();
  await confirm.getByRole("button", { name: "放弃并离开" }).click();
  await expect(page.getByRole("button", { name: "编辑服务名称", exact: true })).toHaveCSS("width", "32px");
  const api = page.getByLabel("接口协议", { exact: true });
  await expect(api).toHaveValue("openai-completions");
  await api.click();
  const option = api.getByRole("option").first();
  await expect(option).toHaveCSS("font-size", "13px");
  await expect(option).toHaveCSS("min-height", "36px");
  await expect(option).toHaveCSS("border-radius", "6px");
  const pickerColors = await api.evaluate((element) => {
    const style = getComputedStyle(element, "::picker(select)");
    return { background: style.backgroundColor, color: style.color, border: style.borderTopColor };
  });
  const tokens = await page.evaluate(() => {
    const probe = document.createElement("div");
    document.body.append(probe);
    const resolve = (token: string) => {
      probe.style.color = `var(${token})`;
      const value = getComputedStyle(probe).color;
      probe.style.color = "";
      return value;
    };
    const result = {
      surface: resolve("--surface"),
      textSecondary: resolve("--text-secondary"),
      borderStrong: resolve("--border-strong"),
    };
    probe.remove();
    return result;
  });
  expect(pickerColors.background).toBe(tokens.surface);
  expect(pickerColors.color).toBe(tokens.textSecondary);
  expect(pickerColors.border).toBe(tokens.borderStrong);
  // 鼠标点开时焦点已在选中项，一次 ArrowDown 即移到下一项。
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(api).toHaveValue("openai-responses");
  await page.screenshot({ path: "test-results/ou7-agent-settings.png" });
  await page.setViewportSize({ width: 560, height: 780 });
  await api.click();
  const overflow = await api.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { doc: document.documentElement.scrollWidth <= innerWidth, triggerRight: rect.right <= innerWidth };
  });
  expect(overflow.doc).toBe(true);
  expect(overflow.triggerRight).toBe(true);
  await page.screenshot({ path: "test-results/ou7-agent-settings-narrow.png", animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 960 });
});
