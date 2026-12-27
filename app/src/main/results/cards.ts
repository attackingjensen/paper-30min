import type { ResultLocation, ResultCard as Card, resultIssues } from "../../shared/results.js";
import { canonical } from "../../shared/canonical-json.js";
import type { DocumentTree } from "../../shared/document/tree.js";
import {
  classifyTranslationSelection,
  type TranslationSelectionIndex,
} from "../../shared/reader/translation-selection.js";
import type { NodeType, Tombstone } from "../../shared/document/changeset.js";
import { parseAnchorLinkPayload, verifyAnchorLinkPayload } from "../annotations/anchor-link.js";
import { scanResultMarkdown } from "./scan.js";
import type { parseResultMarkdown } from "./markdown.js";

type Payload = ReturnType<typeof parseAnchorLinkPayload>;
type Markdown = ReturnType<typeof parseResultMarkdown>;
type Diagnostic = ResultLocation & {
  reason: keyof typeof resultIssues;
  excerpt?: string;
};
interface Context {
  translation?: (language: "zh" | "en") => Promise<TranslationSelectionIndex | undefined>;
  tree: DocumentTree;
  translations?: Partial<Record<"en" | "zh", TranslationSelectionIndex>>;
  revisionId?: string;
  tombstones?: ReadonlyMap<string, Tombstone>;
}

function retiredTarget(context: Context, { anchor, view }: Payload) {
  const find = (type: NodeType, id: string) => context.tombstones?.get(`${type}:${id}`);
  const findRange = ({ unitId, sentenceId }: { unitId: string; sentenceId: string }) =>
    find("sentence", sentenceId) ?? find("unit", unitId);
  for (const range of view?.ranges ?? []) {
    const retired = findRange(range);
    if (retired) return retired;
  }
  switch (anchor.kind) {
    case "section":
      return find("section", anchor.sectionId);
    case "block":
      return find("block", anchor.blockId);
    case "unit":
      return find("unit", anchor.unitId);
    case "sentence":
      return findRange(anchor);
    case "atom":
      return find("atom", anchor.atomId) ?? find("unit", anchor.unitId);
    case "range":
      for (const range of anchor.ranges) {
        const retired = findRange(range);
        if (retired) return retired;
      }
  }
  return undefined;
}

export async function resolve(
  context: Context,
  url: string,
): Promise<{ payload: Payload; key: string } | { reason: Diagnostic["reason"]; excerpt?: string }> {
  let payload: Payload;
  try {
    payload = parseAnchorLinkPayload(url);
  } catch {
    return { reason: "invalid" };
  }
  const { anchor, view } = payload;
  const excerpt = view?.quote.text ?? (anchor.kind === "range" ? anchor.quote.text : payload.snapshot?.excerpt);
  if (payload.paper !== context.tree.paperId) return { reason: "wrong-paper", excerpt };
  const tombstone = retiredTarget(context, payload);
  if (tombstone) return { reason: "removed", excerpt: excerpt || tombstone.excerpt };
  try {
    verifyAnchorLinkPayload({ tree: context.tree }, { ...payload, view: undefined });
  } catch {
    return { reason: payload.base === context.revisionId ? "invalid" : "source-changed", excerpt };
  }
  if (view) {
    const index = context.translations?.[view.language] ?? (await context.translation?.(view.language));
    if (!index) return { reason: "translation-changed", excerpt: view.quote.text };
    const selection = classifyTranslationSelection(index, view.translationRevision, view);
    if (selection.status === "stale" || selection.status === "removed")
      return { reason: "translation-changed", excerpt: view.quote.text };
    try {
      payload = verifyAnchorLinkPayload(
        { tree: context.tree, translation: { language: view.language, index } },
        { ...payload, view: selection.status === "active" ? { ...view, quote: selection.quote } : view },
      );
    } catch {
      return { reason: "translation-changed", excerpt: view.quote.text };
    }
  }
  return { payload, key: canonical([anchor, view ? [view.language, view.ranges] : null]) };
}

async function fileCards(path: string, document: Markdown, context: Context | (() => Promise<Context>)) {
  const checked = new Map<string, Awaited<ReturnType<typeof resolve>>>();
  const cards = new Map<string, Card>();
  const diagnostics: Diagnostic[] = [];
  let valid = 0;
  for (const { excerpt, ...location } of document.links) {
    let result = checked.get(location.url);
    if (!result) {
      if (typeof context === "function") context = await context();
      result = await resolve(context, location.url);
      checked.set(location.url, result);
    }
    if ("reason" in result) {
      diagnostics.push({
        ...location,
        reason: result.reason,
        excerpt: result.excerpt || excerpt,
      });
      continue;
    }
    if (++valid > 2000) return { path, status: "skipped", reason: "occurrence-budget" } as const;
    let card = cards.get(result.key);
    if (!card) {
      const { anchor, view } = result.payload;
      card = {
        path,
        title: document.title,
        kind: document.kind,
        excerpt,
        status: "active",
        anchor,
        ...(view && { view }),
        occurrences: [],
      };
      cards.set(result.key, card);
    }
    card.occurrences.push({ ...location, ordinal: card.occurrences.length + 1 });
  }
  return { path, status: "checked", cards: [...cards.values()], diagnostics } as const;
}

export async function* scanResultCards(
  root: string,
  context: Context | (() => Promise<Context>),
  signal?: AbortSignal,
  drafts?: ReadonlyMap<string, string>,
) {
  for await (const file of scanResultMarkdown(root, signal, drafts)) {
    yield file.status === "skipped" ? file : fileCards(file.path, file.document, context);
  }
}
