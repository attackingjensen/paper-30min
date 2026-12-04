import { canonical } from "../../shared/canonical-json.js";
import type { DocumentTree } from "../../shared/document/tree.js";
import type { TranslationSelectionIndex } from "../../shared/reader/translation-selection.js";
import { parseAnchorLinkPayload, verifyAnchorLinkPayload } from "../annotations/anchor-link.js";
import { scanResultMarkdown } from "./scan.js";
import type { parseResultMarkdown } from "./markdown.js";

type Payload = ReturnType<typeof parseAnchorLinkPayload>;
type Markdown = ReturnType<typeof parseResultMarkdown>;
type Location = Pick<Markdown["links"][number], "offset" | "line" | "column" | "url">;
type Diagnostic = Location & { reason: "invalid" | "wrong-paper" | "unresolved" };
interface Card {
  path: string;
  title: string;
  kind: Markdown["kind"];
  excerpt: string;
  status: "active";
  anchor: Payload["anchor"];
  view?: Payload["view"];
  occurrences: (Location & { ordinal: number })[];
}
interface Context {
  tree: DocumentTree;
  translations?: Partial<Record<"en" | "zh", TranslationSelectionIndex>>;
}

function resolve(context: Context, url: string): { payload: Payload; key: string } | { reason: Diagnostic["reason"] } {
  let payload: Payload;
  try {
    payload = parseAnchorLinkPayload(url);
  } catch {
    return { reason: "invalid" };
  }
  if (payload.paper !== context.tree.paperId) return { reason: "wrong-paper" };
  const { anchor, view } = payload;
  const index = view && context.translations?.[view.language];
  try {
    verifyAnchorLinkPayload(
      { tree: context.tree, translation: view && index ? { language: view.language, index } : undefined },
      payload,
    );
  } catch {
    // 当前内容无法证实的引用保留原链接和位置，供后续结合历史 revision 诊断。
    return { reason: "unresolved" };
  }
  return { payload, key: canonical([anchor, view ? [view.language, view.ranges] : null]) };
}

function fileCards(path: string, document: Markdown, context: Context) {
  const checked = new Map<string, ReturnType<typeof resolve>>();
  const cards = new Map<string, Card>();
  const diagnostics: Diagnostic[] = [];
  let valid = 0;
  for (const { excerpt, ...location } of document.links) {
    let result = checked.get(location.url);
    if (!result) {
      result = resolve(context, location.url);
      checked.set(location.url, result);
    }
    if ("reason" in result) {
      diagnostics.push({ ...location, reason: result.reason });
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

export async function* scanResultCards(root: string, context: Context, signal?: AbortSignal) {
  for await (const file of scanResultMarkdown(root, signal)) {
    yield file.status === "skipped" ? file : fileCards(file.path, file.document, context);
  }
}
