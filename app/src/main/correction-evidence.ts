import { parse, type DefaultTreeAdapterMap } from "parse5";
import type { DocumentTree } from "../shared/document/tree.js";
import type { SourceReadEvidence } from "../shared/source-evidence.js";
import type { StoredEdit } from "./correction-scope.js";
import { readSourceSnapshotFile } from "./project-core.js";
import { resolveVerification } from "./pdf/verification.js";
import type { SourceReadTask } from "./source-task.js";

function htmlTargets(html: string, aliases: Set<string>) {
  const locations = new Map<string, { startOffset: number; endOffset: number } | null>();
  const stack: DefaultTreeAdapterMap["node"][] = [parse(html, { sourceCodeLocationInfo: true })];
  while (stack.length) {
    const node = stack.pop()!;
    if ("childNodes" in node) for (const child of node.childNodes) stack.push(child);
    if (!("attrs" in node)) continue;
    const id = node.attrs.find((attr) => attr.name === "id")?.value;
    if (id && aliases.has(id)) locations.set(id, locations.has(id) ? null : (node.sourceCodeLocation ?? null));
  }
  return locations;
}

export async function correctionEvidence(
  task: SourceReadTask,
  edit: StoredEdit,
  sourceBase: DocumentTree,
  ids: string[],
  signal?: AbortSignal,
) {
  if (!ids.length) throw new Error("请先查阅对应的固定来源，提交本轮证据编号。");
  const evidence: SourceReadEvidence[] = [];
  for (const id of ids) {
    const item = await task.evidence(id, signal);
    if (!item) throw new Error("证据不属于本轮来源读取。");
    evidence.push(item);
  }
  const mismatch = new Error("本轮证据没有覆盖指定对象，或包含无关范围。请核对固定来源。");
  if (edit.type === "figure-asset") {
    const block = sourceBase.blocks.find((block) => block.id === edit.blockId);
    if (
      block?.kind !== "figure" ||
      block.asset?.sha256 !== edit.asset.sha256 ||
      !evidence.every(({ coverage }) => coverage.method === "asset-visual" && coverage.fileSha256 === edit.asset.sha256)
    )
      throw mismatch;
    return evidence;
  }
  const units =
    edit.type === "unit-merge"
      ? edit.unitIds
      : edit.type === "unit-move"
        ? [edit.unitId, edit.beforeUnitId ?? edit.afterUnitId!]
        : [edit.unitId];
  const covered = evidence.map((item) => item.coverage);
  if (covered.every((item) => item.method === "pdf-page")) {
    const pages = new Set<number>();
    for (const unitId of units) {
      const { scope, pageFacts } = await resolveVerification({
        root: task.root,
        expectedRevisionId: task.identity.revisionId,
        anchor: { kind: "unit", unitId },
      });
      if (
        pageFacts.some((range) => !range.length) ||
        covered.some((item) => item.pdfSnapshotId !== scope.pdfSnapshotId)
      )
        throw mismatch;
      for (const page of scope.pages) pages.add(page);
    }
    if (
      covered.some((item) => !pages.has(item.page)) ||
      [...pages].some((page) => !covered.some((item) => item.page === page))
    )
      throw mismatch;
  } else if (covered.every((item) => item.method === "html-text")) {
    const snapshot = await task.snapshot(signal);
    const { bytes, record } = await readSourceSnapshotFile(
      task.root,
      snapshot,
      "document.html",
      128 * 1024 * 1024,
      signal,
    );
    if (covered.some((item) => item.path !== snapshot.path + "/document.html" || item.fileSha256 !== record.sha256))
      throw mismatch;
    const aliases = units.map((id) => sourceBase.units[id]?.sourceAliases ?? []);
    const locations = htmlTargets(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
      new Set(aliases.flat()),
    );
    covered.sort((a, b) => a.range.start - b.range.start);
    const used = new Set<number>();
    for (const group of aliases) {
      if (
        !group.some((id) => {
          const location = locations.get(id);
          if (!location) return false;
          let end = location.startOffset;
          for (const [index, { range }] of covered.entries()) {
            if (range.start > end) break;
            if (range.end <= location.startOffset || range.start >= location.endOffset) continue;
            used.add(index);
            end = Math.max(end, range.end);
          }
          return end >= location.endOffset;
        })
      )
        throw mismatch;
    }
    if (used.size !== covered.length) throw mismatch;
  } else throw mismatch;
  return evidence;
}
