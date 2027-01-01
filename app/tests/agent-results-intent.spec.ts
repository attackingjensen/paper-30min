import { expect, test } from "@playwright/test";
import { SessionDrafts } from "../src/renderer/session-drafts";
import type { SelectionQuestion } from "../src/shared/chat-selection";

function question(text: string): SelectionQuestion {
  return {
    text,
    reference: {
      projectId: "project",
      paperId: "paper",
      excerpt: text,
      selection: {
        baseRevision: "revision",
        view: { kind: "source" },
        originalAnchors: [{ kind: "block", blockId: text }],
      },
    },
  };
}

test("成果授权只绑定当次选区，切会话、选区增删和发送后重新选择", () => {
  const drafts = new SessionDrafts();
  const authorize = () => drafts.edit({ intent: { kind: "result", format: "note", path: "notes/一.md" } });
  drafts.select("A");
  drafts.ask(question("第一段"));
  authorize();
  drafts.edit({ text: "第一段，请保存" });
  expect(drafts.snapshot().intent).toMatchObject({ kind: "result", path: "notes/一.md" });
  drafts.ask(question("第二段"));
  expect(drafts.snapshot().intent).toBeUndefined();
  authorize();
  drafts.removeSelection(drafts.snapshot().selections[0]);
  expect(drafts.snapshot().intent).toBeUndefined();
  authorize();
  drafts.select("B");
  expect(drafts.snapshot().intent).toBeUndefined();
  drafts.select("A");
  expect(drafts.snapshot().intent).toBeUndefined();
  drafts.edit({ intent: { kind: "annotation" } });
  const pending = drafts.snapshot();
  drafts.edit({ text: pending.text + "，补充" });
  drafts.sent(pending);
  expect(drafts.snapshot().text).toContain("补充");
  expect(drafts.snapshot().intent).toBeUndefined();
  authorize();
  drafts.sent(drafts.snapshot());
  expect(drafts.snapshot().text).toBe("");
  drafts.select("B");
  drafts.select("A");
  expect(drafts.snapshot().selections).toEqual([]);
  expect(drafts.snapshot().intent).toBeUndefined();
});
