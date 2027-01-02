import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { parseDocumentTree } from "../src/shared/document/tree";
import { testDocumentIds, testDocumentTree } from "./fixtures/document-tree";

test("document-core 拒绝跨节点类型重复 ID", () => {
  const tree = testDocumentTree(randomUUID());
  tree.blocks[0].id = testDocumentIds.section;

  expect(() => parseDocumentTree(tree)).toThrow(/ID|唯一|重复/);
});

test("document-core 拒绝原子与所属单元不一致", () => {
  const tree = testDocumentTree(randomUUID());
  tree.atoms[testDocumentIds.atom].unitId = randomUUID();

  expect(() => parseDocumentTree(tree)).toThrow(/atom|原子|所属|引用/);
});

test("document-core 拒绝与清单 paperId 不匹配的正文树", () => {
  const tree = testDocumentTree(randomUUID());

  expect(() => parseDocumentTree(tree, randomUUID())).toThrow(/paperId|论文身份/);
});

test("document-core 原始 HTML 按 UTF-8 字节执行 2 MiB 上限", () => {
  const tree = testDocumentTree(randomUUID());
  const raw = {
    id: randomUUID(),
    sectionId: testDocumentIds.section,
    kind: "raw" as const,
    html: "文".repeat(699050) + "ab",
    text: "文",
    limitations: ["原始片段"],
  };
  tree.blocks.push(raw);
  expect(() => parseDocumentTree(tree)).not.toThrow();
  raw.html += "c";
  expect(() => parseDocumentTree(tree)).toThrow("2 MiB");
});
