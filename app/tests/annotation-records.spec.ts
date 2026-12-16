import { expect, test } from "@playwright/test";
import { editAnnotationComment, parseAnnotationSidecar, type TextAnnotation } from "../src/shared/annotations/records";

const record: TextAnnotation = {
  id: "00000000-0000-4000-8000-000000000001",
  kind: "note",
  selection: {
    baseRevision: "00000000-0000-4000-8000-000000000003",
    originalAnchors: [{ kind: "unit", unitId: "00000000-0000-4000-8000-000000000002" }],
    view: { kind: "source" },
  },
  comment: "初始批注",
  createdRevision: "00000000-0000-4000-8000-000000000003",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  staleReason: "source-changed",
};

test("批注侧车拒绝重复 ID、错误 revision 与空 note", () => {
  const sidecar = { formatVersion: 1, revisionId: record.createdRevision, records: [record] };
  expect(parseAnnotationSidecar(sidecar, record.createdRevision)).toEqual(sidecar);
  expect(() => parseAnnotationSidecar({ ...sidecar, records: [record, record] }, record.createdRevision)).toThrow(
    /重复/,
  );
  expect(() => parseAnnotationSidecar(sidecar, record.id)).toThrow(/revision/);
  expect(() =>
    parseAnnotationSidecar({ ...sidecar, records: [{ ...record, comment: " " }] }, record.createdRevision),
  ).toThrow(/不能为空/);
});

test("批注编辑要求更新时间基线且保留 stale 状态", () => {
  const edited = editAnnotationComment(record, {
    expectedUpdatedAt: record.updatedAt,
    comment: "修改后的批注",
    updatedAt: "2026-12-02T00:00:00.000Z",
  });
  expect(edited).toMatchObject({
    id: record.id,
    createdRevision: record.createdRevision,
    createdAt: record.createdAt,
    updatedAt: "2026-12-02T00:00:00.000Z",
    comment: "修改后的批注",
    staleReason: "source-changed",
  });
  expect(record.comment).toBe("初始批注");
});

test("批注编辑拒绝过时基线和空 note", () => {
  expect(() =>
    editAnnotationComment(record, {
      expectedUpdatedAt: "2026-11-30T00:00:00.000Z",
      comment: "丢失更新",
      updatedAt: "2026-12-02T00:00:00.000Z",
    }),
  ).toThrow(/基线冲突/);
  expect(() =>
    editAnnotationComment(record, {
      expectedUpdatedAt: record.updatedAt,
      comment: "  ",
      updatedAt: "2026-12-02T00:00:00.000Z",
    }),
  ).toThrow(/不能为空/);
});
