import { expect, test } from "@playwright/test";
import { editAnnotationComment, type TextAnnotation } from "../src/shared/annotations/records";

const record: TextAnnotation = {
  id: "00000000-0000-4000-8000-000000000001",
  kind: "note",
  selection: { kind: "unit", unitId: "00000000-0000-4000-8000-000000000002" },
  comment: "初始批注",
  createdRevision: "00000000-0000-4000-8000-000000000003",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  staleReason: "source-changed",
};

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
