import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown, ExternalLink, FileText, MoreHorizontal, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { WorkspaceTab } from "./workspace";
import { IconButton } from "./ui/Button";
import { isDirty, type MarkdownDraft } from "./useMarkdownDocuments";

function DocumentMenu({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Menu.Root>
      <Menu.Trigger render={<IconButton label={label}>{icon}</IconButton>} />
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="tw:z-10">
          <Menu.Popup aria-label={label} className="choice-menu document-menu">
            {children}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function DocumentActions({
  onExternal,
  onClose,
  children,
}: {
  onExternal?: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <DocumentMenu label="更多操作" icon={<MoreHorizontal />}>
      {children}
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
  focused: boolean;
  drafts: ReadonlyMap<string, MarkdownDraft>;
  onOpen: (tab: WorkspaceTab) => void;
  onClose: (key: string) => void;
}

export function DocumentTabs({ tabs, active, focused, drafts, onOpen, onClose }: DocumentTabsProps) {
  const list = useRef<HTMLDivElement>(null);
  const previousCount = useRef(tabs.length);
  const [overflow, setOverflow] = useState(false);

  useLayoutEffect(() => {
    const strip = list.current!;
    const selected = strip.querySelector<HTMLButtonElement>('[aria-selected="true"]');
    if (focused && tabs.length < previousCount.current) (selected ?? strip).focus({ preventScroll: true });
    previousCount.current = tabs.length;
    const reveal = () => {
      setOverflow(strip.scrollWidth > strip.parentElement!.clientWidth);
      selected?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(strip);
    reveal();
    return () => observer.disconnect();
  }, [active, tabs.length, focused]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "Delete") {
      event.preventDefault();
      onClose(tabs[index].key);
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
            <div className="file-tab" key={tab.key}>
              <button
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                title={tab.path ?? tab.title}
                onClick={() => onOpen(tab)}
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
      {overflow && (
        <DocumentMenu label="所有页签" icon={<ChevronDown />}>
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
    </nav>
  );
}
