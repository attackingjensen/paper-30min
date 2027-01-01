import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { desktop, launch, page, registerDesktopFixture } from "./desktop-fixture";
import { selectionIds as ids } from "./fixtures/document-selection";
import { button, approval, intent, note, save, card, open, setup, select, send, done } from "./agent-results-fixture";
import { model, type Reply } from "./agent-fixture";
import { openCorrection } from "./reader-actions";

registerDesktopFixture();
test("Agent 保存原译文多选区笔记，重开后从成果卡与 Markdown 精确往返", async () => {
  test.setTimeout(90000);
  const { requests, close } = await model([save("# 新发现\n\n对照记录")]);
  try {
    const { root, revisionId, file } = await setup();
    await select();
    await button("中文").click();
    await expect(page.locator(`.full-reader [data-sentence-id="${ids.sentence}"]`)).toContainText("受控译文The first", {
      timeout: 30000,
    });
    await expect
      .poll(async () =>
        page.evaluate(
          async ({ root, revisionId }) =>
            (await window.desktop.query({ type: "coreTranslationRead", root, revisionId, language: "zh" })).running,
          { root, revisionId },
        ),
      )
      .toBe(false);
    await select(0, 4);
    await send();
    await expect(approval()).toContainText(note, { timeout: 30000 });
    await expect(approval()).toContainText("受控译文");
    await expect(approval()).toContainText("新建");
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
    await button("仅允许这一次").click();
    await done(requests, 1);
    const names = requests[0].tools.map((item) => item.function.name);
    expect(names).toContain("save_result");
    for (const name of ["write", "edit", "create_annotation"]) expect(names).not.toContain(name);
    await expect(card()).toHaveAttribute("data-status", "done");
    const text = await fs.readFile(file, "utf8");
    expect(text.match(/paper:\/\/anchor\/v1\//g)).toHaveLength(2);
    await desktop.close();
    await launch();
    await open(root);
    await expect(card().locator(".tool-diff")).toContainText("对照记录");
    await expect(card().locator(".tool-file")).toHaveText(note);
    for (const [language, index, excerpt] of [
      ["原文", 1, "first"],
      ["中文译文", 2, "受控译文"],
    ] as const) {
      const result = page
        .locator(".full-reader")
        .getByRole("button", { name: new RegExp(`新发现 笔记 · ${language} ·`) });
      await result.locator("..").getByRole("button", { name: "打开成果", exact: true }).click();
      const link = page.getByRole("link", { name: "查看" + language.slice(-2) + " " + index });
      await expect(link).toBeFocused();
      await link.click();
      await expect
        .poll(() =>
          page.evaluate(() =>
            Array.from(CSS.highlights.get("reader-result-target") ?? [], (range) => range.toString()),
          ),
        )
        .toEqual([excerpt]);
    }
    expect(requests).toHaveLength(1);
  } finally {
    close();
  }
});

test("Agent 读后局部替换，确认期间外改保留三方，拒绝和停止均不追加请求", async () => {
  test.setTimeout(90000);
  const read = { path: note };
  const replies: Reply[] = [
    read,
    save("新段", note, "原段"),
    read,
    save("追加"),
    save("拒绝", "notes/no.md"),
    save("停止", "notes/no.md"),
  ];
  const { requests, close } = await model(replies);
  try {
    const { root, file } = await setup();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, "# 标题\r\n\r\n原段\r\n\r\n结尾");
    await select();
    await send();
    await expect(approval()).toContainText("替换", { timeout: 30000 });
    await expect(approval()).toContainText("-原段");
    await button("仅允许这一次").click();
    await done(requests, 2);
    const updated = await fs.readFile(file, "utf8");
    expect(updated).toMatch(/^# 标题\r\n\r\n新段/);
    expect(updated).toContain("结尾");
    await select();
    await send();
    await expect(approval()).toContainText("追加");
    await fs.writeFile(file, "外部修改");
    await button("仅允许这一次").click();
    await done(requests, 4);
    await expect(card()).toHaveAttribute("data-status", "error");
    const conflict = card().locator(".tool-conflict");
    for (const piece of ["新段", "外部修改", "追加"]) await expect(conflict).toContainText(piece);
    expect(await fs.readFile(file, "utf8")).toBe("外部修改");
    for (const [label, count] of [
      ["拒绝并停止", 5],
      ["停止回复", 6],
    ] as const) {
      await select();
      await send("notes/no.md");
      await expect(approval()).toBeVisible();
      await button(label).click();
      await done(requests, count);
      await expect(card().locator(".tool-output")).toContainText(label === "拒绝并停止" ? "读者已拒绝" : "任务已停止");
      await expect(fs.stat(path.join(root, "notes/no.md"))).rejects.toMatchObject({ code: "ENOENT" });
    }
  } finally {
    close();
  }
});

test("Agent 讨论与分支不继承授权，越权、空参数及重复请求均终止", async () => {
  test.setTimeout(90000);
  const attempts: Reply[] = [
    save("有授权"),
    { tool: "save_result", args: {} },
    { tool: "create_annotation", args: {} },
    save("错路径", "notes/wrong.md"),
    [save("首项"), save("重复")],
  ];
  const { requests, close } = await model(attempts);
  try {
    const { root, file } = await setup();
    await select();
    await send();
    await expect(approval()).toContainText(note, { timeout: 30000 });
    await button("仅允许这一次").click();
    await done(requests, 1);
    const before = await fs.readFile(file);
    const session = page.getByLabel("会话", { exact: true });
    const first = await session.inputValue();
    await button("从此消息分支").last().click();
    await expect(session).not.toHaveValue(first);
    await expect(card()).toHaveAttribute("data-status", "done");
    await expect(card().locator(".tool-file")).toHaveText(note);
    for (let i = 2; i <= 5; i++) {
      await select();
      if (i <= 3) await button("发送消息").click();
      else await send();
      await done(requests, i);
      if (i <= 3)
        expect(requests[i - 1].tools.map((item) => item.function.name)).not.toEqual(
          expect.arrayContaining([i === 2 ? "save_result" : "create_annotation"]),
        );
      await expect(card(i === 3 ? "create_annotation" : "save_result")).toHaveAttribute("data-status", "error");
      expect(await fs.readFile(file)).toEqual(before);
      await expect(fs.stat(path.join(root, "notes/wrong.md"))).rejects.toMatchObject({ code: "ENOENT" });
    }
  } finally {
    close();
  }
});

test("Agent 修正、成果和批注不能互相替代，也不能连带申请核验", async () => {
  test.setTimeout(90000);
  const wrong = [
    [
      "result",
      "propose_correction",
      { edit: { type: "unit-text", unitId: ids.unit, start: 4, expected: "first", text: "other" } },
    ],
    ["correction", "create_annotation", { comment: "越权批注" }],
    ["annotation", "save_result", { path: note, content: "越权笔记" }],
    ["result", "verify_source_pdf", { evidenceIds: [ids.unit] }],
  ] as const;
  const { requests, close } = await model(wrong.map(([, tool, args]) => ({ tool, args })));
  try {
    const { root, revisionId, file } = await setup();
    const original = await fs.readFile(path.join(root, "paper30min.json"));
    for (const [index, [choice, tool]] of wrong.entries()) {
      await select();
      if (choice === "result") await send();
      else {
        await intent().selectOption(choice);
        await button("发送消息").click();
      }
      await done(requests, index + 1);
      expect(requests[index].tools.map((item) => item.function.name)).not.toContain(tool);
      await expect(card(tool)).toHaveAttribute("data-status", "error");
    }
    expect(await fs.readFile(path.join(root, "paper30min.json"))).toEqual(original);
    for (const entry of [
      file,
      path.join(root, ".paper30min", "corrections"),
      path.join(root, ".paper30min", "revisions", revisionId, "annotations.json"),
    ])
      await expect(fs.stat(entry)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    close();
  }
});

test("Agent 精解、记忆卡片与临时文件按实际路径入卡，无法定位的链接不落盘", async () => {
  test.setTimeout(90000);
  const entries = [
    ["explanations/精解.md", "explanation"],
    ["memories/回忆.markdown", "memory"],
    ["tmp/候选.md", "note"],
  ] as const;
  const replies: Reply[] = [
    ...entries.map(([target, format]) => save("# " + format, target)),
    save("~~~代码块"),
    save("[伪造](paper://anchor/v1/invalid)"),
  ];
  const { requests, close } = await model(replies);
  try {
    const { root, revisionId, file } = await setup();
    let count = 0;
    for (const [target, format] of entries) {
      await select();
      await send(target, format);
      await expect(approval()).toContainText(target, { timeout: 30000 });
      await button("仅允许这一次").click();
      await done(requests, ++count);
      const disk = await fs.readFile(path.join(root, target), "utf8");
      expect(disk).toContain("# " + format);
      expect(disk).toContain("paper://anchor/");
      await expect(card().locator(".tool-output")).toContainText(target);
    }
    const result = await page.evaluate(
      ({ root, revisionId }) => window.desktop.query({ type: "coreResultCards", root, revisionId, drafts: [] }),
      { root, revisionId },
    );
    expect(result.cards.map((item) => [item.path, item.kind])).toEqual(entries.slice(0, 2));
    for (const reason of ["代码块", "回链"]) {
      await select();
      await send();
      await done(requests, ++count);
      await expect(card()).toHaveAttribute("data-status", "error");
      await expect(card().locator(".tool-output")).toContainText(reason);
      await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
    }
  } finally {
    close();
  }
});

test("关闭冲突笔记再重启，成果卡读取草稿且 Agent 不能覆盖", async () => {
  test.setTimeout(90000);
  const { requests, close } = await model([save("原始观察"), { path: note }, save("Agent 追加")]);
  try {
    const { root, file } = await setup();
    await select();
    await send();
    await expect(approval()).toContainText(note, { timeout: 30000 });
    await button("仅允许这一次").click();
    await done(requests, 1);
    const before = await fs.readFile(file, "utf8");
    await card().locator("summary").click();
    await card().locator(".tool-file").click();
    await button("编辑").click();
    const editor = page.locator(".markdown-editor .cm-content");
    await editor.press("Control+Home");
    const prefix = "# 恢复中的草稿\n\n";
    await page.keyboard.insertText(prefix);
    await fs.writeFile(file, "外部内容");
    await expect(button("查看双方内容")).toBeVisible();
    await button("关闭 发现.md").click();
    await button("保留并关闭").click();
    await expect(button("找回草稿 · " + note)).toBeVisible();
    await desktop.close();
    await launch();
    await open(root);
    await expect(page.locator(".full-reader").getByRole("button", { name: /恢复中的草稿 笔记/ })).toBeVisible();
    await select();
    await send();
    await expect(approval()).toContainText("Agent 追加", { timeout: 30000 });
    await button("仅允许这一次").click();
    await done(requests, 3);
    await expect(card()).toHaveAttribute("data-status", "error");
    await expect(card().locator(".tool-output")).toContainText("草稿");
    expect(await fs.readFile(file, "utf8")).toBe("外部内容");
    await button("找回草稿 · " + note).click();
    await expect(page.getByLabel("我的未保存内容")).toHaveValue(prefix + before);
    await expect(page.getByLabel("当前磁盘内容")).toHaveValue("外部内容");
  } finally {
    close();
  }
});

test("Agent 更新时保护同一文件的未保存输入，禁止绕过本轮读取", async () => {
  test.setTimeout(90000);
  const { requests, close } = await model([save("已有内容"), save("跳过读取"), { path: note }, save("Agent 新段")]);
  try {
    const { file } = await setup();
    await select();
    await send();
    await expect(approval()).toContainText(note, { timeout: 30000 });
    await button("仅允许这一次").click();
    await done(requests, 1);
    const before = await fs.readFile(file, "utf8");
    await select();
    await send();
    await done(requests, 2);
    await expect(card().locator(".tool-output")).toContainText("read");
    await select();
    await send();
    await expect(approval()).toContainText("Agent 新段");
    const first = page.locator('[data-tool="save_result"]').first();
    await first.locator("summary").click();
    await first.locator(".tool-file").click();
    await button("编辑").click();
    const editor = page.locator(".markdown-editor .cm-content");
    await editor.click();
    await editor.press("Control+Home");
    await editor.pressSequentially("draft");
    await editor.dispatchEvent("compositionstart", { data: "正在输入" });
    await button("仅允许这一次").click();
    await done(requests, 4);
    await expect(editor).toContainText("draft");
    await expect(card().locator(".tool-output")).toContainText("草稿");
    await expect(card().locator(".tool-conflict")).toContainText("Agent 新段");
    expect(await fs.readFile(file, "utf8")).toBe(before);
    await editor.dispatchEvent("compositionend");
  } finally {
    close();
  }
});

test("Agent 已有路径大小写不符时阻止请求，确认中改名也保留原件", async () => {
  const { requests, close } = await model([{ path: note }, save("追加观察")]);
  try {
    const { file } = await setup();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, "原始笔记");
    await select();
    if (process.platform === "win32") {
      for (const target of ["Notes/新建/一.md", "notes/发现.MD"]) {
        await send(target);
        await expect(page.locator(".agent-error")).toContainText("大小写");
        await expect(page.getByLabel("成果路径")).toHaveValue(target);
        expect(requests).toHaveLength(0);
      }
    }
    await send();
    await expect(approval()).toContainText("追加观察", { timeout: 30000 });
    const moved = file.slice(0, -2) + "MD";
    await fs.rename(file, moved);
    await button("仅允许这一次").click();
    await done(requests, 2);
    await expect(card()).toHaveAttribute("data-status", "error");
    await expect(card().locator(".tool-conflict")).toContainText("追加观察");
    expect(await fs.readFile(moved, "utf8")).toBe("原始笔记");
    expect(await fs.readdir(path.dirname(file))).toEqual(["发现.MD"]);
  } finally {
    close();
  }
});

test("Agent 替换不能切断 Unicode 字符，完整字符仍可替换", async () => {
  const { requests, close } = await model([
    { path: note },
    save("错误修改", note, "\ud83d"),
    { path: note },
    save("正确修改", note, "😀"),
  ]);
  try {
    const { file } = await setup();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, "A😀B");
    await select();
    await send();
    await expect(card()).toHaveAttribute("data-status", "error", { timeout: 15000 });
    await done(requests, 2);
    expect(await fs.readFile(file, "utf8")).toBe("A😀B");
    await select();
    await send();
    await expect(approval()).toContainText("正确修改");
    await button("仅允许这一次").click();
    await done(requests, 4);
    const updated = await fs.readFile(file, "utf8");
    expect(updated).toMatch(/^A正确修改/);
    expect(updated).toMatch(/B$/);
    expect(updated).not.toContain("\ufffd");
  } finally {
    close();
  }
});

test("Agent 提示目标路径实际归类，受管、越界和无效路径不发请求", async () => {
  const { requests, close } = await model();
  try {
    const { root } = await setup();
    await select();
    await intent().selectOption("result");
    await page.getByLabel("成果类型").selectOption("memory");
    const field = page.getByLabel("成果路径");
    await field.fill(note);
    await expect(page.locator(".turn-action")).toContainText("按路径归为笔记");
    await field.fill("tmp/a.md");
    await expect(page.locator(".turn-action")).toContainText("不生成成果卡");
    for (const value of [
      ".paper30min/a.md",
      "sources/a.md",
      "paper/revisions/a.md",
      "../outside.md",
      "node_modules/a.md",
      "bad.txt",
      "",
    ]) {
      await field.fill(value);
      await button("发送消息").click();
      await expect(page.locator(".agent-error")).toBeVisible();
      await expect(field).toHaveValue(value);
    }
    expect(requests).toHaveLength(0);
    await expect(fs.stat(path.join(root, ".paper30min/a.md"))).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    close();
  }
});

test("Agent 确认时正文已更新，保留文件与提案，未写入旧版回链", async () => {
  const { requests, close } = await model([{ path: note }, save("旧版提案")]);
  try {
    const { file, revisionId } = await setup();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, "原始笔记");
    await select();
    await send();
    await expect(approval()).toContainText("旧版提案", { timeout: 30000 });
    await openCorrection(page, ids.unit);
    const editor = page.locator(".correction-host .correction-text");
    await editor.fill((await editor.inputValue()).replace("first", "changed"));
    await button("预览修正").click();
    await button("确认发布").click();
    await expect(page.locator(".full-reader")).not.toHaveAttribute("data-revision-id", revisionId);
    await button("仅允许这一次").click();
    await done(requests, 2);
    await expect(card()).toHaveAttribute("data-status", "error");
    await expect(card().locator(".tool-output")).toContainText("变化");
    await expect(card().locator(".tool-conflict")).toContainText("旧版提案");
    expect(await fs.readFile(file, "utf8")).toBe("原始笔记");
  } finally {
    close();
  }
});

test("Agent 追加后已打开的干净编辑视图刷新并可继续输入", async () => {
  test.setTimeout(90000);
  const { requests, close } = await model([save("首条观察"), { path: note }, save("第二条观察")]);
  try {
    const { file } = await setup();
    await select();
    await send();
    await expect(approval()).toContainText(note, { timeout: 30000 });
    await button("仅允许这一次").click();
    await done(requests, 1);
    const before = await fs.readFile(file, "utf8");
    await select();
    await send();
    await expect(approval()).toContainText("第二条观察");
    const first = page.locator('[data-tool="save_result"]').first();
    await first.locator("summary").click();
    await first.locator(".tool-file").click();
    await button("编辑").click();
    const editor = page.locator(".markdown-editor .cm-content");
    await expect(editor).toContainText("首条观察");
    await button("仅允许这一次").click();
    await done(requests, 3);
    const after = await fs.readFile(file, "utf8");
    expect(after.startsWith(before)).toBe(true);
    expect(after).toContain("第二条观察");
    await expect(editor).toContainText("第二条观察");
    await editor.press("Control+Home");
    await editor.pressSequentially("edit");
    await expect.poll(() => fs.readFile(file, "utf8")).toBe("edit" + after);
  } finally {
    close();
  }
});

for (const [name, args] of [
  ["越界偏移", { offset: 9999 }],
  ["零行读取", { limit: 0 }],
] as const) {
  test(`Agent ${name}后无法更新未读的已有文件`, async () => {
    const { requests, close } = await model([{ tool: "read", args: { path: note, ...args } }, save("未读提案")]);
    try {
      const { file } = await setup();
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, "原始笔记");
      await select();
      await send();
      await expect(card()).toHaveAttribute("data-status", "error", { timeout: 30000 });
      await done(requests, 2);
      await expect(card("read")).toHaveAttribute("data-status", "error");
      await expect(card().locator(".tool-output")).toContainText("read");
      expect(await fs.readFile(file, "utf8")).toBe("原始笔记");
    } finally {
      close();
    }
  });
}

test("Agent 确认新建嵌套成果时正文已更新，不留下目录或文件", async () => {
  const target = "notes/new-result/nested/发现.md";
  const { requests, close } = await model([save("旧版嵌套提案", target)]);
  try {
    const { root, revisionId } = await setup();
    const directory = path.join(root, "notes/new-result");
    await select();
    await send(target);
    await expect(approval()).toContainText("旧版嵌套提案", { timeout: 30000 });
    await expect(fs.stat(directory)).rejects.toMatchObject({ code: "ENOENT" });
    await openCorrection(page, ids.unit);
    const editor = page.locator(".correction-host .correction-text");
    await editor.fill((await editor.inputValue()).replace("first", "changed"));
    await button("预览修正").click();
    await button("确认发布").click();
    await expect(page.locator(".full-reader")).not.toHaveAttribute("data-revision-id", revisionId);
    await button("仅允许这一次").click();
    await done(requests, 1);
    await expect(card()).toHaveAttribute("data-status", "error");
    await expect(card().locator(".tool-output")).toContainText("变化");
    await expect(card().locator(".tool-conflict")).toContainText("旧版嵌套提案");
    await expect(fs.stat(directory)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    close();
  }
});

test("Agent 可读取空文件、按行读取并在后续读取失败时沿用有效基线", async () => {
  let file: string;
  let before: string;
  const { requests, close } = await model([
    { path: note },
    save("首条观察"),
    { tool: "read", args: { path: note, offset: 3, limit: 1 } },
    () => {
      writeFileSync(file, "外部临时修改");
      return { tool: "read", args: { path: note, offset: 9999 } };
    },
    () => {
      writeFileSync(file, before);
      return save("第二条观察");
    },
  ]);
  try {
    file = (await setup()).file;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, "");
    await select();
    await send();
    await expect(approval()).toContainText("首条观察", { timeout: 30000 });
    await button("仅允许这一次").click();
    await done(requests, 2);
    await expect(card("read")).toHaveAttribute("data-status", "done");
    before = await fs.readFile(file, "utf8");
    expect(before).toContain("首条观察");
    await select();
    await send();
    await expect(approval()).toContainText("第二条观察", { timeout: 30000 });
    await expect(card("read")).toHaveAttribute("data-status", "error");
    const validRead = page.locator('[data-tool="read"]').nth(1);
    await expect(validRead).toHaveAttribute("data-status", "done");
    await expect(validRead.locator(".tool-output")).toContainText("paper://anchor/");
    await button("仅允许这一次").click();
    await done(requests, 5);
    const after = await fs.readFile(file, "utf8");
    expect(after.startsWith(before)).toBe(true);
    expect(after).toContain("第二条观察");
  } finally {
    close();
  }
});
