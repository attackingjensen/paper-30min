import { Menu } from "@base-ui/react/menu";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Columns2,
  ExternalLink,
  FileText,
  MoreHorizontal,
  X,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Side, TabPlacement, WorkspaceTab } from "./workspace";
import { useTabDrag } from "./useTabDrag";
import { IconButton } from "./ui/Button";
import { isDirty, type MarkdownDraft } from "./useMarkdownDocuments";

function DocumentMenu({
  label,
  icon,
  children,
  onBeforeOpen,
}: {
  label: string;
  icon: ReactNode;
  children: ReactNode;
  onBeforeOpen?: () => void;
}) {
  const [returnFocus, setReturnFocus] = useState(true);
  return (
    <Menu.Root
      onOpenChange={(open, { reason, trigger }) => {
        // 等菜单动画结束再归还焦点，会从已打开的新窗格抢回焦点。
        const selected = !open && reason === "item-press" && trigger instanceof HTMLElement;
        setReturnFocus(!selected);
        if (selected) trigger.focus({ preventScroll: true });
      }}
    >
      <Menu.Trigger
        onPointerDownCapture={onBeforeOpen}
        onKeyDownCapture={onBeforeOpen}
        render={<IconButton label={label}>{icon}</IconButton>}
      />
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="tw:z-10">
          <Menu.Popup aria-label={label} className="choice-menu document-menu" finalFocus={returnFocus}>
            {children}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function DocumentActions({
  onBeforeOpen,
  onExternal,
  onNewView,
  onClose,
  children,
}: {
  onBeforeOpen?: () => void;
  onExternal?: () => void;
  onNewView?: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <DocumentMenu label="更多操作" icon={<MoreHorizontal />} onBeforeOpen={onBeforeOpen}>
      {children}
      {onNewView && (
        <Menu.Item className="choice-row" onClick={onNewView}>
          <Columns2 /> 在新视图中打开
        </Menu.Item>
      )}
      {onExternal && (
        <Menu.Item className="choice-row" onClick={onExternal}>
          <ExternalLink /> 在外部应用中打开
        </Menu.Item>
      )}
      <Menu.Item className="choice-row" onClick={onClose}>
        <X /> 关闭当前页签
      </Menu.Item>
    </DocumentMenu>
  );
}

interface DocumentTabsProps {
  tabs: WorkspaceTab[];
  active: string;
  otherSide?: Side;
  focusRequest?: number;
  drafts: ReadonlyMap<string, MarkdownDraft>;
  onOpen: (tab: WorkspaceTab) => void;
  onMove: (key: string, to: TabPlacement) => void;
  onClose: (key: string) => void;
}

function placements(index: number, count: number, otherSide?: Side) {
  const options: { label: string; side: Side; to: TabPlacement }[] = [];
  if (index > 0) options.push({ label: "向左移动一位", side: "left", to: { kind: "reorder", index: index - 1 } });
  if (index < count - 1)
    options.push({ label: "向右移动一位", side: "right", to: { kind: "reorder", index: index + 1 } });
  if (otherSide) {
    options.push({
      label: otherSide === "left" ? "移到左侧窗格" : "移到右侧窗格",
      side: otherSide,
      to: { kind: "across" },
    });
  } else if (count > 1) {
    options.push(
      { label: "向左分栏", side: "left", to: { kind: "split", side: "left" } },
      { label: "向右分栏", side: "right", to: { kind: "split", side: "right" } },
    );
  }
  return options;
}

export function DocumentTabs({
  tabs,
  active,
  otherSide,
  focusRequest,
  drafts,
  onOpen,
  onMove,
  onClose,
}: DocumentTabsProps) {
  const list = useRef<HTMLDivElement>(null);
  const activeIndex = tabs.findIndex((tab) => tab.key === active);
  const options = placements(activeIndex, tabs.length, otherSide);
  const drag = useTabDrag(tabs, otherSide, onMove);

  useLayoutEffect(() => {
    const strip = list.current!;
    const selected = strip.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    if (focusRequest !== undefined) (selected ?? strip).focus({ preventScroll: true });
    const reveal = () => {
      selected?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    reveal();
    return () => observer.disconnect();
  }, [active, activeIndex, tabs.length, focusRequest]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "Delete") {
      event.preventDefault();
      onClose(tabs[index].key);
      return;
    }
    if (event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      const side = event.key === "ArrowLeft" ? "left" : "right";
      const kind = event.ctrlKey ? (otherSide ? "across" : "split") : "reorder";
      const option = placements(index, tabs.length, otherSide).find(
        (option) => option.side === side && option.to.kind === kind,
      );
      if (option) onMove(tabs[index].key, option.to);
      return;
    }
    const target = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    list.current!.querySelectorAll<HTMLButtonElement>('[role="tab"]')[target].focus({ preventScroll: true });
    onOpen(tabs[target]);
  }

  return (
    <nav className="tabs" aria-label="文档标签">
      <div ref={list} className="file-tabs" role="tablist" aria-label="已打开的文档" tabIndex={-1}>
        {tabs.map((tab, index) => {
          const draft = tab.path && drafts.get(tab.path);
          const selected = active === tab.key;
          return (
            <div className="file-tab" key={tab.key} data-dragging={drag.key === tab.key || undefined}>
              <button
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                title={tab.path ?? tab.title}
                {...drag.bind(tab.key, () => onOpen(tab))}
                onKeyDown={(event) => navigate(event, index)}
              >
                <FileText />
                <span>{tab.title}</span>
                {draft && isDirty(draft) && "•"}
              </button>
              <IconButton
                label={`关闭 ${tab.title}`}
                tabIndex={selected ? 0 : -1}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onClose(tab.key)}
              >
                <X />
              </IconButton>
            </div>
          );
        })}
      </div>
      {options.length > 0 && (
        <DocumentMenu label="所有页签" icon={<ChevronDown />}>
          {options.map(({ label, side, to }) => (
            <Menu.Item
              className="choice-row"
              key={label}
              aria-label={label}
              aria-keyshortcuts={`${to.kind === "reorder" ? "" : "Control+"}Shift+${side === "left" ? "ArrowLeft" : "ArrowRight"}`}
              onClick={() => onMove(active, to)}
            >
              {to.kind === "split" ? <Columns2 /> : side === "left" ? <ArrowLeft /> : <ArrowRight />}
              {label}
              <kbd aria-hidden="true" className="tw:ml-auto tw:text-muted">
                {to.kind !== "reorder" && "Ctrl+"}Shift+{side === "left" ? "←" : "→"}
              </kbd>
            </Menu.Item>
          ))}
          <Menu.Separator className="tw:my-1 tw:h-px tw:bg-border" />
          {tabs.map((tab) => (
            <Menu.Item
              className="choice-row"
              key={tab.key}
              title={tab.path}
              aria-current={tab.key === active ? "page" : undefined}
              onClick={() => onOpen(tab)}
            >
              <FileText />
              <span>{tab.title}</span>
              {tab.key === active && <Check />}
            </Menu.Item>
          ))}
        </DocumentMenu>
      )}
      {drag.preview}
    </nav>
  );
}
