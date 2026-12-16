import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { migrateAnnotations } from "../src/shared/annotations/migrate";
import { createDocumentChangeset } from "../src/shared/document/changeset";
import { annotationInheritCommitHooks } from "../src/main/annotations/migrate";
import { readAnnotationStore, writeAnnotationStore } from "../src/main/annotations/store";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";
import { testDocumentIds, testDocumentTree, testRevisionFiles } from "./fixtures/document-tree";
import type { TextAnnotation } from "../src/shared/annotations/records";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("批注迁移保留移动节点，标记变更与删除并保留旧选区", () => {
  const base = testSelectionTree(randomUUID());
  const current = structuredClone(base);
  const baseRevision = randomUUID();
  const revisionId = randomUUID();
  current.sentences[ids.secondSentence].content = [{ kind: "text", text: "Changed sentence." }];
  delete current.sentences[ids.thirdSentence];
  delete current.units[ids.secondUnit];
  current.sections[ids.section].unitIds = [ids.unit];
  current.blocks = current.blocks.filter((block) => block.id !== ids.secondBlock);
  const record = (sentenceId: string, unitId: string): TextAnnotation => ({
    id: randomUUID(),
    kind: "note",
    selection: { kind: "sentence", sentenceId, unitId },
    baseRevision,
    createdRevision: baseRevision,
    comment: "保留",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  });
  const records = [
    record(ids.sentence, ids.unit),
    record(ids.secondSentence, ids.unit),
    record(ids.thirdSentence, ids.secondUnit),
  ];
  const changeset = createDocumentChangeset({ base, current, baseRevision, revisionId });
  const result = migrateAnnotations({
    sidecar: { formatVersion: 1, revisionId: baseRevision, records },
    base,
    current,
    changeset,
  });
  expect(result.records[0]).toMatchObject({ baseRevision: revisionId, createdRevision: baseRevision });
  expect(result.records[1]).toEqual({ ...records[1], staleReason: "source-changed" });
  expect(result.records[2]).toEqual({ ...records[2], staleReason: "removed" });
  expect(records[0].baseRevision).toBe(baseRevision);
});

test("提交新 revision 前将原生批注原子迁移到新侧车", async () => {
  const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-annotation-migration-"));
  try {
    const project = await createProject({ parent: sandbox, name: "annotations" });
    const source = await publishSourceSnapshot({
      root: project.root,
      files: { "abs.html": Buffer.from("metadata"), "document.html": Buffer.from("paper") },
      metadata: { kind: "arxiv", canonicalId: "2401.00001v1" },
    });
    const baseRevision = await commitRevision({
      root: project.root,
      baseRevision: null,
      sourceSnapshotId: source.sourceSnapshotId,
      files: testRevisionFiles(project.manifest.paper.id, "论文"),
      metadata: { normalizationVersion: 1 },
    });
    const saved = await readAnnotationStore(project.root, baseRevision.revisionId);
    const annotation: TextAnnotation = {
      id: randomUUID(),
      kind: "note",
      selection: { kind: "unit", unitId: testDocumentIds.unit },
      baseRevision: baseRevision.revisionId,
      createdRevision: baseRevision.revisionId,
      comment: "保留这条批注",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    await writeAnnotationStore(project.root, { ...saved.sidecar, records: [annotation] }, saved.hash);

    const revisionId = randomUUID();
    const document = testDocumentTree(project.manifest.paper.id, "论文");
    const changeset = createDocumentChangeset({
      base: document,
      current: document,
      baseRevision: baseRevision.revisionId,
      revisionId,
    });
    await commitRevision(
      {
        root: project.root,
        baseRevision: baseRevision.revisionId,
        sourceSnapshotId: source.sourceSnapshotId,
        revisionId,
        files: testRevisionFiles(project.manifest.paper.id, "论文", baseRevision.revisionId),
        metadata: { normalizationVersion: 1 },
      },
      annotationInheritCommitHooks({
        root: project.root,
        baseRevision: baseRevision.revisionId,
        revisionId,
        document,
        changeset,
      }),
    );

    await expect(readAnnotationStore(project.root, revisionId)).resolves.toMatchObject({
      sidecar: {
        revisionId,
        records: [{ ...annotation, baseRevision: revisionId }],
      },
    });
    await expect(readAnnotationStore(project.root, baseRevision.revisionId)).resolves.toMatchObject({
      sidecar: { records: [annotation] },
    });

    const failedRevisionId = randomUUID();
    const originalWarn = console.warn;
    let warningCount = 0;
    console.warn = () => {
      warningCount += 1;
    };
    try {
      await commitRevision(
        {
          root: project.root,
          baseRevision: revisionId,
          sourceSnapshotId: source.sourceSnapshotId,
          revisionId: failedRevisionId,
          files: testRevisionFiles(project.manifest.paper.id, "论文", revisionId),
          metadata: { normalizationVersion: 1 },
        },
        annotationInheritCommitHooks({
          root: project.root,
          baseRevision: revisionId,
          revisionId: failedRevisionId,
          document,
          changeset: { ...changeset, baseRevision: randomUUID(), revisionId: failedRevisionId },
        }),
      );
    } finally {
      console.warn = originalWarn;
    }
    expect(warningCount).toBe(1);
    await expect(readAnnotationStore(project.root, failedRevisionId)).resolves.toMatchObject({
      sidecar: { records: [] },
    });
    await expect(readAnnotationStore(project.root, revisionId)).resolves.toMatchObject({
      sidecar: { records: [{ ...annotation, baseRevision: revisionId }] },
    });
  } finally {
    await fs.rm(sandbox, { recursive: true, force: true });
  }
});
