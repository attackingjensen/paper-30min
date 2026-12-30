import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import Schema from "typebox/schema";
import { correctionScope, scopedEdit, proposalParameters } from "../src/main/correction-scope";
import { createRangeAnchor } from "../src/shared/document/anchor";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";

test("Agent 修正工具仅接受单项候选，拒绝发布请求、重复对象和文件路径", () => {
  const schema = Schema.Compile(proposalParameters);
  const edit = { type: "unit-merge", unitIds: [ids.unit, ids.secondUnit] };
  expect(schema.Check({ edit })).toBe(true);
  expect(schema.Check({ edit, publish: true })).toBe(false);
  expect(schema.Check({ edit: { ...edit, unitIds: [ids.unit, ids.unit] } })).toBe(false);
  const image = { type: "figure-asset", blockId: ids.block, sha256: "a".repeat(64) };
  expect(schema.Check({ edit: image })).toBe(true);
  expect(schema.Check({ edit: { ...image, path: "../other.png" } })).toBe(false);
});

test("Agent 修正按句内 UTF-16 范围定位，跨过公式及前句也只替换所选文字", () => {
  const document = testSelectionTree(randomUUID());
  const selected = createRangeAnchor(document, [
    { unitId: ids.unit, sentenceId: ids.secondSentence, start: 7, end: 9 },
  ]);
  const scope = correctionScope({ document, sourceBase: document }, [
    {
      selection: { baseRevision: randomUUID(), originalAnchors: [selected], view: { kind: "source" } },
      projectId: randomUUID(),
      paperId: document.paperId,
      excerpt: "😀",
    },
  ]);
  const prefix = `Dr. ⟦atom:${ids.atom}⟧ in 论文 remains one sentence.Second `;
  const edit = { type: "unit-text" as const, unitId: ids.unit, start: prefix.length, expected: "😀", text: "OK" };
  expect(scopedEdit(document, scope, edit)).toMatchObject({ text: prefix + "OK é sentence." });
  expect(() => scopedEdit(document, scope, { ...edit, start: 0, expected: "Dr." })).toThrow("选中");
  expect(() => scopedEdit(document, scope, { type: "unit-merge", unitIds: [ids.unit, ids.secondUnit] })).toThrow(
    "完整选中",
  );
  expect(() =>
    scopedEdit(document, scope, { type: "unit-move", unitId: ids.unit, position: "after", anchorId: ids.secondUnit }),
  ).toThrow("完整选中");
});
