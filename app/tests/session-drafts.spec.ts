import { test, expect } from "@playwright/test";
import { SessionDrafts } from "../src/renderer/session-drafts";
import type { SelectionQuestion } from "../src/shared/chat-selection";

function ask(text: string): SelectionQuestion {
  return {
    text,
    reference: {
      projectId: "project",
      paperId: "paper",
      excerpt: text,
      selection: {
        baseRevision: "version",
        view: { kind: "source" },
        originalAnchors: [{ kind: "block", blockId: "block" }],
      },
    },
  };
}

test("同一提问交付两次只追加一次，清空和发送后不回填", () => {
  const sessions = new SessionDrafts();
  sessions.select("A");
  sessions.edit({ text: "已有问题" });
  const question = ask("原文与译文");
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

test("前置编辑后可逐段移除选区，保留相同的手写文字和补充", () => {
  const drafts = new SessionDrafts();
  drafts.edit({ text: "第一段" });
  drafts.ask(ask("第一段"));
  drafts.ask(ask("第二段"));
  drafts.edit({ text: "我的问题 " + drafts.snapshot().text });
  drafts.edit({ text: drafts.snapshot().text + "，请解释" });
  expect(drafts.snapshot().selections).toHaveLength(2);
  expect(drafts.snapshot().selections.map((item) => item.reference.excerpt)).toEqual(["第一段", "第二段"]);
  drafts.removeSelection(drafts.snapshot().selections[0]);
  expect(drafts.snapshot().text).toBe("我的问题 第一段\n第二段，请解释");
  drafts.removeSelection(drafts.snapshot().selections[0]);
  expect(drafts.snapshot().text).toBe("我的问题 第一段，请解释");
  expect(drafts.snapshot().selections).toHaveLength(0);
});

test("用户改写过的选区变为普通草稿，旧移除操作不能删除改写", () => {
  const drafts = new SessionDrafts();
  drafts.ask(ask("第一段"));
  drafts.ask(ask("第二段"));
  const first = drafts.snapshot().selections[0];
  drafts.edit({ text: "改写后的内容\n第二段" });
  drafts.removeSelection(first);
  expect(drafts.snapshot().text).toBe("改写后的内容\n第二段");
  expect(drafts.snapshot().selections).toHaveLength(1);
  drafts.removeSelection(drafts.snapshot().selections[0]);
  expect(drafts.snapshot().text).toBe("改写后的内容");
});
