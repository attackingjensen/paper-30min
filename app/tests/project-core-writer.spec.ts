import { expect, test } from "@playwright/test";
import { fork } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  commitRevision,
  createProject,
  openProject,
  publishSourceSnapshot,
  type CommitRevisionInput,
} from "../src/main/project-core";
import { ProjectService } from "../src/main/project-service";
import { runCoreRequest } from "../src/main/core-commands";
import type { CoreCommand } from "../src/shared/contracts";
import { testDocumentTree, testRevisionFiles } from "./fixtures/document-tree";

type Reply = ({ ready: string } | { published: string } | { rejected: string }) & { elapsedMs: number };

async function seed(parent: string, name: string) {
  const { root, manifest } = await createProject({ parent, name });
  const { sourceSnapshotId } = await publishSourceSnapshot({
    root,
    files: { "document.html": Buffer.from("paper") },
  });
  const paperId = manifest.paper.id;
  const { revisionId: baseRevision } = await commitRevision({
    root,
    sourceSnapshotId,
    baseRevision: null,
    files: testRevisionFiles(paperId, "基线"),
  });
  const service = new ProjectService(path.join(parent, "seed.json"));
  await service.dispatch({ type: "open", root });
  await service.dispatch({ type: "closeProject", root });
  await service.close();
  return { root, sourceSnapshotId, baseRevision, paperId };
}

test("project-core 创建期间改指父目录别名不能覆盖另一个工程", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-parent-"));
  try {
    const parent = path.join(sandbox, "original");
    const link = path.join(sandbox, "alias");
    await fs.mkdir(parent);
    const other = await createProject({ parent: sandbox, name: "paper" });
    const type = process.platform === "win32" ? "junction" : "dir";
    await fs.symlink(parent, link, type);
    const created = await createProject(
      { parent: link, name: "paper" },
      {
        async onCommitPoint(point) {
          if (point !== "project-manifest") return;
          await fs.unlink(link);
          await fs.symlink(sandbox, link, type);
        },
      },
    );
    expect((await openProject(other.root)).manifest).toEqual(other.manifest);
    expect((await openProject(path.join(parent, "paper"))).manifest).toEqual(created.manifest);
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

function writer(root: string, config: string) {
  const child = fork("tests/fixtures/project-core-writer.mjs", [root, config], {
    serialization: "advanced",
    execArgv: [],
  });
  const exit = once(child, "exit");
  const stopped = new AbortController();
  child.once("exit", () => stopped.abort());
  function send(command: "open"): Promise<{ current: string }>;
  function send(command: "close"): Promise<{ closed: true }>;
  function send(command: "publish" | { input: CommitRevisionInput; pause?: boolean }): Promise<Reply>;
  async function send(command: string | { input: CommitRevisionInput; pause?: boolean }) {
    const reply = once(child, "message", { signal: stopped.signal });
    child.send(command);
    return (await reply)[0];
  }
  return { root, child, exit, send };
}

test("project-core 关闭后才完成的受管写入不阻止其他进程接管", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-late-"));
  const service = new ProjectService(path.join(sandbox, "config.json"));
  try {
    const { root, paperId, sourceSnapshotId, baseRevision } = await seed(sandbox, "收尾");
    await service.dispatch({ type: "open", root });
    await service.runCore(
      { type: "corePublishSource", root, files: { "document.html": Buffer.from("late") } },
      async (input) => {
        await service.dispatch({ type: "closeProject", root });
        return publishSourceSnapshot(input);
      },
    );
    const next = writer(root, path.join(sandbox, "next.json"));
    try {
      expect(await next.send("open")).toEqual({ current: baseRevision });
      const files = testRevisionFiles(paperId, "接管", baseRevision, "基线");
      const reply = await next.send({ input: { root, sourceSnapshotId, baseRevision, files } });
      expect(reply).toMatchObject({ published: (await openProject(root)).manifest.paper.currentRevision });
    } finally {
      next.child.kill();
      await next.exit;
    }
  } finally {
    await service.close();
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});

for (const release of ["正常关闭", "强制终止"]) {
  test(`project-core 两个独立进程从同一基线提交，只有一方发布成功，${release}后可接管`, async () => {
    const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-writers-"));
    try {
      const { root, paperId, sourceSnapshotId, baseRevision } = await seed(sandbox, "双写");
      const other = await seed(sandbox, "独立");
      const alias = path.join(sandbox, "别名");
      await fs.symlink(root, alias, process.platform === "win32" ? "junction" : "dir");
      const writers = [root, alias].map((dir, i) => writer(dir, path.join(sandbox, i + ".json")));
      try {
        const opened = await Promise.all(writers.map((w) => w.send("open")));
        expect(opened).toEqual([{ current: baseRevision }, { current: baseRevision }]);
        const inputs = writers.map((w, i) => ({
          root: w.root,
          sourceSnapshotId,
          baseRevision,
          files: testRevisionFiles(paperId, i ? "乙" : "甲", baseRevision, "基线"),
        }));
        const first = await Promise.all(writers.map((w, i) => w.send({ input: inputs[i], pause: true })));
        expect((await openProject(root)).manifest.paper.currentRevision).toBe(baseRevision);
        const replies = await Promise.all(
          first.map((reply, i) => ("ready" in reply ? writers[i].send("publish") : Promise.resolve(reply))),
        );
        const current = (await openProject(root)).manifest.paper.currentRevision;
        const winner = replies.findIndex((reply) => "published" in reply && reply.published === current);
        expect(winner, JSON.stringify(replies)).toBeGreaterThanOrEqual(0);
        const owner = writers[winner];
        const contender = writers[1 - winner];
        const stale = inputs[1 - winner];
        const busy = await contender.send({ input: stale });
        const independent = await contender.send({
          input: {
            root: other.root,
            baseRevision: other.baseRevision,
            sourceSnapshotId: other.sourceSnapshotId,
            files: testRevisionFiles(other.paperId, "独立提交", other.baseRevision, "基线"),
          },
        });
        const otherCurrent = (await openProject(other.root)).manifest.paper.currentRevision;
        expect(otherCurrent).not.toBe(other.baseRevision);
        expect(independent).toMatchObject({ published: otherCurrent });
        const published = replies.filter((reply) => "published" in reply);
        const rejected = replies.filter((reply) => "rejected" in reply);
        console.log(
          "writer-sample",
          JSON.stringify({
            release,
            published: published.length,
            firstMs: first[1 - winner].elapsedMs,
            contentionMs: busy.elapsedMs,
            independentMs: independent.elapsedMs,
            failedRetries: "rejected" in busy ? 1 : 0,
          }),
        );
        expect(
          published.map((reply) => reply.published),
          JSON.stringify({ replies, current }),
        ).toEqual([current]);
        expect(first).toContainEqual(expect.objectContaining({ ready: current }));
        expect(rejected).toEqual([expect.objectContaining({ rejected: expect.stringMatching(/占用/) })]);
        expect(busy).toMatchObject({ rejected: expect.stringMatching(/占用/) });

        if (release === "强制终止") {
          owner.child.kill("SIGKILL");
          await owner.exit;
        } else {
          expect(await owner.send("close")).toEqual({ closed: true });
        }
        expect(await contender.send({ input: stale })).toMatchObject({ rejected: expect.stringMatching(/基线|过期/) });
        const reopened = await contender.send("open");
        expect(reopened).toEqual({ current });
        const fresh = {
          ...stale,
          baseRevision: reopened.current,
          files: testRevisionFiles(paperId, "接管", reopened.current, "基线"),
        };
        const result = await contender.send({ input: fresh });
        const next = (await openProject(root)).manifest.paper.currentRevision;
        expect(result).toMatchObject({ published: next });
        expect(next).not.toBe(current);
        const live = release === "强制终止" ? [contender] : writers;
        for (const w of live) w.child.send("stop");
        expect(await Promise.all(live.map((w) => w.exit))).toEqual(live.map(() => [0, null]));
      } finally {
        for (const { child } of writers) if (child.exitCode === null && child.signalCode === null) child.kill();
        await Promise.all(writers.map(({ exit }) => exit));
      }
    } finally {
      await fs.rm(sandbox, { recursive: true, force: true });
    }
  });
}

test("project-core 查询译文不启动模型，未知操作与旧基线不能改写正文", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-commands-"));
  const service = new ProjectService(path.join(sandbox, "config.json"));
  try {
    const { root, paperId, sourceSnapshotId, baseRevision } = await seed(sandbox, "命令");
    await service.dispatch({ type: "open", root });
    const started: string[] = [];
    const run = (command: CoreCommand) =>
      runCoreRequest(
        service,
        command,
        async (task) => {
          started.push(task.type);
          return { status: "finished" };
        },
        () => false,
      );
    await expect(
      run({ type: "coreTranslationRead", root, revisionId: baseRevision, language: "zh" }),
    ).resolves.toMatchObject({ baseRevision, translationRevision: null, task: null, running: false });
    await expect(run({ type: "coreTasks", root })).resolves.toEqual([]);
    expect(started).toEqual([]);
    await expect(
      run({ type: "coreTranslationStart", root, language: "zh", expectedBaseRevision: baseRevision }),
    ).resolves.toMatchObject({ status: "finished" });
    expect(started).toEqual(["coreTranslationStart"]);
    await expect(run({ type: "constructor", root } as never)).rejects.toThrow(/不支持的工程操作/);
    const publish = {
      type: "coreCommit",
      root,
      baseRevision,
      sourceSnapshotId,
      files: testRevisionFiles(paperId, "第二版", baseRevision, "基线"),
    } as const;
    await run(publish);
    const current = (await openProject(root)).manifest.paper.currentRevision!;
    expect(current).not.toBe(baseRevision);
    await expect(run(publish)).rejects.toThrow(/baseRevision 已过期/);
    expect((await openProject(root)).manifest.paper.currentRevision).toBe(current);
    await expect(run({ type: "coreReadDocument", root, revisionId: current, tree: "document" })).resolves.toEqual(
      testDocumentTree(paperId, "第二版"),
    );
  } finally {
    await service.close();
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});
