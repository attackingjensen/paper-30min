import type { ResultLocation } from "../shared/results";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { invertedEffects } from "@codemirror/commands";
import { ChangeSet, EditorState, StateField, StateEffect, Transaction } from "@codemirror/state";
import { EditorView, keymap, type ViewUpdate } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { markdownRenderer as renderer, matchingPaperLink, parseMarkdownPreview } from "../shared/markdown-references";
import "katex/dist/katex.min.css";
import { isDirty, type MarkdownDraft, type MarkdownView } from "./useMarkdownDocuments";
import "./markdown.css";
import { Button } from "./ui/Button";
import { EmptyState, InlineMessage } from "./ui/Feedback";

const normalize = (text: string) => text.replace(/\r\n?|\n/g, "\n");
const originalEndings = (text: string) => text.match(/\r\n|\r|\n/g) ?? [];
const receivedEndings = StateEffect.define<readonly string[]>();
const deletedEndings = StateEffect.define<readonly string[]>();
const lineEndings = StateField.define<readonly string[]>({
  create: () => [],
  update(value, transaction) {
    const received = transaction.effects.find((effect) => effect.is(receivedEndings));
    if (received) return received.value;
    if (!transaction.docChanged) return value;
    const restored = transaction.effects.flatMap((effect) => (effect.is(deletedEndings) ? effect.value : []));
    let next: string[] = [];
    let end = 0;
    let index = 0;
    transaction.changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
      const startLine = transaction.startState.doc.lineAt(from).number - 1;
      next = next.concat(
        value.slice(end, startLine),
        Array.from({ length: inserted.lines - 1 }, () => restored[index++] ?? value[0] ?? "\n"),
      );
      end = transaction.startState.doc.lineAt(to).number - 1;
    });
    return next.concat(value.slice(end));
  },
});
const rememberEndings = invertedEffects.of(({ startState, changes }) => {
  const endings = startState.field(lineEndings);
  const removed: string[] = [];
  changes.iterChanges((from, to) => {
    const start = startState.doc.lineAt(from).number - 1;
    const end = startState.doc.lineAt(to).number - 1;
    for (let line = start; line < end; line++) removed.push(endings[line]);
  });
  return removed.length ? [deletedEndings.of(removed)] : [];
});

function receive(pane: MarkdownView, changes: ChangeSet, text: string, endings: readonly string[]) {
  if (pane.composition) {
    pane.composition = pane.composition.compose(changes);
    return;
  }
  const transaction = {
    changes,
    effects: receivedEndings.of(endings),
    annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)],
  };
  pane.text = text;
  if (pane.live) pane.live.dispatch(transaction);
  else if (pane.editor) {
    pane.editor = pane.editor.update(transaction).state;
    pane.cursor = pane.editor.selection.main.head;
    pane.snapshot = pane.snapshot?.map(changes);
  }
}

function publish(draft: MarkdownDraft, pane: MarkdownView, update: ViewUpdate) {
  let { changes, state } = update;
  const pending = pane.composition;
  if (pending && !pending.empty) {
    pane.composition = pending.map(changes, true);
    changes = changes.map(pending);
    const shared = update.startState.update({
      changes: pending,
      effects: receivedEndings.of(originalEndings(draft.text)),
    }).state;
    state = shared.update({
      changes,
      effects: update.transactions.flatMap((tr) => tr.effects.filter((effect) => effect.is(deletedEndings))),
    }).state;
  }
  const previous = draft.text;
  const endings = state.field(lineEndings);
  let index = 0;
  draft.text = state.doc.toString().replace(/\n/g, () => endings[index++]);
  pane.text = draft.text;
  for (const other of draft.views.values()) {
    if (other !== pane && (other.composition || other.text === previous)) receive(other, changes, draft.text, endings);
  }
}

function localPath(documentPath: string, href: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//") || href.includes("\\")) return null;
  const base = new URL("https://project/" + documentPath.split("/").map(encodeURIComponent).join("/"));
  const resolved = new URL(href, base);
  if (resolved.origin !== base.origin) return null;
  return decodeURIComponent(resolved.pathname.slice(1));
}

export function MarkdownDocument({
  root,
  draft,
  pane,
  onChange,
  onSave,
  onResolve,
  onRetry,
  onOtherFile,
  onClose,
  onOpen,
  onPaperLink,
  target,
  onPosition,
}: {
  root: string;
  draft: MarkdownDraft;
  pane: MarkdownView;
  onChange: () => void;
  onSave: () => void;
  onResolve: (action: "save" | "discard") => void;
  onRetry: () => void;
  onOtherFile: () => void;
  onClose: () => void;
  onOpen: (path: string) => void;
  onPaperLink: (url: string) => Promise<void>;
  target?: ResultLocation;
  onPosition: (position: { mode: MarkdownView["mode"]; scroll: number; readScroll: number; cursor: number }) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLElement>(null);
  const [linkError, setLinkError] = useState("");
  const callbacks = useRef({ onChange, onSave, onPosition });
  callbacks.current = { onChange, onSave, onPosition };
  const positionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flushPosition = useCallback(() => {
    clearTimeout(positionTimer.current);
    const { mode, scroll, readScroll, cursor } = pane;
    callbacks.current.onPosition({ mode, scroll, readScroll, cursor });
  }, [pane]);
  const recordPosition = useCallback(() => {
    clearTimeout(positionTimer.current);
    positionTimer.current = setTimeout(flushPosition, 180);
  }, [flushPosition]);
  const readOnly = /^sources\//i.test(draft.path);
  const editing = !readOnly && pane.mode !== "read";
  const ready = !draft.loading && !!draft.file;
  useLayoutEffect(() => {
    if (!host.current || !editing || !ready) return;
    function finishComposition() {
      const pending = pane.composition;
      if (!pending) return;
      pane.composition = undefined;
      if (!pending.empty) receive(pane, pending, draft.text, originalEndings(draft.text));
      callbacks.current.onChange();
    }
    const extensions = [
      basicSetup,
      lineEndings.init(() => originalEndings(draft.text)),
      rememberEndings,
      markdown(),
      EditorView.lineWrapping,
      EditorView.domEventHandlers({
        compositionstart(_, view) {
          pane.composition = ChangeSet.empty(view.state.doc.length);
          callbacks.current.onChange();
        },
        compositionend: finishComposition,
      }),
      EditorView.contentAttributes.of({
        "aria-label": "Markdown 源码",
        spellcheck: "false",
      }),
      keymap.of([
        {
          key: "Mod-s",
          run: () => {
            callbacks.current.onSave();
            return true;
          },
        },
      ]),
      EditorView.theme({
        "&": { height: "100%", fontSize: "14px" },
        ".cm-scroller": {
          overflow: "auto",
          fontFamily: "Consolas, 'Microsoft YaHei', monospace",
        },
        ".cm-content": { padding: "18px 0" },
        "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
          backgroundColor: "var(--accent-soft) !important",
        },
      }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !update.transactions.some((tr) => tr.annotation(Transaction.remote))) {
          publish(draft, pane, update);
          callbacks.current.onChange();
        }
        pane.editor = update.state;
        pane.cursor = update.state.selection.main.head;
        if (update.selectionSet) recordPosition();
      }),
    ];
    const snapshot = pane.text === draft.text ? pane.snapshot : undefined;
    const state =
      pane.editor && pane.text === draft.text
        ? pane.editor.update({
            effects: StateEffect.reconfigure.of(extensions),
          }).state
        : EditorState.create({
            doc: normalize(draft.text),
            selection: {
              anchor: Math.min(pane.cursor, normalize(draft.text).length),
            },
            extensions,
          });
    pane.text = draft.text;
    pane.editor = state;
    const view = new EditorView({ state, parent: host.current, scrollTo: snapshot });
    pane.live = view;
    if (!snapshot) view.scrollDOM.scrollTop = pane.scroll;
    const scrolled = () => {
      pane.scroll = view.scrollDOM.scrollTop;
      recordPosition();
    };
    view.scrollDOM.addEventListener("scroll", scrolled);
    return () => {
      pane.snapshot = view.scrollSnapshot();
      pane.scroll = view.scrollDOM.scrollTop;
      view.scrollDOM.removeEventListener("scroll", scrolled);
      view.destroy();
      pane.live = undefined;
      finishComposition();
    };
  }, [pane, draft, editing, ready, draft.revision, recordPosition]);
  useLayoutEffect(() => {
    if (preview.current) preview.current.scrollTop = pane.readScroll;
  }, [pane, pane.mode, ready]);
  useEffect(() => {
    window.addEventListener("beforeunload", flushPosition);
    return () => {
      window.removeEventListener("beforeunload", flushPosition);
      flushPosition();
    };
  }, [flushPosition]);

  const html = useMemo(() => {
    const tokens = parseMarkdownPreview(draft.text);
    const visit = (list: typeof tokens) => {
      for (const token of list) {
        if (token.type === "image") {
          const source = String(token.attrGet("src") ?? "");
          try {
            const relative = localPath(draft.path, source);
            token.attrSet(
              "src",
              relative ? "paper30min://project/image?" + new URLSearchParams({ root, path: relative }) : "",
            );
            if (!relative) token.attrSet("alt", (token.content || "图片") + "（请使用工程内图片）");
          } catch {
            token.attrSet("src", "");
          }
        }
        if (token.children) visit(token.children);
      }
    };
    visit(tokens);
    return renderer.renderer.render(tokens, renderer.options, {});
  }, [draft.text, draft.path, root]);

  const located = useRef<ResultLocation | null>(null);
  const previewVisible = readOnly || pane.mode !== "edit";
  const previewReady = previewVisible && ready;
  const unreadable = (!!draft.error || draft.external === null) && !isDirty(draft);
  useEffect(() => {
    if (!target || !previewReady || located.current === target) return;
    if (unreadable) {
      setLinkError("无法读取当前成果内容，无法确认该处引用。");
      return;
    }
    let active = true;
    const text = draft.text;
    setLinkError("");
    void window.desktop
      .query({ type: "coreResolveAnchorLink", root, url: target.url, occurrence: { text, location: target } })
      .then(({ occurrence }) => {
        if (!active || !preview.current || text !== draft.text) return;
        if (!occurrence) throw new Error("无法确认该处引用。");
        const links = [...preview.current.querySelectorAll<HTMLAnchorElement>("a[data-paper-block]")];
        const index = matchingPaperLink(
          links.map((link) => ({ block: link.dataset.paperBlock ?? null, href: link.getAttribute("href") })),
          occurrence,
        );
        if (index < 0) throw new Error("无法确认该处引用。");
        located.current = target;
        if (pane.live?.hasFocus) return;
        const link = links[index];
        link.focus({ preventScroll: true });
        link.scrollIntoView({ block: "center" });
      })
      .catch((error: Error) => {
        if (active && text === draft.text) setLinkError(error.message);
      });
    return () => {
      active = false;
    };
  }, [root, draft, draft.text, pane, target, previewReady, unreadable]);

  function switchMode(value: MarkdownView["mode"]) {
    flushSync(() => {
      pane.mode = value;
      flushPosition();
    });
    if (value === "read") preview.current?.focus({ preventScroll: true });
    else pane.live?.focus();
  }
  if (draft.loading) return <EmptyState role="status">正在读取文档…</EmptyState>;
  const missing = draft.external === null && (
    <InlineMessage variant="warning" className="markdown-notice" role="alert">
      <span>
        文件已被删除或移动。请将文件放回 <strong>{draft.path}</strong> 后重试。
      </span>
      <Button onClick={onRetry}>放回后重试</Button>
      <Button onClick={onOtherFile}>另开文件</Button>
      <Button onClick={onClose}>关闭此视图</Button>
    </InlineMessage>
  );
  if (!draft.file)
    return (
      missing || (
        <InlineMessage variant="error" className="markdown-notice">
          无法读取 {draft.path}。{draft.error} 请检查文件后刷新工程。
        </InlineMessage>
      )
    );
  const conflict = draft.external !== undefined;
  const dirty = isDirty(draft);
  const saving = !!draft.pendingSave;
  return (
    <section className="markdown-document">
      <div className="markdown-actions">
        {readOnly ? (
          <span className="tw:text-muted">只读出处字典</span>
        ) : (
          <div className="switch" role="group" aria-label="Markdown 视图">
            {(
              [
                ["read", "阅读"],
                ["edit", "编辑"],
                ["split", "分屏"],
              ] as const
            ).map(([id, label]) => (
              <Button key={id} aria-pressed={pane.mode === id} onClick={() => switchMode(id)}>
                {label}
              </Button>
            ))}
          </div>
        )}
        {!readOnly && (
          <span className="tw:text-muted" role="status">
            {saving ? "正在保存…" : conflict ? "已暂停自动保存" : dirty ? "未保存" : "已保存"}
          </span>
        )}
      </div>
      {(draft.error || conflict || linkError) && (
        <div className="markdown-feedback">
          {missing}
          {draft.external && (
            <MarkdownConflict
              key={pane.mode}
              text={draft.text}
              disk={draft.external.text}
              saving={saving}
              onEdit={() => switchMode(editing ? pane.mode : "edit")}
              onResolve={onResolve}
            />
          )}
          {draft.error && (
            <InlineMessage variant="error" className="markdown-notice">
              <span>{draft.error}</span>
              {dirty && !conflict && (
                <Button onClick={onSave} disabled={saving}>
                  重试自动保存
                </Button>
              )}
            </InlineMessage>
          )}
          {linkError && (
            <InlineMessage variant="error" className="markdown-notice">
              {linkError}
            </InlineMessage>
          )}
        </div>
      )}
      <div className={"markdown-panes " + (readOnly ? "read" : pane.mode)}>
        {editing && <div ref={host} className="markdown-editor" />}
        {(readOnly || pane.mode !== "edit") && (
          <article
            ref={preview}
            className="markdown-preview"
            tabIndex={0}
            aria-label="Markdown 阅读"
            onScroll={(event) => {
              pane.readScroll = event.currentTarget.scrollTop;
              recordPosition();
            }}
            onClick={(event) => {
              const anchor = (event.target as HTMLElement).closest("a");
              if (!anchor) return;
              event.preventDefault();
              setLinkError("");
              const href = anchor.getAttribute("href") ?? "";
              if (/^https?:\/\//i.test(href)) {
                void window.desktop.openLink(href).catch((error) => setLinkError(error.message));
                return;
              }
              if (href.startsWith("paper://anchor/")) {
                void onPaperLink(href).catch((error: Error) => setLinkError(error.message));
                return;
              }
              if (href.startsWith("#")) return;
              try {
                const relative = localPath(draft.path, href);
                if (relative) onOpen(relative);
                else setLinkError("此链接类型尚未接入。");
              } catch {
                setLinkError("链接路径无效。");
              }
            }}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        )}
      </div>
    </section>
  );
}

function MarkdownConflict({
  text,
  disk,
  saving,
  onEdit,
  onResolve,
}: {
  text: string;
  disk: string;
  saving: boolean;
  onEdit: () => void;
  onResolve: (action: "save" | "discard") => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <InlineMessage variant="warning" className="markdown-notice" role="alert">
        <span>文档已在外部修改。你的编辑已保留，尚未覆盖磁盘文件。</span>
        <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "收起对照" : "查看双方内容"}
        </Button>
        {expanded && (
          <>
            <Button
              onClick={() => {
                setExpanded(false);
                onEdit();
              }}
            >
              返回编辑器
            </Button>
            <Button disabled={saving} onClick={() => onResolve("save")}>
              保存我的版本
            </Button>
            <Button disabled={saving} onClick={() => onResolve("discard")}>
              丢弃我的编辑
            </Button>
          </>
        )}
      </InlineMessage>
      {expanded && (
        <div className="markdown-conflict-inputs">
          <label>
            我的未保存内容
            <textarea className="ui-input" aria-label="我的未保存内容" readOnly value={text} />
          </label>
          <label>
            当前磁盘内容
            <textarea className="ui-input" aria-label="当前磁盘内容" readOnly value={disk} />
          </label>
        </div>
      )}
    </>
  );
}
