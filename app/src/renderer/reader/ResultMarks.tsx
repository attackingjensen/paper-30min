import { useEffectEvent, useLayoutEffect, useState, type RefObject } from "react";
import {
  classifyTranslationSelection,
  type TranslationSelectionIndex,
} from "../../shared/reader/translation-selection";
import type { ResultCard } from "../../shared/results";
import type { TranslationLanguage } from "../../shared/translation/contracts";
import { Dialog } from "../ui/Dialog";
import { sentenceRanges } from "./ReaderAnnotations";
import { ReaderResults, type OpenResult, type ResultTarget } from "./ReaderResults";

type Hit = { card: ResultCard; range: Range };

function cardsAt(event: MouseEvent, marks: Map<string, Hit[]>) {
  const element = event.target;
  if (!(element instanceof Element) || element.closest("a, button, [data-stale-source]")) return [];
  const id = element.closest<HTMLElement>("[data-sentence-id]")?.dataset.sentenceId;
  const entries = id && marks.get(id);
  if (!entries) return [];
  const cards = new Set<ResultCard>();
  for (const { card, range } of entries) {
    for (const rect of range.getClientRects()) {
      if (
        event.clientX >= rect.left &&
        event.clientX < rect.right &&
        event.clientY >= rect.top &&
        event.clientY < rect.bottom
      ) {
        cards.add(card);
        break;
      }
    }
  }
  return [...cards];
}

export function useResultMarks({
  article,
  cards,
  target,
  language,
  index,
  onTarget,
}: {
  article: RefObject<HTMLElement | null>;
  cards?: ResultCard[];
  target?: ResultTarget;
  language: TranslationLanguage | null;
  index: TranslationSelectionIndex | null;
  onTarget: (target: ResultTarget, first?: Range) => void;
}) {
  const [hits, setHits] = useState<ResultCard[]>([]);
  const locate = useEffectEvent(onTarget);
  useLayoutEffect(() => {
    const root = article.current;
    if (!root || (!target && !cards?.length)) return;
    const sentences = new Map<string, HTMLElement>();
    for (const sentence of root.querySelectorAll<HTMLElement>("[data-sentence-id]"))
      sentences.set(sentence.dataset.sentenceId!, sentence);
    const marks = new Map<string, Hit[]>();
    const exact = new Highlight();
    const related = new Highlight();
    const selected = new Highlight();
    let first: Range | undefined;
    function mark(result: ResultCard | ResultTarget) {
      const { view, anchor } = result;
      const location = view ?? anchor;
      if (!("ranges" in location)) return;
      const precise = (view?.language ?? null) === language;
      if (
        view &&
        precise &&
        (!index || classifyTranslationSelection(index, view.translationRevision, view).status !== "active")
      )
        return;
      const highlight = result === target ? selected : precise ? exact : related;
      for (const slice of location.ranges) {
        const sentence = sentences.get(slice.sentenceId);
        if (!sentence) continue;
        for (const range of sentenceRanges(sentence, slice, precise)) {
          highlight.add(range);
          if (result === target) first ??= range;
          if ("occurrences" in result) {
            const hits = marks.get(slice.sentenceId) ?? [];
            hits.push({ card: result, range });
            marks.set(slice.sentenceId, hits);
          }
        }
      }
    }
    cards?.forEach(mark);
    if (target) mark(target);
    CSS.highlights.set("reader-result", exact);
    CSS.highlights.set("reader-result-related", related);
    CSS.highlights.set("reader-result-target", selected);
    if (target) locate(target, first);

    function click(event: MouseEvent) {
      if (!window.getSelection()?.isCollapsed) return;
      const cards = cardsAt(event, marks);
      if (cards.length) setHits(cards);
    }
    let hovered: HTMLElement | undefined;
    function clearHover() {
      if (!hovered) return;
      delete hovered.dataset.resultHover;
      hovered.removeAttribute("title");
      hovered = undefined;
    }
    function hover(event: MouseEvent) {
      const element = event.target;
      if (element !== hovered) clearHover();
      if (!(element instanceof HTMLElement)) return;
      const count = cardsAt(event, marks).length;
      if (count) {
        hovered = element;
        element.dataset.resultHover = "";
        element.title = `查看此处的关联成果（${count}）`;
      } else clearHover();
    }
    root.addEventListener("click", click);
    root.addEventListener("mousemove", hover);
    return () => {
      clearHover();
      root.removeEventListener("click", click);
      root.removeEventListener("mousemove", hover);
      CSS.highlights.delete("reader-result");
      CSS.highlights.delete("reader-result-related");
      CSS.highlights.delete("reader-result-target");
    };
  }, [article, cards, target, language, index]);
  return { hits, close: () => setHits([]) };
}

export function ResultDialog({
  hits,
  close,
  onLocate,
  onOpen,
}: {
  hits: ResultCard[];
  close: () => void;
  onLocate: (card: ResultCard) => void;
  onOpen: OpenResult;
}) {
  if (!hits.length) return null;
  return (
    <Dialog open title="此处的关联成果" onClose={close}>
      <div className="tw:px-5 tw:pt-4">
        <ReaderResults
          cards={hits}
          onLocate={(card) => {
            close();
            onLocate(card);
          }}
          onOpen={onOpen}
        />
      </div>
    </Dialog>
  );
}
