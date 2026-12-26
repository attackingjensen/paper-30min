import type { ResultLocation, ResultCard as Card, resultIssues } from "../../shared/results.js";
import { canonical } from "../../shared/canonical-json.js";
import type { DocumentTree } from "../../shared/document/tree.js";
import type { TranslationSelectionIndex } from "../../shared/reader/translation-selection.js";
import type { Tombstone } from "../../shared/document/changeset.js";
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
  tombstonesByRevision?: ReadonlyMap<string, readonly Tombstone[]>;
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
  if (payload.paper !== context.tree.paperId) return { reason: "wrong-paper" };
  const { anchor, view } = payload;
  const tombstone = context.tombstonesByRevision?.get(payload.base)?.find((entry) => {
    try {
      return (
        entry.nodeType ===
          (anchor.kind === "range"
            ? "unit"
            : anchor.kind === "section"
              ? "section"
              : anchor.kind === "atom"
                ? "atom"
                : anchor.kind === "block"
                  ? "block"
                  : anchor.kind) &&
        entry.nodeId ===
          (anchor.kind === "range"
            ? anchor.ranges[0]?.unitId
            : anchor.kind === "section"
              ? anchor.sectionId
              : anchor.kind === "atom"
                ? anchor.atomId
                : anchor.kind === "block"
                  ? anchor.blockId
                  : anchor.kind === "sentence"
                    ? anchor.sentenceId
                    : anchor.unitId)
      );
    } catch {
      return false;
    }
  });
  if (tombstone) return { reason: "removed", excerpt: tombstone.excerpt };
  try {
    verifyAnchorLinkPayload({ tree: context.tree }, { ...payload, view: undefined });
  } catch {
    return {
      reason: "source-changed",
      excerpt: payload.snapshot?.excerpt ?? (anchor.kind === "range" ? anchor.quote.text : undefined),
    };
  }
  if (view) {
    const index = context.translations?.[view.language] ?? (await context.translation?.(view.language));
    if (!index || view.ranges.some(({ sentenceId }) => index.sentences.get(sentenceId)?.status !== "ready"))
      return { reason: "translation-changed", excerpt: view.quote.text };
    try {
      verifyAnchorLinkPayload({ tree: context.tree, translation: { language: view.language, index } }, payload);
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
        ...("excerpt" in result && result.excerpt ? { excerpt: result.excerpt } : {}),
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
