import { useEffectEvent, useLayoutEffect, useState, type RefObject } from "react";
import {
  classifyTranslationSelection,
  type TranslationSelectionIndex,
} from "../../shared/reader/translation-selection";
import type { ResultCard } from "../../shared/results";
import type { TranslationLanguage } from "../../shared/translation/contracts";
import { Dialog } from "../ui/Dialog";
import { sentenceRanges } from "./ReaderAnnotations";
import type { ReadingPositionAnchor } from "../../shared/reader/position";
import { ReaderResults, type OpenResult } from "./ReaderResults";
import { registerHighlights } from "./highlights";

export type ResultTarget = Pick<ResultCard, "anchor" | "view"> & { revisionId: string };

export const positionAnchorSelector = (anchor: ReadingPositionAnchor): string => {
  switch (anchor.kind) {
    case "section":
      return `[data-section-id="${anchor.sectionId}"]`;
    case "unit":
      return `[data-unit-id="${anchor.unitId}"]`;
    case "sentence":
      return `[data-sentence-id="${anchor.sentenceId}"]`;
    case "atom":
      return `[data-atom-id="${anchor.atomId}"]`;
    case "block":
      return `[data-block-id="${anchor.blockId}"]`;
  }
};

function cardsAt(event: MouseEvent, marks: Map<AbstractRange, ResultCard>) {
  if (!(event.target instanceof Element) || event.target.closest("a, button, [data-stale-source]")) return [];
  const cards = new Set<ResultCard>();
  for (const hit of CSS.highlights.highlightsFromPoint(event.clientX, event.clientY)) {
    for (const range of hit.ranges) {
      const card = marks.get(range);
      if (card) cards.add(card);
    }
  }
  return [...cards];
}

function* resultRanges(
  root: HTMLElement,
  sentences: Map<string, HTMLElement>,
  { anchor, view }: ResultTarget | ResultCard,
  precise: boolean,
) {
  const location = view ?? anchor;
  if ("ranges" in location) {
    for (const slice of location.ranges) {
      const sentence = sentences.get(slice.sentenceId);
      if (sentence) yield* sentenceRanges(sentence, precise ? slice : undefined);
    }
    return;
  }
  const node = root.querySelector<HTMLElement>(positionAnchorSelector(location));
  if (!node) return;
  const sentence = node.closest<HTMLElement>("[data-sentence-id]");
  if (sentence && (location.kind !== "atom" || !precise)) {
    yield* sentenceRanges(sentence);
    return;
  }
  const children = node.querySelectorAll<HTMLElement>("[data-sentence-id]");
  if (children.length) {
    for (const child of children) yield* sentenceRanges(child);
    return;
  }
  const range = new Range();
  range.selectNodeContents(node);
  yield range;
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
    const marks = new Map<AbstractRange, ResultCard>();
    const exact: Range[] = [];
    const related: Range[] = [];
    const selected: Range[] = [];
    let first: Range | undefined;
    const mark = (result: ResultCard | ResultTarget) => {
      const { view } = result;
      const precise = (view?.language ?? null) === language;
      if (
        view &&
        precise &&
        (!index || classifyTranslationSelection(index, view.translationRevision, view).status !== "active")
      )
        return;
      const highlight = result === target ? selected : precise ? exact : related;
      for (const range of resultRanges(root, sentences, result, precise)) {
        highlight.push(range);
        if (result === target) first ??= range;
        if ("occurrences" in result) marks.set(range, result);
      }
    };
    cards?.forEach(mark);
    if (target) mark(target);
    const unmark = registerHighlights({
      "reader-result": exact,
      "reader-result-related": related,
      "reader-result-target": selected,
    });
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
      unmark();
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
          onOpen={(card, location, position) => {
            close();
            onOpen(card, location, position);
          }}
        />
      </div>
    </Dialog>
  );
}
