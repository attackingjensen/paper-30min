import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { migrateAnnotations } from "../src/shared/annotations/migrate";
import { createDocumentChangeset } from "../src/shared/document/changeset";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";
import type { TextAnnotation } from "../src/shared/annotations/records";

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
