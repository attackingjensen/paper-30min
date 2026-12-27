import { useLayoutEffect, useMemo, type RefObject } from "react";
import type { TextAnnotation } from "../../shared/annotations/records";
import type { ReaderSelection } from "../../shared/reader/reader-selection";
import {
  classifyTranslationSelection,
  type TranslationSelectionIndex,
} from "../../shared/reader/translation-selection";
import type { TranslationLanguage } from "../../shared/translation/contracts";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { EmptyState, InlineMessage } from "../ui/Feedback";

const reason = {
  "source-changed": "原文已变化",
  "translation-changed": "译文已变化",
  removed: "原位置已删除",
};

export function selectionExcerpt({ view, originalAnchors }: ReaderSelection) {
  return view.kind === "translation"
    ? view.quote.text
    : originalAnchors.flatMap((anchor) => (anchor.kind === "range" ? [anchor.quote.text] : [])).join("\n");
}

type Slice = Extract<ReaderSelection["view"], { kind: "translation" }>["ranges"][number];

function annotationTarget(
  record: TextAnnotation,
  revisionId: string,
  language: TranslationLanguage | null,
  index: TranslationSelectionIndex | null,
) {
  const { selection, staleReason } = record;
  const { view, originalAnchors } = selection;
  if (staleReason) return { message: reason[staleReason] };
  if (selection.baseRevision !== revisionId) return { message: reason["source-changed"] };
  if (view.kind === "translation" && view.language === language) {
    if (!index) return { message: "等待译文" };
    if (classifyTranslationSelection(index, view.translationRevision, view).status !== "active")
      return { message: reason["translation-changed"] };
  }
  const slices =
    view.kind === "translation" ? view.ranges : originalAnchors.flatMap((a) => (a.kind === "range" ? a.ranges : []));
  const exact = view.kind === "source" ? !language : view.language === language;
  return { slices, exact, message: exact ? "" : "当前语言标记整句" };
}

export function* sentenceRanges(sentence: HTMLElement, slice?: Slice) {
  for (const part of sentence.querySelectorAll<HTMLElement>(":scope > [data-start]")) {
    const start = Number(part.dataset.start);
    const end = Number(part.dataset.end);
    if (slice && (slice.end <= start || slice.start >= end)) continue;
    const range = new Range();
    if (slice && part.firstChild instanceof Text && !part.hasAttribute("data-atom-id")) {
      range.setStart(part.firstChild, Math.max(0, slice.start - start));
      range.setEnd(part.firstChild, Math.min(end, slice.end) - start);
    } else range.selectNodeContents(part);
    yield range;
  }
}

export function ReaderAnnotations({
  article,
  records,
  revisionId,
  language,
  index,
  open,
  busy,
  error,
  onClose,
  onLocate,
  onEdit,
  onDelete,
}: {
  article: RefObject<HTMLElement | null>;
  records: TextAnnotation[];
  revisionId: string;
  language: TranslationLanguage | null;
  index: TranslationSelectionIndex | null;
  open: boolean;
  busy: boolean;
  error: string;
  onClose: () => void;
  onLocate: (selector: string) => void;
  onEdit: (record: TextAnnotation) => void;
  onDelete: (record: TextAnnotation) => void;
}) {
  const entries = useMemo(
    () =>
      records.map((record) => ({
        record,
        ...annotationTarget(record, revisionId, language, index),
      })),
    [records, revisionId, language, index],
  );
  useLayoutEffect(() => {
    const root = article.current;
    if (!root || !entries.length) return;
    const exact = new Highlight();
    const related = new Highlight();
    for (const entry of entries) {
      for (const slice of entry.slices ?? []) {
        const sentence = root.querySelector<HTMLElement>(`[data-sentence-id="${slice.sentenceId}"]`);
        if (!sentence) continue;
        for (const range of sentenceRanges(sentence, entry.exact ? slice : undefined))
          (entry.exact ? exact : related).add(range);
      }
    }
    CSS.highlights.set("reader-annotation", exact);
    CSS.highlights.set("reader-related", related);
    return () => {
      CSS.highlights.delete("reader-annotation");
      CSS.highlights.delete("reader-related");
    };
  }, [article, entries]);
  if (!open) return null;
  return (
    <Dialog open title="高亮与批注" onClose={onClose} allowDismiss={!busy}>
      <section aria-label="高亮与批注" className="reader-annotations">
        {error && <InlineMessage variant="error">{error}</InlineMessage>}
        {entries.length === 0 && <EmptyState>暂无高亮或批注。</EmptyState>}
        {entries.map(({ record, message, slices }) => (
          <div key={record.id} className="reader-annotation">
            <p className="tw:text-muted">
              {record.kind === "note" ? "批注" : "高亮"} ·{" "}
              {record.selection.view.kind === "translation" ? "译文" : "原文"}
              {message && ` · ${message}`}
            </p>
            <blockquote>{selectionExcerpt(record.selection)}</blockquote>
            {record.comment && <p className="tw:whitespace-pre-wrap">{record.comment}</p>}
            <div className="tw:flex tw:flex-wrap tw:gap-1">
              {slices?.length ? (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    onClose();
                    requestAnimationFrame(() => onLocate(`[data-sentence-id="${slices[0].sentenceId}"]`));
                  }}
                >
                  定位正文
                </Button>
              ) : null}
              <Button variant="ghost" disabled={busy} onClick={() => onEdit(record)}>
                编辑批注
              </Button>
              <Button variant="danger" disabled={busy} onClick={() => onDelete(record)}>
                删除此记录
              </Button>
            </div>
          </div>
        ))}
      </section>
    </Dialog>
  );
}
