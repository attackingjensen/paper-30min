import type { ResultLocation } from "../shared/results";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { invertedEffects } from "@codemirror/commands";
import { EditorState, StateField, StateEffect } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { markdownRenderer as renderer, matchingPaperLink, parseMarkdownPreview } from "../shared/markdown-references";
import "katex/dist/katex.min.css";
import { isDirty, type MarkdownDraft, type MarkdownView } from "./useMarkdownDocuments";
import "./markdown.css";
import { Button } from "./ui/Button";
import { EmptyState, InlineMessage } from "./ui/Feedback";

const normalize = (text: string) => text.replace(/\r\n?|\n/g, "\n");
// Keep original line endings in CM state, including the native undo/redo history.
const restoreEndings = StateEffect.define<readonly string[]>();
const lineEndings = StateField.define<readonly string[]>({
  create: () => [],
  update(value, transaction) {
    const restored = transaction.effects.filter((effect) => effect.is(restoreEndings)).at(-1);
    if (restored) return restored.value;
    if (!transaction.docChanged) return value;
    let next: string[] = [];
    let end = 0;
    transaction.changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
      const startLine = transaction.startState.doc.lineAt(from).number - 1;
      next = next.concat(value.slice(end, startLine), Array<string>(inserted.lines - 1).fill(value[0] ?? "\n"));
      end = transaction.startState.doc.lineAt(to).number - 1;
    });
    return next.concat(value.slice(end));
  },
});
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
  onOpen: (path: string) => void;
  onPaperLink: (url: string) => Promise<void>;
  target?: ResultLocation;
  onPosition: (position: { mode: MarkdownView["mode"]; scroll: number; readScroll: number; cursor: number }) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const preview = useRef<HTMLElement>(null);
  const [showConflict, setShowConflict] = useState(false);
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
  useLayoutEffect(() => {
    if (!host.current || !editing || !draft.file) return;
    const extensions = [
      basicSetup,
      lineEndings.init(() => draft.text.match(/\r\n|\r|\n/g) ?? []),
      invertedEffects.of((transaction) =>
        transaction.docChanged ? [restoreEndings.of(transaction.startState.field(lineEndings))] : [],
      ),
      markdown(),
      EditorView.lineWrapping,
      EditorView.domEventHandlers({
        compositionstart() {
          draft.composing = true;
          callbacks.current.onChange();
        },
        compositionend() {
          draft.composing = false;
          callbacks.current.onChange();
        },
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
        if (update.docChanged) {
          const endings = update.state.field(lineEndings);
          let index = 0;
          draft.text = update.state.doc.toString().replace(/\n/g, () => endings[index++]);
          pane.text = draft.text;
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
    editor.current = view;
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
      editor.current = null;
      if (draft.composing) {
        draft.composing = false;
        callbacks.current.onChange();
      }
    };
  }, [pane, draft, editing, draft.loading, draft.revision, recordPosition]);
  useLayoutEffect(() => {
    if (preview.current) preview.current.scrollTop = pane.readScroll;
  }, [pane, pane.mode, draft.loading]);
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
  const previewReady = previewVisible && !draft.loading && !!draft.file;
  const unreadable = !!draft.error && !isDirty(draft);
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
        if (editor.current?.hasFocus) return;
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
  }, [root, draft, draft.text, target, previewReady, unreadable]);

  function switchMode(value: MarkdownView["mode"]) {
    flushSync(() => {
      setShowConflict(false);
      pane.mode = value;
      flushPosition();
    });
    if (value === "read") preview.current?.focus({ preventScroll: true });
    else editor.current?.focus();
  }
  if (draft.loading) return <EmptyState role="status">正在读取文档…</EmptyState>;
  if (!draft.file)
    return (
      <InlineMessage variant="error" className="markdown-notice">
        无法读取 {draft.path}。{draft.error} 请检查文件后刷新工程。
      </InlineMessage>
    );
  const conflict = draft.external !== undefined;
  const dirty = isDirty(draft);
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
            {draft.saving ? "正在保存…" : conflict ? "已暂停自动保存" : dirty ? "未保存" : "已保存"}
          </span>
        )}
      </div>
      {(draft.error || conflict || linkError) && (
        <div className="markdown-feedback">
          {conflict ? (
            <InlineMessage variant="warning" className="markdown-notice" role="alert">
              <span>
                {draft.external === null
                  ? "文件已被删除或移动，你的内容仍保留在此标签中。请将文件放回原路径后刷新工程。"
                  : "文档已在外部修改。你的编辑已保留，尚未覆盖磁盘文件。"}
              </span>
              <Button aria-expanded={showConflict} onClick={() => setShowConflict(!showConflict)}>
                {showConflict ? "收起对照" : "查看双方内容"}
              </Button>
              {showConflict && !readOnly && (
                <Button onClick={() => switchMode(editing ? pane.mode : "edit")}>返回编辑器</Button>
              )}
            </InlineMessage>
          ) : (
            draft.error && (
              <InlineMessage variant="error" className="markdown-notice">
                <span>{draft.error}</span>
                {dirty && (
                  <Button onClick={onSave} disabled={draft.saving}>
                    重试自动保存
                  </Button>
                )}
              </InlineMessage>
            )
          )}
          {linkError && (
            <InlineMessage variant="error" className="markdown-notice">
              {linkError}
            </InlineMessage>
          )}
          {showConflict && conflict && (
            <div className="markdown-conflict-inputs">
              <label>
                我的未保存内容
                <textarea className="ui-input" aria-label="我的未保存内容" readOnly value={draft.text} />
              </label>
              <label>
                当前磁盘内容
                <textarea
                  className="ui-input"
                  aria-label="当前磁盘内容"
                  readOnly
                  value={draft.external?.text ?? "文件已不存在"}
                />
              </label>
            </div>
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
