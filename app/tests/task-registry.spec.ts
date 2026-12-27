import { expect, test } from "@playwright/test";
import { TaskRegistry, type TaskContext } from "../src/main/task-registry";
import type { TaskCommand } from "../src/shared/contracts";

const translation = {
  type: "coreTranslationStart",
  operationId: "first",
  root: process.cwd(),
  language: "zh",
} satisfies TaskCommand;

test("任务登记拒绝重复操作，迟到的进度和停止不能覆盖终态", async () => {
  const tasks = new TaskRegistry();
  const result = Promise.withResolvers<void>();
  let report: TaskContext["phase"];
  const pending = tasks.run(translation, async ({ phase }) => {
    report = phase;
    await result.promise;
    return { status: "finished" };
  });
  expect(tasks.status("first")).toMatchObject({ phase: "preparing", language: "zh" });
  await expect(tasks.run(translation, async () => null)).rejects.toThrow();
  result.resolve();
  await pending;
  report!("running");
  await expect(tasks.cancel("first")).resolves.toEqual({ cancelled: false });
  await expect(tasks.run(translation, async () => null)).rejects.toThrow();
  expect(tasks.status("first")?.phase).toBe("completed");
});

test("停止只影响同工程指定任务，已发布的提交优先于迟到的取消", async () => {
  const tasks = new TaskRegistry();
  const commit = Promise.withResolvers<void>();
  const run = tasks.run(
    {
      type: "corePdfPublishCandidate",
      revisionId: "published",
      operationId: "publish",
      root: translation.root,
      parseBatchId: "batch",
      baseRevision: "base",
    },
    async ({ phase }) => {
      phase("committing");
      await commit.promise;
      return { revisionId: "published" };
    },
  );
  const other = tasks.run(translation, async ({ signal }) => {
    await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
    return { status: "finished" };
  });
  await tasks.stopProject(translation.root, "zh");
  await other;
  expect(tasks.status("first")?.phase).toBe("cancelled");
  expect(tasks.status("publish")?.phase).toBe("committing");
  const stopping = tasks.cancel("publish");
  expect(tasks.status("publish")?.phase).toBe("cancelling");
  commit.resolve();
  await expect(run).resolves.toEqual({ revisionId: "published" });
  await expect(stopping).resolves.toEqual({ cancelled: false });
  expect(tasks.status("publish")?.phase).toBe("completed");
});

test("确认期间取消等待任务落定，迟到确认不能重新启动", async () => {
  const tasks = new TaskRegistry();
  const reply = Promise.withResolvers<void>();
  const run = tasks.run(
    { type: "corePdfImport", operationId: "pdf", root: translation.root, sourceSnapshotId: "snapshot" },
    async ({ phase, signal }) => {
      phase("confirming");
      await reply.promise;
      phase("running");
      return { outcome: signal.aborted ? "cancelled" : "published" };
    },
  );
  expect(tasks.status("pdf")?.phase).toBe("confirming");
  const stopping = tasks.cancel("pdf");
  expect(tasks.status("pdf")?.phase).toBe("cancelling");
  reply.resolve();
  await expect(stopping).resolves.toEqual({ cancelled: true });
  await expect(run).resolves.toEqual({ outcome: "cancelled" });
  expect(tasks.status("pdf")?.phase).toBe("cancelled");
});

test("重新确认上传只显示本次操作，回执不明时拒绝重发", async () => {
  const tasks = new TaskRegistry();
  const command = {
    type: "corePdfImport",
    operationId: "upload",
    root: translation.root,
    sourceSnapshotId: "snapshot",
  } satisfies TaskCommand;
  await tasks.run(command, async () => ({ outcome: "published" }));
  await tasks.run(command, async ({ phase }) => {
    phase("confirming");
    expect(tasks.list(command.root)).toMatchObject([{ operationId: "upload", phase: "confirming" }]);
    return { outcome: "incomplete", task: { phase: "unknown" } };
  });
  await expect(tasks.run(command, async () => ({ outcome: "published" }))).rejects.toThrow();
  expect(tasks.status("upload")?.phase).toBe("recovery-required");
});
