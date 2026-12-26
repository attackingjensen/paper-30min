import { useLayoutEffect, useRef, type ReactNode } from "react";

export function SelectionToolbar({
  range,
  onDismiss,
  children,
}: {
  range: Range;
  onDismiss: () => void;
  children: ReactNode;
}) {
  const toolbar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = toolbar.current!;
    const pane = element.closest("main")!;
    const align = () => {
      const rect = range.getBoundingClientRect();
      const { width, height } = element.getBoundingClientRect();
      const x = rect.left + (rect.width - width) / 2;
      const y = rect.bottom + height + 16 <= window.innerHeight ? rect.bottom + 8 : rect.top - height - 8;
      element.style.left = Math.max(8, Math.min(x, window.innerWidth - width - 8)) + "px";
      element.style.top = Math.max(8, Math.min(y, window.innerHeight - height - 8)) + "px";
    };
    const scroll = () => {
      const bounds = pane.getBoundingClientRect();
      const rect = range.getBoundingClientRect();
      if (
        rect.bottom <= bounds.top ||
        rect.top >= bounds.bottom ||
        rect.right <= bounds.left ||
        rect.left >= bounds.right
      )
        onDismiss();
      else align();
    };
    const leave = (event: Event) => {
      if (!element.contains(event.target as Node)) onDismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        window.getSelection()?.removeAllRanges();
        onDismiss();
      }
    };
    align();
    const resize = new ResizeObserver(align);
    resize.observe(element);
    resize.observe(pane);
    pane.addEventListener("scroll", scroll, true);
    window.addEventListener("blur", onDismiss);
    window.addEventListener("resize", align);
    document.addEventListener("focusin", leave);
    document.addEventListener("pointerdown", leave);
    document.addEventListener("keydown", escape);
    return () => {
      resize.disconnect();
      pane.removeEventListener("scroll", scroll, true);
      window.removeEventListener("blur", onDismiss);
      window.removeEventListener("resize", align);
      document.removeEventListener("focusin", leave);
      document.removeEventListener("pointerdown", leave);
      document.removeEventListener("keydown", escape);
    };
  }, [range, onDismiss]);
  return (
    <div
      className="reader-selection-toolbar"
      role="toolbar"
      aria-label="选区操作"
      ref={toolbar}
      onMouseDown={(event) => event.preventDefault()}
    >
      {children}
    </div>
  );
}
