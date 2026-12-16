import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { readAnnotationStore, writeAnnotationStore } from "../src/main/annotations/store";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { testRevisionFiles } from "./fixtures/document-tree";

test("批注侧车按需创建并拒绝覆盖外部改动和损坏文件", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-annotations-"));
  try {
    const created = await createProject({ parent: sandbox, name: "annotations" });
    const source = await publishSourceSnapshot({
      root: created.root,
      files: { "abs.html": Buffer.from("metadata"), "document.html": Buffer.from("paper") },
      metadata: { kind: "arxiv", canonicalId: "2401.00001v1" },
    });
    const revision = await commitRevision({
      root: created.root,
      baseRevision: null,
      sourceSnapshotId: source.sourceSnapshotId,
      files: testRevisionFiles(created.manifest.paper.id, "第一版"),
      metadata: { normalizationVersion: 1 },
    });
    const file = path.join(created.root, ".paper30min", "revisions", revision.revisionId, "annotations.json");
    const empty = await readAnnotationStore(created.root, revision.revisionId);
    expect(empty.hash).toBeNull();
    await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
    const sidecar = {
      ...empty.sidecar,
      records: [
        {
          id: randomUUID(),
          kind: "note" as const,
          selection: {
            baseRevision: revision.revisionId,
            originalAnchors: [{ kind: "unit" as const, unitId: randomUUID() }],
            view: { kind: "source" as const },
          },
          comment: "note",
          createdRevision: revision.revisionId,
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    };
    const saved = await writeAnnotationStore(created.root, sidecar, null);
    expect(saved.sidecar).toEqual(sidecar);
    await expect(writeAnnotationStore(created.root, sidecar, null)).rejects.toThrow(/基线冲突/);
    await fs.writeFile(file, "{broken");
    await expect(readAnnotationStore(created.root, revision.revisionId)).rejects.toThrow(/损坏/);
    await expect(writeAnnotationStore(created.root, sidecar, saved.hash)).rejects.toThrow(/损坏/);
    expect(await fs.readFile(file, "utf8")).toBe("{broken");
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});
