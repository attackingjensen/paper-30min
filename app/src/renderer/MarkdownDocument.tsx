import type { ResultLocation } from "../shared/results";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { invertedEffects } from "@codemirror/commands";
import { EditorState, StateField, StateEffect } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { markdownRenderer as renderer } from "../shared/markdown-references";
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
  const preview = useRef<HTMLElement>(null);
  const [showConflict, setShowConflict] = useState(false);
  const [linkError, setLinkError] = useState("");
  const callbacks = useRef({ onChange, onSave, onPosition });
  callbacks.current = { onChange, onSave, onPosition };
  const positionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const recordPosition = useCallback(() => {
    clearTimeout(positionTimer.current);
    positionTimer.current = setTimeout(
      () =>
        callbacks.current.onPosition({
          mode: pane.mode,
          scroll: pane.scroll,
          readScroll: pane.readScroll,
          cursor: pane.cursor,
        }),
      180,
    );
  }, [pane]);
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
    if (!snapshot) view.scrollDOM.scrollTop = pane.scroll;
    const scrolled = () => {
      pane.scroll = view.scrollDOM.scrollTop;
      recordPosition();
    };
    view.scrollDOM.addEventListener("scroll", scrolled);
    return () => {
      pane.snapshot = view.scrollSnapshot();
      pane.scroll = view.scrollDOM.scrollTop;
      callbacks.current.onPosition({
        mode: pane.mode,
        scroll: pane.scroll,
        readScroll: pane.readScroll,
        cursor: pane.cursor,
      });
      view.scrollDOM.removeEventListener("scroll", scrolled);
      view.destroy();
      if (draft.composing) {
        draft.composing = false;
        callbacks.current.onChange();
      }
    };
  }, [pane, draft, editing, draft.loading, draft.revision, recordPosition]);
  useEffect(() => {
    if (preview.current) preview.current.scrollTop = pane.readScroll;
  }, [pane, pane.mode, draft.loading]);
  useEffect(() => {
    const flush = () => {
      clearTimeout(positionTimer.current);
      callbacks.current.onPosition({
        mode: pane.mode,
        scroll: pane.scroll,
        readScroll: pane.readScroll,
        cursor: pane.cursor,
      });
    };
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      flush();
    };
  }, [pane]);

  const html = useMemo(() => {
    const tokens = renderer.parse(draft.text.replace(/^\uFEFF/, ""), {});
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
  useEffect(() => {
    if (!target || draft.loading || draft.error || located.current === target) return;
    let active = true;
    const text = draft.text;
    void window.desktop
      .query({ type: "coreResolveAnchorLink", root, url: target.url, occurrence: { text, offset: target.offset } })
      .then(({ occurrence }) => {
        if (!active || !preview.current || text !== draft.text) return;
        const links = [...preview.current.querySelectorAll("a")].filter(
          (link) => link.getAttribute("href") === target.url,
        );
        if (!occurrence || links.length !== occurrence.count) throw new Error("无法确认该处引用。");
        const link = links[occurrence.index];
        link.focus({ preventScroll: true });
        link.scrollIntoView({ block: "center" });
        located.current = target;
      })
      .catch((error: Error) => {
        if (active) setLinkError(error.message);
      });
    return () => {
      active = false;
    };
  }, [root, draft, draft.loading, draft.error, draft.text, target]);

  function mode(value: MarkdownView["mode"]) {
    pane.mode = value;
    onChange();
    onPosition({
      mode: value,
      scroll: pane.scroll,
      readScroll: pane.readScroll,
      cursor: pane.cursor,
    });
  }
  if (draft.loading) return <EmptyState>正在读取文档…</EmptyState>;
  return (
    <section className="markdown-document">
      <div className="markdown-actions">
        {readOnly ? (
          <span className="muted">只读出处字典</span>
        ) : (
          <div className="switch" role="group" aria-label="Markdown 视图">
            {(
              [
                ["read", "阅读"],
                ["edit", "编辑"],
                ["split", "分屏"],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                aria-pressed={pane.mode === id}
                className={pane.mode === id ? "active" : ""}
                onClick={() => mode(id)}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
      </div>
      {(draft.error || linkError) && (
        <InlineMessage variant="error" className="notice error">
          {draft.error || linkError}
          {draft.error && draft.external === undefined && isDirty(draft) && (
            <Button onClick={onSave} disabled={draft.saving}>
              重试自动保存
            </Button>
          )}
        </InlineMessage>
      )}
      {draft.external !== undefined && (
        <InlineMessage variant="warning" className="markdown-conflict" role="alert">
          <span>文档已在外部修改。你的编辑已保留，尚未覆盖磁盘文件。</span>
          <Button onClick={() => setShowConflict(!showConflict)}>查看双方内容</Button>
          <small>Agent 整合将在后续接入。</small>
        </InlineMessage>
      )}
      {showConflict && draft.external !== undefined && (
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
      <div className={"markdown-panes " + (readOnly ? "read" : pane.mode)}>
        {editing && <div ref={host} className="markdown-editor" />}
        {(readOnly || pane.mode !== "edit") && (
          <article
            ref={preview}
            className="markdown-preview"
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
