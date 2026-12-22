import { expect, test } from "@playwright/test";
import { fork } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { commitRevision, createProject, openProject, publishSourceSnapshot } from "../src/main/project-core";
import { testRevisionFiles } from "./fixtures/document-tree";

type Reply = { ready: string } | { published: string } | { rejected: string };

test("两个独立进程从同一基线提交，只有一方发布成功", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-writers-"));
  try {
    const { root, manifest } = await createProject({
      parent: sandbox,
      name: "双写",
    });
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
    const writers = ["甲", "乙"].map((title) => {
      const child = fork("tests/fixtures/project-core-writer.mjs", [], {
        serialization: "advanced",
        execArgv: [],
      });
      const replies: Reply[] = [];
      child.on("message", (reply: Reply) => replies.push(reply));
      const exit = once(child, "exit");
      child.send({
        root,
        sourceSnapshotId,
        baseRevision,
        files: testRevisionFiles(paperId, title, baseRevision, "基线"),
      });
      return { child, replies, exit };
    });
    try {
      await expect.poll(() => writers.every(({ replies }) => replies.length > 0)).toBe(true);
      const first = writers.map(({ replies }) => replies[0]);
      expect(first.every((reply) => "ready" in reply || "rejected" in reply)).toBe(true);
      expect((await openProject(root)).manifest.paper.currentRevision).toBe(baseRevision);
      for (const { child, replies } of writers) {
        if ("ready" in replies[0]) child.send("publish");
      }
      expect(await Promise.all(writers.map(({ exit }) => exit))).toEqual([
        [0, null],
        [0, null],
      ]);
      const replies = writers.flatMap((writer) => writer.replies);
      const published = replies.filter((reply) => "published" in reply);
      const rejected = replies.filter((reply) => "rejected" in reply);
      const current = (await openProject(root)).manifest.paper.currentRevision;
      expect(
        published.map((reply) => reply.published),
        JSON.stringify({ replies, current }),
      ).toEqual([current]);
      expect(replies).toContainEqual({ ready: current });
      expect(rejected).toEqual([{ rejected: expect.stringMatching(/占用|冲突|基线/) }]);
    } finally {
      for (const { child } of writers) if (child.exitCode === null) child.kill();
      await Promise.all(writers.map(({ exit }) => exit));
    }
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});
