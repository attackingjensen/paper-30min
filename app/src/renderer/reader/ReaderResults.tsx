import { useEffect, useId, useState, useMemo } from "react";
import type { ReaderProjection } from "../../shared/reader/projection";
import type { ReadingPositionAnchor } from "../../shared/reader/position";
import {
  resultIssues,
  type ResultCard,
  type ResultLocation,
  type ResultOpenPosition,
  type ResultScan,
} from "../../shared/results";
import type { ResultDrafts } from "../useMarkdownDocuments";
import { Button } from "../ui/Button";
import { InlineMessage } from "../ui/Feedback";

export type OpenResult = (card: ResultCard, location: ResultLocation, position?: ResultOpenPosition) => void;

export function resultAnchor({ anchor, view }: Pick<ResultCard, "anchor" | "view">): ReadingPositionAnchor {
  const location = view ?? anchor;
  if (!("ranges" in location)) return location;
  const { unitId, sentenceId } = location.ranges[0];
  return { kind: "sentence", unitId, sentenceId };
}

function groupCards(projection: ReaderProjection, cards: ResultCard[]) {
  const groups = new Map<string, ResultCard[]>();
  if (!cards.length) return groups;
  const blocks = new Map<string, string>();
  for (const item of projection.items) {
    if (item.kind === "unit") blocks.set(item.unitId, item.blockId);
    if ((item.kind === "figure" || item.kind === "table") && item.captionUnitId)
      blocks.set(item.captionUnitId, item.blockId);
    if (item.kind === "table") for (const id of Object.keys(item.cells)) blocks.set(id, item.blockId);
  }
  for (const card of cards) {
    const anchor = resultAnchor(card);
    const id =
      anchor.kind === "section"
        ? anchor.sectionId
        : anchor.kind === "block"
          ? anchor.blockId
          : blocks.get(anchor.unitId);
    if (!id) continue;
    const group = groups.get(id) ?? [];
    group.push(card);
    groups.set(id, group);
  }
  return groups;
}

export function useReaderResults(
  root: string,
  reader: { revisionId: string; projection: ReaderProjection } | null,
  drafts: ResultDrafts,
  epoch: number,
) {
  const viewId = useId();
  const [snapshot, setSnapshot] = useState<{ reader: typeof reader; scan?: ResultScan; error?: string } | null>(null);
  const scan = snapshot?.reader === reader ? snapshot.scan : undefined;
  const error = snapshot?.reader === reader ? (snapshot.error ?? "") : "";
  useEffect(() => {
    if (!reader) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void window.desktop.query({ type: "coreResultCards", root, revisionId: reader.revisionId, viewId, drafts }).then(
        (result) => {
          if (!active) return;
          setSnapshot({ reader, scan: result });
        },
        (reason: Error) => {
          if (!active) return;
          const error = reason.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
          setSnapshot({ reader, error });
        },
      );
    }, 120);
    return () => {
      window.clearTimeout(timer);
      active = false;
    };
  }, [root, reader, viewId, drafts, epoch]);
  const groups = useMemo(
    () => (reader && scan ? groupCards(reader.projection, scan.cards) : new Map<string, ResultCard[]>()),
    [reader, scan],
  );
  return { groups, cards: scan?.cards, issues: scan?.issues ?? [], error };
}

export function ResultIssues({ issues, error }: Pick<ReturnType<typeof useReaderResults>, "issues" | "error">) {
  if (error) return <InlineMessage variant="warning">无法读取成果回链。{error}</InlineMessage>;
  if (!issues.length) return null;
  return (
    <details className="tw:my-3 tw:text-control tw:text-warning">
      <summary className="tw:cursor-pointer">无法定位的成果引用（{issues.length}）</summary>
      {issues.map(({ path, line, reason, excerpt }, index) => (
        <p key={index}>
          {path}
          {line ? ` 第 ${line} 行` : ""} · {resultIssues[reason]} {excerpt}
        </p>
      ))}
    </details>
  );
}

const kinds = { note: "笔记", explanation: "精解", memory: "记忆", markdown: "Markdown" };

export function ReaderResults({
  cards,
  onLocate,
  onOpen,
}: {
  cards: ResultCard[];
  onLocate: (card: ResultCard) => void;
  onOpen: OpenResult;
}) {
  return (
    <aside
      className="tw:mb-3 tw:grid tw:min-w-0 tw:content-start tw:gap-2 tw:text-control tw:leading-relaxed tw:select-none tw:@min-[680px]:col-start-2"
      aria-label="关联成果"
    >
      {cards.map((card) => (
        <div
          key={card.path + card.occurrences[0].offset}
          className="tw:rounded-control tw:border tw:border-solid tw:border-border tw:bg-surface-subtle tw:p-2"
        >
          <button
            type="button"
            className="tw:grid tw:w-full tw:cursor-pointer tw:gap-1 tw:border-0 tw:bg-transparent tw:p-0 tw:text-left tw:text-control tw:text-text tw:wrap-anywhere tw:hover:text-accent-ink"
            onClick={() => onLocate(card)}
          >
            <strong>{card.title}</strong>
            <span className="tw:text-muted">
              {kinds[card.kind]} · {card.view ? (card.view.language === "zh" ? "中文译文" : "英文译文") : "原文"} ·{" "}
              {card.path}
            </span>
            <span>{card.excerpt}</span>
          </button>
          <div className="tw:mt-2 tw:flex tw:flex-wrap tw:gap-1">
            {card.occurrences.map((location) => {
              const label = card.occurrences.length > 1 ? ` ${location.ordinal}/${card.occurrences.length}` : "";
              return (
                <div
                  key={location.offset}
                  role="group"
                  aria-label={`打开引用${label}`}
                  className="tw:flex tw:flex-wrap tw:gap-1"
                >
                  <Button onClick={() => onOpen(card, location)}>打开成果{label}</Button>
                  <Button onClick={() => onOpen(card, location, "current")}>当前栏打开{label}</Button>
                  <Button onClick={() => onOpen(card, location, "side")}>侧栏打开{label}</Button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </aside>
  );
}
