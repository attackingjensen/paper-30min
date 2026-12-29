import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { Side, TabPlacement, WorkspaceTab } from "./workspace";

interface Drop {
  to: TabPlacement;
  marker?: CSSProperties;
}

interface DragStart {
  key: string;
  id: number;
  x: number;
  y: number;
  frame: number;
  scroll: Map<HTMLElement, number>;
}

function restoreDrag(start: RefObject<DragStart | null>) {
  if (!start.current) return;
  cancelAnimationFrame(start.current.frame);
  for (const [strip, left] of start.current.scroll) strip.scrollLeft = left;
  start.current = null;
}

function dropAt(button: HTMLButtonElement, hit: Element | null, x: number, canSplit: boolean): Drop | null {
  const pane = hit?.closest(".document-pane");
  if (!pane || !hit) return null;
  const same = pane.contains(button);
  if (hit.closest(".tabs")) {
    const strip = pane.querySelector<HTMLElement>('[role="tablist"]')!;
    const bounds = strip.getBoundingClientRect();
    const tabs = [...strip.children];
    const index = tabs.findIndex((tab) => {
      const rect = tab.getBoundingClientRect();
      return x < rect.left + rect.width / 2;
    });
    const gap = index < 0 ? tabs.length : index;
    const source = tabs.indexOf(button.parentElement!);
    const target = same && gap > source ? gap - 1 : gap;
    if (same && target === source) return null;
    const edge = tabs[gap]?.getBoundingClientRect().left ?? tabs.at(-1)!.getBoundingClientRect().right;
    return {
      to: { kind: same ? "reorder" : "across", index: target },
      marker: {
        top: bounds.top,
        height: bounds.height,
        left: Math.max(bounds.left, Math.min(edge - 2, bounds.right - 3)),
        width: 3,
      },
    };
  }
  const { top, left, width, height } = pane.getBoundingClientRect();
  if (!same) return { to: { kind: "across" }, marker: { top, left, width, height } };
  if (!canSplit) return null;
  if (x < left + width / 4) return { to: { kind: "split", side: "left" } };
  if (x >= left + (width * 3) / 4) return { to: { kind: "split", side: "right" } };
  return null;
}

export function useTabDrag(
  tabs: WorkspaceTab[],
  otherSide: Side | undefined,
  onMove: (key: string, to: TabPlacement) => void,
) {
  const canSplit = !otherSide && tabs.length > 1;
  const start = useRef<DragStart | null>(null);
  const moved = useRef(false);
  const [drag, setDrag] = useState<{ key: string; drop: Drop | null } | null>(null);
  const dragging = !!drag;

  function cancel() {
    if (!start.current) return;
    restoreDrag(start);
    setDrag(null);
  }
  useLayoutEffect(() => () => restoreDrag(start), []);
  useLayoutEffect(() => {
    const source = start.current;
    if (source && !tabs.some((tab) => tab.key === source.key)) cancel();
  }, [tabs]);
  useEffect(() => {
    if (!dragging) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }
    };
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", cancel);
    };
  }, [dragging]);

  function bind(key: string, open: () => void): ButtonHTMLAttributes<HTMLButtonElement> {
    return {
      onPointerDown(event) {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        start.current = { key, id: event.pointerId, x: event.clientX, y: event.clientY, frame: 0, scroll: new Map() };
        moved.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event) {
        const from = start.current;
        if (!from || from.id !== event.pointerId) return;
        if (!moved.current && Math.hypot(event.clientX - from.x, event.clientY - from.y) < 5) return;
        moved.current = true;
        const { clientX: x, clientY: y, currentTarget: button } = event;
        const preview = () => {
          const hit = document.elementFromPoint(x, y);
          const strip = hit?.closest<HTMLElement>(".file-tabs");
          if (strip && strip.scrollWidth > strip.clientWidth) {
            const { left, right } = strip.getBoundingClientRect();
            const before = strip.scrollLeft;
            if (!from.scroll.has(strip)) from.scroll.set(strip, before);
            if (x < left + 18) strip.scrollLeft -= 8;
            else if (x > right - 18) strip.scrollLeft += 8;
            if (before !== strip.scrollLeft) from.frame = requestAnimationFrame(preview);
          }
          setDrag({ key, drop: dropAt(button, hit, x, canSplit) });
        };
        cancelAnimationFrame(from.frame);
        preview();
      },
      onPointerUp(event) {
        if (start.current?.id !== event.pointerId) return;
        const { clientX: x, clientY: y, currentTarget: button } = event;
        const drop = moved.current && dropAt(button, document.elementFromPoint(x, y), x, canSplit);
        cancel();
        if (drop) onMove(key, drop.to);
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onClick(event) {
        if (event.detail && moved.current) return;
        event.currentTarget.focus({ preventScroll: true });
        open();
      },
    };
  }

  const split = drag?.drop?.to.kind === "split" ? drag.drop.to.side : undefined;
  const marker = drag?.drop?.marker;
  const across = drag?.drop?.to.kind === "across" && drag.drop.to.index === undefined;
  return {
    key: drag?.key,
    bind,
    preview: drag && (
      <>
        {canSplit && (
          <div className="tab-split-zones">
            <div data-active={split === "left"}>
              <span>向左分栏</span>
            </div>
            <div data-active={split === "right"}>
              <span>向右分栏</span>
            </div>
          </div>
        )}
        {marker &&
          createPortal(<div className={across ? "tab-destination" : "tab-insertion"} style={marker} />, document.body)}
      </>
    ),
  };
}
