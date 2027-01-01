import type { PdfDocumentObject } from "@embedpdf/models";
import { blockUnits, projectSentenceText } from "../../shared/document/anchor.js";
import { sentenceSourceDigestInput } from "../../shared/document/changeset.js";
import type { DocumentTree } from "../../shared/document/tree.js";
import type { PdfLocation, PdfMapping, PdfRegion } from "../../shared/pdf-mapping.js";
import type { PdfParseFactsFile } from "../../shared/parsing.js";
import { calibrate } from "./page-crop.js";
import { PdfTextIndex, type PdfTextMatch } from "./mapping-text.js";

interface Target {
  subject: "unit" | "block";
  id: string;
  excerpt: string;
  pages: number[];
  parsed: PdfRegion[];
  match?: PdfTextMatch;
  changed?: boolean;
  conflict?: boolean;
}

function calibratedRegions(doc: PdfDocumentObject, facts?: PdfParseFactsFile) {
  const byAlias = new Map<string, PdfRegion | null>();
  if (facts?.pageCount !== doc.pages.length) return byAlias;
  for (const { page, width, height, blocks, modelSettings } of facts.pages) {
    if (
      !modelSettings ||
      typeof modelSettings !== "object" ||
      Array.isArray(modelSettings) ||
      modelSettings.use_doc_preprocessor
    )
      continue;
    for (const { blockId, bbox } of blocks) {
      const key = `page-${page}/b${blockId}`;
      const rect = calibrate({ key, page, pageWidth: width, pageHeight: height, bbox }, doc.pages[page - 1]);
      byAlias.set(key, rect && !byAlias.has(key) ? { page, ...rect } : null);
    }
  }
  return byAlias;
}

export function mappingTargets(
  doc: PdfDocumentObject,
  tree: DocumentTree,
  sourceBase?: DocumentTree,
  facts?: PdfParseFactsFile,
) {
  const byAlias = calibratedRegions(doc, facts);
  const sourceBlocks = new Map(sourceBase?.blocks.map((block) => [block.id, block]));
  const index = new PdfTextIndex();
  const targets: Target[] = [];
  function original(aliases?: string[]) {
    const pages = new Set<number>();
    const parsed: PdfRegion[] = [];
    for (const alias of aliases ?? []) {
      const match = /^page-([1-9]\d*)(?:\/b\d+)?$/.exec(alias);
      if (!match || Number(match[1]) > doc.pages.length) continue;
      pages.add(Number(match[1]));
      const region = byAlias.get(alias);
      if (region) parsed.push(region);
    }
    return { pages: [...pages], parsed: parsed.length === aliases?.length ? parsed : [] };
  }
  for (const block of tree.blocks) {
    const sourceBlock = sourceBlocks.get(block.id);
    if (block.kind !== "unit") {
      const excerpt = block.kind === "figure" ? "图片" : block.kind === "table" ? "表格" : block.text.slice(0, 80);
      const changed =
        sourceBase !== undefined &&
        (!sourceBlock ||
          sourceBlock.kind !== block.kind ||
          (block.kind === "figure" &&
            sourceBlock.kind === "figure" &&
            block.asset?.sha256 !== sourceBlock.asset?.sha256) ||
          ("text" in block && "text" in sourceBlock && block.text !== sourceBlock.text));
      targets.push({
        id: block.id,
        subject: "block",
        excerpt,
        changed,
        ...original(changed ? undefined : sourceBlock?.sourceAliases),
      });
    }
    for (const id of blockUnits(block)) {
      const unit = tree.units[id];
      const base = sourceBase?.units[id];
      const changed =
        sourceBase !== undefined &&
        (!base ||
          base.kind !== unit.kind ||
          base.sentenceIds.length !== unit.sentenceIds.length ||
          unit.sentenceIds.some(
            (sentence, i) =>
              sentenceSourceDigestInput(tree, sentence) !== sentenceSourceDigestInput(sourceBase, base.sentenceIds[i]),
          ));
      const text = unit.sentenceIds
        .map((sentence) => projectSentenceText(tree, sentence))
        .join(" ")
        .trim();
      const aliases = base?.sourceAliases ?? (sourceBlock?.kind === "unit" ? sourceBlock.sourceAliases : undefined);
      targets.push({
        id,
        subject: "unit",
        excerpt: text.slice(0, 80) || "空单元",
        changed,
        match: index.add(text),
        ...original(changed ? undefined : aliases),
      });
    }
  }
  return { index, targets };
}

function markConflicts(targets: Target[], direction: "forward" | "backward") {
  const reverse = direction === "backward";
  let page = reverse ? Infinity : 0;
  let offset = 0;
  for (let i = 0; i < targets.length; i++) {
    const target = targets[reverse ? targets.length - 1 - i : i];
    const { match, pages } = target;
    const hit = match?.count === 1 && !match.repeated ? match.first : undefined;
    if (hit && pages.length && !pages.includes(hit.page)) target.conflict = true;
    if (hit && (!pages.length || pages.includes(hit.page))) {
      if (
        reverse
          ? hit.page > page || (hit.page === page && hit.end > offset)
          : hit.page < page || (hit.page === page && hit.start < offset)
      )
        target.conflict = true;
      if (
        reverse
          ? hit.page < page || (hit.page === page && hit.start < offset)
          : hit.page > page || (hit.page === page && hit.end > offset)
      ) {
        page = hit.page;
        offset = reverse ? hit.start : hit.end;
      }
    } else if (pages.length === 1 && (reverse ? pages[0] < page : pages[0] > page)) {
      page = pages[0];
      offset = reverse ? Infinity : 0;
    }
  }
}

function locate(target: Target, doc: PdfDocumentObject, limitation?: string): PdfLocation {
  const { pages, parsed, changed, match, conflict } = target;
  const hit = limitation ? undefined : match?.first;
  const unique = hit && match?.count === 1 && !match.repeated && !conflict;
  const textRegions = unique && hit.regions.length ? hit.regions : undefined;
  if (parsed.length)
    return {
      kind: "parsed",
      regions: parsed,
      textRegions,
      reason: textRegions ? "同源解析块已校准，文字也有唯一匹配。" : "同源解析块已通过页面几何校准。",
    };
  if (textRegions) return { kind: "text", regions: textRegions, reason: "全文唯一匹配，正文顺序一致且有文字坐标。" };
  if (!pages.length && !limitation && match && match.count > 1)
    return { kind: "ambiguous", pages: match.pages, count: match.count, reason: "相同文本在 PDF 中出现多次。" };
  if (pages.length > 1)
    return { kind: "ambiguous", pages, count: pages.length, reason: "来源涉及多个页面，无法校准完整区域。" };
  const page = pages[0] ?? (unique ? hit.page : undefined);
  let reason: string;
  if (limitation) reason = limitation;
  else if (page && doc.pages[page - 1].rotation) reason = "页面有旋转，无法校准区域。";
  else if (conflict) reason = "文本顺序或页码与正文依据冲突。";
  else if (match?.repeated) reason = "正文中有重复单元，不能确定对应关系。";
  else if (match && match.count > 1) reason = "PDF 中有重复文本，仅能确认来源页。";
  else if (hit) reason = "文本坐标缺失或超出页面。";
  else if (changed) reason = "本地修订与来源不一致，未沿用原位置。";
  else if (page) reason = "同源页码有效，解析区域缺失或无法校准。";
  else if (!match) reason = "没有可用的解析区域或可检索文字。";
  else reason = "PDF 未找到完整匹配的文本，或缺少文本层。";
  return page ? { kind: "page", page, reason } : { kind: "missing", reason };
}

export function resolveEvidence(doc: PdfDocumentObject, targets: Target[], limitation?: string) {
  if (!limitation) {
    markConflicts(targets, "forward");
    markConflicts(targets, "backward");
  }
  const entries: PdfMapping["entries"] = {};
  for (const target of targets) {
    entries[target.id] = {
      subject: target.subject,
      excerpt: target.excerpt,
      location: locate(target, doc, limitation),
    };
  }
  return entries;
}
