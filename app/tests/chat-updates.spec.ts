import { expect, test } from "@playwright/test";
import type { ChatSession, ChatStreamUpdate } from "../src/shared/contracts";
import { mergeChatUpdate } from "../src/shared/chat-updates";

const start: ChatSession = {
  root: "A",
  id: "chat",
  title: "问题",
  messages: [{ id: "input", role: "user", text: "问题" }],
  busy: true,
  stopping: false,
  queued: [],
  revision: 1,
};

function stream(revision: number, text: string, baseRevision = 1): ChatStreamUpdate {
  return {
    root: "A",
    id: "chat",
    busy: true,
    revision,
    baseRevision,
    message: { id: "streaming", role: "assistant", text },
  };
}

test("流式消息跳片与乱序后只保留一条最新回复，其他工程和会话不能覆盖它", () => {
  const full = "中文与公式".repeat(5000);
  const early = stream(2, "中文");
  const last = stream(5, full);
  last.message.thinking = "核对推理";
  let state = mergeChatUpdate(start, early);
  for (const event of [
    last,
    last,
    early,
    { ...start, revision: 3 },
    { ...last, root: "B", revision: 6 },
    { ...last, id: "other", revision: 7 },
  ])
    state = mergeChatUpdate(state, event);
  expect(state).toEqual({ ...start, revision: 5, messages: [start.messages[0], last.message] });
  expect(start.messages).toHaveLength(1);
});

test("缺失基线时请求快照，恢复排队消息后替换流式末条，迟到快照不回退", () => {
  const late = stream(7, "完整回复", 4);
  expect(mergeChatUpdate(undefined, late)).toBeUndefined();
  expect(mergeChatUpdate(start, late)).toBeUndefined();
  const queued = { ...start, revision: 5, queued: ["补充"], messages: [...start.messages, stream(5, "完整").message] };
  const state = mergeChatUpdate(queued, late);
  expect(mergeChatUpdate(state, queued)).toEqual({
    ...queued,
    revision: 7,
    messages: [start.messages[0], late.message],
  });
});

test("工具执行与停止快照保留消息顺序，迟到的流式片段不能覆盖终态", () => {
  const tool = { id: "call", name: "read", arguments: { path: "a.md" }, status: "running" as const, output: "" };
  const call = stream(3, "正在读取");
  call.message.tools = [tool];
  const pending = mergeChatUpdate(start, call);
  expect(pending?.messages.at(-1)?.tools).toEqual([tool]);
  const result = { ...call.message, id: "persisted", tools: [{ ...tool, status: "done" as const, output: "内容" }] };
  const completed = { ...start, revision: 5, messages: [...start.messages, result] };
  const next = stream(6, "根据文件", 5);
  const continued = mergeChatUpdate(mergeChatUpdate(pending, completed), next);
  expect(continued?.messages).toEqual([...completed.messages, next.message]);
  const stopped = {
    ...completed,
    revision: 8,
    busy: false,
    messages: [...completed.messages, { ...next.message, id: "reply", status: "aborted" as const }],
  };
  expect(mergeChatUpdate(mergeChatUpdate(continued, stopped), stream(7, "迟到内容", 5))).toEqual(stopped);
});
