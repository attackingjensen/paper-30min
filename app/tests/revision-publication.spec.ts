import { expect, test } from "@playwright/test";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { mutateAnnotation } from "../src/main/annotations/commands";
import { readAnnotationStore } from "../src/main/annotations/store";
import { createDocumentMergeCandidate, publishDocumentMergeCandidate } from "../src/main/document/merge";
import { snapshotLocalPdf } from "../src/main/pdf/snapshot";
import { createVerification, readVerificationRecords } from "../src/main/pdf/verification";
import {
  commitRevision,
  createProject,
  openProject,
  readRevisionContext,
  readRevisionDocument,
} from "../src/main/project-core";
import { releaseProjectWriter } from "../src/main/project-writer";
import { translationSourceUnits } from "../src/main/translation/run";
import {
  commitTranslationUnit,
  readTranslationProjection,
  translationSentenceDigests,
} from "../src/main/translation/store";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";

test("project-core 合并各阶段中断后旧版可读，同一候选重试只继承最新且有效的关联", { tag: "@good" }, async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "paper30min-publication-"));
  const { root, manifest } = await createProject({ parent, name: "联合发布" });
  try {
    const pdf = await snapshotLocalPdf({ root, source: path.resolve("tests/fixtures/sample_paper.pdf") });
    if (!pdf.ok) throw new Error(pdf.diagnostic.code);
    const { sourceSnapshotId } = pdf.snapshot;
    const base = testSelectionTree(manifest.paper.id);
    const first = await commitRevision({
      root,
      sourceSnapshotId,
      baseRevision: null,
      files: {
        "document.json": Buffer.from(JSON.stringify(base)),
        "source-base.json": Buffer.from(JSON.stringify(base)),
        "tombstones.json": Buffer.from("[]"),
        "changeset.json": Buffer.from('{"baseRevision":null}'),
      },
    });
    const baseRevision = first.revisionId;
    const unit = translationSourceUnits(base).find((item) => item.unitId === ids.unit)!;
    const sentences = [
      {
        sentenceId: ids.sentence,
        content: [
          { kind: "text" as const, text: "数值为" },
          { kind: "atom" as const, atomId: ids.atom },
        ],
      },
      { sentenceId: ids.secondSentence, content: [{ kind: "text" as const, text: "第二句。" }] },
    ];
    await commitTranslationUnit({
      root,
      baseRevision,
      language: "zh",
      generator: { provider: "controlled", model: "controlled-translate", promptVersion: 1, schemaVersion: 1 },
      unit: { unitId: ids.unit, sentences },
      digests: translationSentenceDigests(base, unit, sentences),
    });
    const { sidecar } = await mutateAnnotation(root, baseRevision, {
      action: "create",
      kind: "note",
      comment: "原始批注",
      selection: {
        baseRevision,
        originalAnchors: [{ kind: "unit", unitId: ids.secondUnit }],
        view: { kind: "source" },
      },
    });
    const verified = await createVerification({
      root,
      expectedRevisionId: baseRevision,
      anchor: { kind: "unit", unitId: ids.unit },
      actor: { kind: "user", confirmed: true },
    });
    const translation = await readTranslationProjection(root, baseRevision, "zh");
    const initial = await readRevisionContext(root, baseRevision);
    const next = structuredClone(base);
    next.sentences[ids.secondSentence].content = [{ kind: "text", text: "Revised second sentence." }];
    const candidate = await createDocumentMergeCandidate({ root, baseRevision, sourceSnapshotId, candidate: next });
    for (const stage of ["revision-content", "revision-metadata", "before-current-replace"]) {
      await expect(
        publishDocumentMergeCandidate(candidate, {
          onCommitPoint(point) {
            if (point === stage) throw new Error(stage);
          },
        }),
      ).rejects.toThrow(stage);
      expect((await openProject(root)).currentRevision).toEqual(first);
      expect(await readRevisionContext(root, baseRevision)).toEqual(initial);
      expect(await readRevisionDocument(root, baseRevision, "document")).toEqual(base);
      expect(await readRevisionDocument(root, baseRevision, "source-base")).toEqual(base);
      expect(await readTranslationProjection(root, baseRevision, "zh")).toEqual(translation);
      expect((await readAnnotationStore(root, baseRevision)).sidecar).toEqual(sidecar);
      expect(await readVerificationRecords(root, baseRevision)).toEqual([verified]);
    }
    const previous = path.join(root, ".paper30min", "revisions", baseRevision);
    for (const file of ["verification.json", "translations/zh/index.json"]) {
      const original = await fs.readFile(path.join(previous, file));
      await fs.writeFile(path.join(previous, file), "{");
      try {
        await expect(publishDocumentMergeCandidate(candidate)).rejects.toThrow(/损坏/);
        expect((await openProject(root)).currentRevision).toEqual(first);
        expect(await readVerificationRecords(root, candidate.revisionId)).toEqual([]);
        expect((await readAnnotationStore(root, candidate.revisionId)).sidecar.records).toEqual([]);
        expect((await readTranslationProjection(root, candidate.revisionId, "zh")).units).toEqual([]);
      } finally {
        await fs.writeFile(path.join(previous, file), original);
      }
    }
    for (const file of [path.join(root, pdf.snapshot.path, "snapshot.json"), path.join(previous, "revision.json")]) {
      const original = await fs.readFile(file, "utf8");
      try {
        await expect(
          publishDocumentMergeCandidate(candidate, {
            async onCommitPoint(point) {
              if (point !== "revision-metadata") return;
              const metadata = JSON.parse(original);
              if (metadata.revisionId) metadata.sourceSnapshotId = candidate.revisionId;
              else metadata.originalName = "other.pdf";
              await fs.writeFile(file, JSON.stringify(metadata));
            },
          }),
        ).rejects.toThrow(/元数据在提交期间发生变化/);
      } finally {
        await fs.writeFile(file, original);
      }
      expect((await openProject(root)).currentRevision).toEqual(first);
    }
    const [note] = sidecar.records;
    await mutateAnnotation(root, baseRevision, {
      action: "edit",
      id: note.id,
      expectedUpdatedAt: note.updatedAt,
      comment: "中断后更新",
    });
    const { revisionId } = await publishDocumentMergeCandidate(candidate);
    expect(revisionId).toBe(candidate.revisionId);
    await expect(publishDocumentMergeCandidate(candidate)).rejects.toThrow(/baseRevision/);
    expect((await openProject(root)).currentRevision).toMatchObject({ revisionId, baseRevision, sourceSnapshotId });
    expect(await readRevisionDocument(root, revisionId, "document")).toEqual(next);
    expect(await readRevisionDocument(root, revisionId, "source-base")).toEqual(next);
    const { changeset } = await readRevisionContext(root, revisionId);
    expect(changeset).toEqual(candidate.changeset);
    expect(changeset.changes).toContainEqual({ nodeType: "sentence", nodeId: ids.secondSentence, status: "changed" });
    const translated = await readTranslationProjection(root, revisionId, "zh");
    expect(translated.units.find((item) => item.unitId === ids.unit)?.sentences).toMatchObject([
      { ...sentences[0], status: "ready" },
      { ...sentences[1], status: "stale", staleReason: "source-changed" },
    ]);
    expect((await readAnnotationStore(root, revisionId)).sidecar.records).toMatchObject([
      { id: note.id, comment: "中断后更新", selection: { baseRevision: revisionId } },
    ]);
    const records = await readVerificationRecords(root, revisionId);
    expect(records).toMatchObject([{ verifiedRevisionId: baseRevision, verificationId: verified.verificationId }]);
    const validity = (id: string) => records[0].coverage.find((entry) => entry.nodeId === id)?.validity;
    expect(validity(ids.sentence)).toBe("verified");
    expect(validity(ids.secondSentence)).toBe("modified-unreviewed");
  } finally {
    await releaseProjectWriter(root);
    await fs.rm(parent, { recursive: true, force: true });
  }
});
