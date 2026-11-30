import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { decodeAnchorLink, encodeAnchorLink } from "../src/main/annotations/anchor-link";
import { createRangeAnchor, type DocumentAnchor } from "../src/shared/document/anchor";
import { buildTranslationSelectionIndex, translationQuote } from "../src/shared/reader/translation-selection";
import { selectionIds as ids, testSelectionTree } from "./fixtures/document-selection";

const tree = testSelectionTree(randomUUID());
const base = randomUUID();
const unitId = ids.unit;
const sentenceId = ids.secondSentence;
const range = createRangeAnchor(tree, [{ unitId, sentenceId, start: 7, end: 12 }]);
const prefix = "paper://anchor/v1/";
function wire(payload: unknown) {
  return prefix + Buffer.from(JSON.stringify(payload, null, 2)).toString("base64url");
}

test("annotations-results 全部节点和 UTF-16 选区规范化往返", () => {
  const anchors: DocumentAnchor[] = [
    { kind: "section", sectionId: ids.section },
    { kind: "block", blockId: ids.block },
    { kind: "atom", atomId: ids.atom, unitId },
    { kind: "unit", unitId },
    { kind: "sentence", sentenceId, unitId },
    range,
  ];
  for (const anchor of anchors) {
    const url = encodeAnchorLink({ tree }, base, anchor);
    const payload = decodeAnchorLink({ tree }, url);
    expect(payload).toMatchObject({ v: 1, paper: tree.paperId, base, anchor });
    if (anchor.kind !== "range") expect(payload.snapshot?.sha256).toMatch(/^[a-f0-9]{64}$/);
    const reordered = decodeAnchorLink(
      { tree },
      wire({ ...payload, anchor: Object.fromEntries(Object.entries(anchor).reverse()) }),
    );
    expect(encodeAnchorLink({ tree }, reordered.base, reordered.anchor)).toBe(url);
  }
});

test("annotations-results 译文精确选区保留独立偏移、语言和译文版本", () => {
  const index = buildTranslationSelectionIndex([
    {
      unitId,
      unitKind: "paragraph",
      sentences: [
        {
          unitId,
          sentenceId,
          status: "ready",
          parts: [{ kind: "text", text: "示例😀", start: 0, end: 4 }],
        },
      ],
    },
  ]);
  const context = { tree, translation: { language: "zh", index } };
  const ranges = [{ unitId, sentenceId, start: 2, end: 4 }];
  const view = {
    language: "zh" as const,
    translationRevision: randomUUID(),
    ranges,
    quote: translationQuote(index, ranges),
  };
  const url = encodeAnchorLink(context, base, range, view);
  expect(decodeAnchorLink(context, url)).toMatchObject({ anchor: range, view });
  expect(view.quote.text).toBe("😀");
  expect(() => encodeAnchorLink(context, base, { kind: "unit", unitId: ids.secondUnit }, view)).toThrow(/不属于/);
  expect(() => encodeAnchorLink(context, base, range, { ...view, quote: range.quote })).toThrow(/quote/);
});

test("annotations-results 拒绝跨论文、损坏编码、非法结构与过大选区", () => {
  const context = { tree };
  const url = encodeAnchorLink(context, base, range);
  const payload = decodeAnchorLink(context, url);
  expect(() => decodeAnchorLink({ tree: testSelectionTree(randomUUID()) }, url)).toThrow(/wrong-paper/);
  for (const invalid of [
    url.replace("/v1/", "/v2/"),
    url + "=",
    wire({ ...payload, v: 2 }),
    wire({ ...payload, file: "/path" }),
    wire({ ...payload, paper: "2401.00001" }),
    wire({ ...payload, anchor: { ...range, ranges: [{ unitId: ids.secondUnit, sentenceId, start: 0, end: 1 }] } }),
    wire({ ...payload, anchor: { ...range, ranges: [{ unitId, sentenceId, start: 0, end: 999 }] } }),
    wire({ ...payload, anchor: { kind: "unit", unitId } }),
    prefix + "A".repeat(65536),
  ])
    expect(() => decodeAnchorLink(context, invalid)).toThrow();
  expect(() => encodeAnchorLink(context, base, { ...range, ranges: Array(257).fill(range.ranges[0]) })).toThrow(/预算/);
  const large = testSelectionTree(tree.paperId);
  large.sentences[sentenceId].content = [{ kind: "text", text: "长".repeat(18000) }];
  const longRange = createRangeAnchor(large, [{ unitId, sentenceId, start: 0, end: 18000 }]);
  expect(() => encodeAnchorLink({ tree: large }, base, longRange)).toThrow(/预算/);
});
