import { File, FileText, FolderOpen, PanelLeftClose, PanelRightClose } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { DocumentTabs } from "./DocumentTabs";
import { Button, IconButton } from "./ui/Button";
import type { MarkdownDraft } from "./useMarkdownDocuments";
import { activeTab, type Pane, type Side, type TabPlacement, type WorkspaceTab } from "./workspace";

export function DocumentPane({
  pane,
  label,
  otherSide,
  focused,
  focusRequest,
  tabFocus,
  drafts,
  onFocus,
  onSelect,
  onMove,
  onClose,
  actions,
  recovery,
  pending,
  children,
}: {
  pane: Pane;
  label: string;
  otherSide?: Side;
  focused: boolean;
  focusRequest?: number;
  tabFocus?: number;
  drafts: ReadonlyMap<string, MarkdownDraft>;
  onFocus: () => void;
  onSelect: (tab: WorkspaceTab) => void;
  onMove: (key: string, to: TabPlacement) => void;
  onClose: (key: string) => void;
  actions: ReactNode;
  recovery?: ReactNode;
  pending?: { tab: WorkspaceTab; content: ReactNode };
  children: (toolbar: HTMLDivElement | null) => ReactNode;
}) {
  return (
    <section
      className="document-pane"
      aria-label={label}
      hidden={!!pending && !pane.tabs.length}
      data-focused={focused}
      onFocusCapture={onFocus}
    >
      <DocumentTabs
        tabs={pane.tabs}
        active={pane.active}
        otherSide={otherSide}
        focusRequest={tabFocus}
        drafts={drafts}
        onOpen={onSelect}
        onMove={onMove}
        onClose={onClose}
      />
      <DocumentPage
        key={pane.active}
        current={activeTab(pane)}
        focusRequest={focusRequest}
        onFocus={onFocus}
        actions={actions}
        recovery={recovery}
      >
        {children}
      </DocumentPage>
      {pending && (
        <DocumentPage key={pending.tab.key} current={pending.tab} hidden>
          {() => pending.content}
        </DocumentPage>
      )}
    </section>
  );
}

function DocumentPage({
  current,
  hidden,
  focusRequest,
  onFocus,
  actions,
  recovery,
  children,
}: {
  current?: WorkspaceTab;
  hidden?: boolean;
  focusRequest?: number;
  onFocus?: () => void;
  actions?: ReactNode;
  recovery?: ReactNode;
  children: (toolbar: HTMLDivElement | null) => ReactNode;
}) {
  const content = useRef<HTMLElement>(null);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (focusRequest !== undefined && !content.current?.contains(document.activeElement))
      content.current?.focus({ preventScroll: true });
  }, [focusRequest]);
  return (
    <main className="main" tabIndex={-1} ref={content} hidden={hidden} onPointerDownCapture={onFocus}>
      <div className="toolbar" role="toolbar" aria-label="内容操作">
        {current?.kind === "paper" ? (
          <div className="toolbar-title reader-toolbar" ref={setToolbar} />
        ) : (
          <div className="toolbar-title">
            <FileText />
            <span title={current?.path ?? current?.title}>{current?.title ?? "文档"}</span>
          </div>
        )}
        {actions}
      </div>
      {recovery}
      {children(toolbar)}
    </main>
  );
}

export function OpenDocument({
  label,
  path,
  selected,
  toLeft,
  inNotes,
  onOpen,
}: {
  label: string;
  path?: string;
  selected?: boolean;
  toLeft: boolean;
  inNotes?: boolean;
  onOpen: (side: boolean) => void;
}) {
  const Icon = path && !inNotes ? File : FileText;
  return (
    <div className="document-entry">
      <button
        className={inNotes ? "document-row" : path ? "file-entry" : "nav"}
        title={path}
        aria-current={selected ? "page" : undefined}
        onClick={() => onOpen(false)}
      >
        <Icon />
        <span>{label}</span>
      </button>
      <IconButton className="open-side" label={`在${toLeft ? "左" : "右"}侧打开 ${label}`} onClick={() => onOpen(true)}>
        {toLeft ? <PanelLeftClose /> : <PanelRightClose />}
      </IconButton>
    </div>
  );
}

export function FilePreview({
  root,
  path,
  missing,
  revision,
  initial,
  onExternal,
  onError,
}: {
  root: string;
  path: string;
  missing: boolean;
  revision: string;
  initial?: string | null;
  onExternal?: () => void;
  onError: (message: string) => void;
}) {
  const [content, setContent] = useState(initial);
  const prepared = useRef(initial !== undefined);
  useEffect(() => {
    if (prepared.current) {
      prepared.current = false;
      return;
    }
    if (missing) return;
    let disposed = false;
    void window.desktop.query({ type: "read", root, path }).then(
      (value) => {
        if (!disposed) setContent(value);
      },
      (error: Error) => {
        if (!disposed) onError(error.message);
      },
    );
    return () => {
      disposed = true;
    };
  }, [root, path, missing, revision, onError]);
  return (
    <article className="article">
      <FileText className="tw:mb-4 tw:size-9 tw:rounded-panel tw:bg-accent-soft tw:p-1.5 tw:text-accent-ink" />
      <h1>{missing ? "找不到文件" : path.split("/").at(-1)}</h1>
      <p className="path tw:mt-3 tw:mb-6 tw:text-muted">{path}</p>
      {!missing &&
        (content !== null ? (
          <pre className="tw:mt-8 tw:leading-[1.75] tw:whitespace-pre-wrap tw:text-text-secondary tw:[font-family:inherit]">
            {content}
          </pre>
        ) : (
          <Button disabled={!onExternal} onClick={onExternal}>
            <FolderOpen /> 在外部应用中打开
          </Button>
        ))}
    </article>
  );
}

export function PaneDivider({ ratio, onResize }: { ratio: number; onResize: (ratio: number) => void }) {
  const update = (next: number) => onResize(Math.max(25, Math.min(75, next)));
  return (
    <div
      className="panel-resizer pane-divider"
      role="separator"
      aria-label="调整文档窗格宽度"
      tabIndex={0}
      aria-orientation="vertical"
      aria-valuemin={25}
      aria-valuemax={75}
      aria-valuenow={Math.round(ratio)}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const divider = event.currentTarget;
        if (!divider.hasPointerCapture(event.pointerId)) return;
        const area = divider.parentElement!.getBoundingClientRect();
        update(((event.clientX - area.x - divider.offsetWidth / 2) / (area.width - divider.offsetWidth)) * 100);
      }}
      onKeyDown={(event) => {
        const next = { ArrowLeft: ratio - 5, ArrowRight: ratio + 5, Home: 25, End: 75 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        update(next);
      }}
    />
  );
}
