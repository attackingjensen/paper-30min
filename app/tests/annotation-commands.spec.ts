import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { mutateAnnotation } from "../src/main/annotations/commands";
import { readAnnotationStore } from "../src/main/annotations/store";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { testDocumentIds, testRevisionFiles } from "./fixtures/document-tree";

test("原生批注命令校验选区并只修改指定记录", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-annotation-command-"));
  try {
    const project = await createProject({ parent: sandbox, name: "annotations" });
    const source = await publishSourceSnapshot({
      root: project.root,
      files: { "abs.html": Buffer.from("metadata"), "document.html": Buffer.from("paper") },
      metadata: { kind: "arxiv", canonicalId: "2401.00001v1" },
    });
    const revision = await commitRevision({
      root: project.root,
      baseRevision: null,
      sourceSnapshotId: source.sourceSnapshotId,
      files: testRevisionFiles(project.manifest.paper.id, "论文"),
      metadata: { normalizationVersion: 1 },
    });
    const selection = {
      baseRevision: revision.revisionId,
      originalAnchors: [{ kind: "sentence", unitId: testDocumentIds.unit, sentenceId: testDocumentIds.sentence }],
      view: { kind: "source" },
    };
    await expect(
      mutateAnnotation(project.root, revision.revisionId, {
        action: "create",
        selection: { ...selection, originalAnchors: [{ kind: "unit", unitId: randomUUID() }] },
        kind: "note",
        comment: "bad",
      }),
    ).rejects.toThrow();
    const created = await mutateAnnotation(project.root, revision.revisionId, {
      action: "create",
      selection,
      kind: "note",
      comment: "原始批注",
    });
    const record = created.sidecar.records[0];
    const edited = await mutateAnnotation(project.root, revision.revisionId, {
      action: "edit",
      id: record.id,
      expectedUpdatedAt: record.updatedAt,
      comment: "更新批注",
    });
    await expect(
      mutateAnnotation(project.root, revision.revisionId, {
        action: "delete",
        id: record.id,
        expectedUpdatedAt: record.updatedAt,
      }),
    ).rejects.toThrow(/冲突/);
    await mutateAnnotation(project.root, revision.revisionId, {
      action: "delete",
      id: record.id,
      expectedUpdatedAt: edited.sidecar.records[0].updatedAt,
    });
    expect((await readAnnotationStore(project.root, revision.revisionId)).sidecar.records).toEqual([]);
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});
