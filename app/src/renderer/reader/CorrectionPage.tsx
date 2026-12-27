import { useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ComponentProps, type RefObject } from "react";
import type { ReaderUnitContent } from "../../shared/reader/projection";
import { Button } from "../ui/Button";
import { CorrectionHost } from "./CorrectionHost";

function excerpt(unit: ReaderUnitContent) {
  let text = "";
  for (const sentence of unit.sentences) {
    for (const part of sentence.parts) {
      text += part.kind === "text" ? part.text : part.atom.text;
      if (text.length > 140) return text.slice(0, 140) + "…";
    }
  }
  return text;
}

export function CorrectionPage({
  units,
  focusRequest,
  ...editor
}: ComponentProps<typeof CorrectionHost> & { units: ReaderUnitContent[]; focusRequest: RefObject<boolean> }) {
  const { tree, unitId, drafts, baseRevision } = editor;
  const list = useRef<HTMLElement>(null);
  const count = useSyncExternalStore(drafts.subscribe, () => drafts.size);
  const choices = useMemo(() => units.map((unit) => ({ id: unit.unitId, text: excerpt(unit) })), [units]);
  useLayoutEffect(() => {
    const panel = list.current;
    const current = panel?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!panel || !current) return;
    if (focusRequest.current) {
      focusRequest.current = false;
      current.focus({ preventScroll: true });
    }
    const observer = new ResizeObserver(() => current.scrollIntoView({ block: "center" }));
    observer.observe(panel);
    return () => observer.disconnect();
  }, [unitId, focusRequest]);
  return (
    <div className="reader-editor-layout">
      <nav ref={list} aria-label="选择修正段落" className="reader-paragraphs">
        <div className="tw:shrink-0 tw:px-3 tw:py-3 tw:font-semibold">
          原文段落 · {choices.length}
          {count > 0 && <span className="tw:ml-2 tw:font-normal tw:text-accent-ink">{count} 份草稿</span>}
        </div>
        <div className="tw:min-h-0 tw:overflow-auto tw:overscroll-contain tw:px-3 tw:pb-3">
          {Array.from(drafts.targets())
            .filter((id) => !tree.units[id])
            .map((id) => (
              <Button key={id} aria-current={id === unitId} data-correction-unit={id} onClick={() => drafts.select(id)}>
                找回已删除段落的草稿 {id.slice(0, 8)}
              </Button>
            ))}
          {choices.map(({ id, text }, index) => (
            <button
              key={id}
              type="button"
              className="reader-paragraph"
              data-correction-unit={id}
              aria-current={id === unitId}
              onClick={() => drafts.select(id)}
            >
              <span className="tw:text-[12px] tw:tabular-nums tw:text-muted">
                {index + 1}
                {drafts.get(id) && <span className="tw:ml-2 tw:text-accent-ink">草稿</span>}
              </span>
              <span className="tw:line-clamp-2">{text || "空段落"}</span>
            </button>
          ))}
        </div>
      </nav>
      <div key={`${baseRevision}:${unitId}`} className="tw:min-w-0 tw:overflow-auto tw:px-4 tw:pt-2 tw:pb-4">
        <CorrectionHost {...editor} />
      </div>
    </div>
  );
}
