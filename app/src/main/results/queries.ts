import type { ProjectQuery } from "../../shared/contracts.js";
import { createRangeAnchor } from "../../shared/document/anchor.js";
import { buildReaderProjection } from "../../shared/reader/projection.js";
import {
  buildTranslationSelectionIndex,
  type TranslationSelectionIndex,
} from "../../shared/reader/translation-selection.js";
import { buildTranslationUnitViews, readerProjectionUnits } from "../../shared/reader/translation-view.js";
import { resultIssues, type ResultScan } from "../../shared/results.js";
import { encodeAnchorLink } from "../annotations/anchor-link.js";
import { validateSelection } from "../annotations/commands.js";
import { readCurrentContent, readCurrentRevisionId } from "../project-core.js";
import { readTranslationProjection } from "../translation/store.js";
import { resolve, scanResultCards } from "./cards.js";
import { resolveMarkdownOccurrence } from "./markdown.js";

export async function createAnchorLink(command: Extract<ProjectQuery, { type: "coreCreateAnchorLink" }>) {
  const context = await validateSelection(command.root, command.selection);
  const { baseRevision, originalAnchors, view } = context.selection;
  if (view.kind === "source") {
    if (originalAnchors.length !== 1) throw new Error("请复制一段连续的原文选区。");
    return encodeAnchorLink(context, baseRevision, originalAnchors[0]);
  }
  const source = createRangeAnchor(
    context.tree,
    view.ranges.map(({ unitId, sentenceId }) => ({
      unitId,
      sentenceId,
      start: 0,
      end: context.tree.sentences[sentenceId].content.reduce(
        (length, part) => length + (part.kind === "text" ? part.text.length : 1),
        0,
      ),
    })),
  );
  const { language, translationRevision, ranges, quote } = view;
  return encodeAnchorLink(context, baseRevision, source, { language, translationRevision, ranges, quote });
}

async function currentDocument(root: string, expectedRevision?: string) {
  const revisionId = await readCurrentRevisionId(root);
  if (expectedRevision && expectedRevision !== revisionId) throw new Error("正文已更新，请刷新工程后查看关联成果。");
  if (!revisionId) throw new Error("正文已更新，请重新定位。");
  const { documents, tombstones: retired } = await readCurrentContent(root, revisionId);
  const tree = documents.document;
  const tombstones = new Map(retired.map((entry) => [`${entry.nodeType}:${entry.nodeId}`, entry]));
  const cache = new Map<string, TranslationSelectionIndex | undefined>();
  const translation = async (language: "zh" | "en") => {
    if (!cache.has(language)) {
      const data = await readTranslationProjection(root, revisionId, language).catch(() => null);
      if (data) {
        const projection = buildReaderProjection(tree);
        const units = buildTranslationUnitViews(readerProjectionUnits(projection), data);
        cache.set(language, buildTranslationSelectionIndex(units, projection, data));
      } else cache.set(language, undefined);
    }
    return cache.get(language);
  };
  return { tree, revisionId, translation, tombstones };
}

export async function resolveAnchorLink({
  root,
  url,
  occurrence,
}: Extract<ProjectQuery, { type: "coreResolveAnchorLink" }>) {
  const context = await currentDocument(root);
  const resolved = await resolve(context, url);
  if ("reason" in resolved) {
    const message = resultIssues[resolved.reason];
    throw new Error(resolved.excerpt ? `${message}。原引用摘录：${resolved.excerpt}` : message);
  }
  const { anchor, view } = resolved.payload;
  const target = { anchor, view, revisionId: context.revisionId };
  if (!occurrence) return target;
  if (occurrence.location.url !== url) throw new Error("无法确认该处引用。");
  return { ...target, occurrence: resolveMarkdownOccurrence(occurrence.text, occurrence.location) };
}

const scans = new Map<string, AbortController>();

export async function resultCards({
  root,
  revisionId,
  drafts,
  viewId,
}: Extract<ProjectQuery, { type: "coreResultCards" }>) {
  const key = JSON.stringify([root, viewId]);
  scans.get(key)?.abort();
  const scan = new AbortController();
  scans.set(key, scan);
  try {
    let current: ReturnType<typeof currentDocument> | undefined;
    const context = () => (current ??= currentDocument(root, revisionId));
    const sources = new Map(drafts.map((draft) => [draft.path, draft.text]));
    const result: ResultScan = { cards: [], issues: [] };
    for await (const file of scanResultCards(root, context, scan.signal, sources)) {
      if (file.status === "skipped") result.issues.push({ path: file.path, reason: "skipped" });
      else {
        result.cards.push(...file.cards);
        for (const { line, reason, excerpt } of file.diagnostics)
          result.issues.push({ path: file.path, line, reason, excerpt });
      }
    }
    return result;
  } finally {
    if (scans.get(key) === scan) scans.delete(key);
  }
}
