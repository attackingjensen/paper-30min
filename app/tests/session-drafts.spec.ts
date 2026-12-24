import { test, expect } from "@playwright/test";
import { SessionDrafts } from "../src/renderer/session-drafts";

test("同一提问交付两次只追加一次，清空和发送后不回填", () => {
  const sessions = new SessionDrafts();
  sessions.select("A");
  sessions.edit({ text: "已有问题" });
  const question = { text: "原文与译文" };
  sessions.ask(question);
  sessions.ask(question);
  expect(sessions.snapshot().text).toBe("已有问题\n原文与译文");
  sessions.edit({ text: "" });
  sessions.ask(question);
  expect(sessions.snapshot().text).toBe("");
  const next = { ...question };
  sessions.ask(next);
  expect(sessions.snapshot().text).toBe(next.text);
  const submitted = sessions.snapshot();
  sessions.select("B");
  sessions.edit({ text: "保留 B" });
  sessions.sent(submitted);
  sessions.ask(next);
  expect(sessions.snapshot().text).toBe("保留 B");
  sessions.select("A");
  expect(sessions.snapshot().text).toBe("");
});

test("首条消息绑定新会话，迟到的发送结果不清除新输入", () => {
  const sessions = new SessionDrafts();
  sessions.edit({ text: "发送内容" });
  const submitted = sessions.bind("A", sessions.snapshot())!;
  expect(sessions.snapshot().text).toBe("发送内容");
  sessions.edit({ text: "新问题" });
  sessions.sent(submitted);
  expect(sessions.snapshot().text).toBe("新问题");
});
