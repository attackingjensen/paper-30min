import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown, ListTree } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { ReaderProjection } from "../../shared/reader/projection";
import type { TranslationProjection } from "../../shared/translation/contracts";

export function ReaderNavigation({
  articleRef,
  projection,
  translation,
  jumpTo,
}: {
  articleRef: RefObject<HTMLElement | null>;
  projection: ReaderProjection;
  translation: TranslationProjection | null;
  jumpTo: (selector: string) => HTMLElement | undefined;
}) {
  const destination = useRef<HTMLElement | undefined>(undefined);
  const sections = useMemo(() => {
    const titles = new Map(
      translation?.sections?.filter((item) => item.status !== "gap").map((item) => [item.sectionId, item.content]),
    );
    return [
      { id: "", title: "文首", depth: 1 },
      ...projection.items.flatMap((item) =>
        item.kind === "section" && item.title
          ? [{ id: item.sectionId, title: titles.get(item.sectionId) ?? item.title, depth: item.depth }]
          : [],
      ),
    ];
  }, [projection, translation]);
  const [current, setCurrent] = useState(0);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const article = articleRef.current;
    const container = article?.parentElement;
    if (!article || !container) return;
    const headings = article.querySelectorAll<HTMLElement>("[data-section-id]");
    const toolbar = container.querySelector(".toolbar");
    const update = () => {
      const top = (toolbar?.getBoundingClientRect().bottom ?? container.getBoundingClientRect().top) + 16;
      let start = 0;
      let end = headings.length;
      while (start < end) {
        const mid = (start + end) >> 1;
        if (headings[mid].getBoundingClientRect().top <= top) start = mid + 1;
        else end = mid;
      }
      const max = container.scrollHeight - container.clientHeight;
      const atEnd = max > 0 && container.scrollTop >= max - 1;
      setCurrent(atEnd ? headings.length : start);
      setProgress(max <= 0 || atEnd ? 100 : Math.min(99, Math.round((container.scrollTop / max) * 100)));
    };
    const observer = new ResizeObserver(update);
    observer.observe(article);
    observer.observe(container);
    container.addEventListener("scroll", update);
    update();
    return () => {
      observer.disconnect();
      container.removeEventListener("scroll", update);
    };
  }, [articleRef, projection]);

  return (
    <nav aria-label="正文导航" className="tw:flex tw:min-w-0 tw:flex-1 tw:items-center tw:gap-2">
      <Menu.Root
        onOpenChange={(open) => {
          if (open) destination.current = undefined;
        }}
      >
        <Menu.Trigger
          aria-label="目录"
          title={sections[current]?.title}
          className="tw:flex tw:min-w-0 tw:items-center tw:gap-1 tw:rounded-control tw:px-1 tw:py-1 tw:text-text-secondary"
        >
          <ListTree aria-hidden />
          <span>{sections[current]?.title}</span>
          <ChevronDown aria-hidden className="tw:size-3" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="tw:z-10" align="start" sideOffset={4} collisionPadding={8}>
            <Menu.Popup
              aria-label="目录"
              className="choice-menu document-menu"
              finalFocus={() => destination.current ?? true}
            >
              {sections.map(({ id, title, depth }, index) => (
                <Menu.Item
                  key={id}
                  className="choice-row"
                  aria-current={index === current ? "location" : undefined}
                  style={{ paddingInlineStart: 8 + Math.min(5, depth - 1) * 12 }}
                  onClick={() => {
                    destination.current = jumpTo(id ? `[data-section-id="${id}"]` : "[data-paper-title]");
                  }}
                >
                  {title}
                  {index === current && <Check aria-hidden />}
                </Menu.Item>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <span
        role="progressbar"
        aria-label="阅读进度"
        aria-valuenow={progress}
        className="tw:shrink-0 tw:tabular-nums tw:text-muted"
      >
        {progress}%
      </span>
    </nav>
  );
}
