import { useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ComponentProps, type RefObject } from "react";
import { correctionTargets } from "./correction-draft";
import { Button } from "../ui/Button";
import { CorrectionHost } from "./CorrectionHost";

export function CorrectionPage({
  focusRequest,
  ...editor
}: Omit<ComponentProps<typeof CorrectionHost>, "targets"> & { focusRequest: RefObject<boolean> }) {
  const { tree, targetId, drafts, baseRevision } = editor;
  const list = useRef<HTMLElement>(null);
  const count = useSyncExternalStore(drafts.subscribe, () => drafts.size);
  const targets = useMemo(() => correctionTargets(tree), [tree]);
  const ids = useMemo(() => new Set(targets.map((target) => target.id)), [targets]);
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
  }, [targetId, focusRequest]);
  return (
    <div className="reader-editor-layout">
      <nav ref={list} aria-label="选择修正段落" className="reader-paragraphs">
        <div className="tw:shrink-0 tw:px-3 tw:py-3 tw:font-semibold">
          原文内容 · {targets.length}
          {count > 0 && <span className="tw:ml-2 tw:font-normal tw:text-accent-ink">{count} 份草稿</span>}
        </div>
        <div className="tw:min-h-0 tw:overflow-auto tw:overscroll-contain tw:px-3 tw:pb-3">
          {Array.from(drafts.targets())
            .filter((id) => !ids.has(id))
            .map((id) => (
              <Button
                key={id}
                aria-current={id === targetId}
                data-correction-unit={id}
                onClick={() => drafts.select(id)}
              >
                找回已删除{drafts.get(id)?.operation?.type === "figure-asset" ? "图片" : "段落"}的草稿 {id.slice(0, 8)}
              </Button>
            ))}
          {targets.map(({ id, text, label, kind }) => (
            <button
              key={id}
              type="button"
              className="reader-paragraph"
              data-correction-unit={kind === "unit" ? id : undefined}
              data-correction-figure={kind === "figure" ? id : undefined}
              aria-current={id === targetId}
              onClick={() => drafts.select(id)}
            >
              <span className="tw:text-[12px] tw:tabular-nums tw:text-muted">
                {label}
                {drafts.get(id) && <span className="tw:ml-2 tw:text-accent-ink">草稿</span>}
              </span>
              <span className="tw:line-clamp-2">{text}</span>
            </button>
          ))}
        </div>
      </nav>
      <div key={`${baseRevision}:${targetId}`} className="tw:min-w-0 tw:overflow-auto tw:px-4 tw:pt-2 tw:pb-4">
        <CorrectionHost {...editor} targets={targets} />
      </div>
    </div>
  );
}
