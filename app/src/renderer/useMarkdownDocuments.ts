import type { EditorView } from "@codemirror/view";
import { useCallback, useEffect, useReducer, useRef } from "react";
import type { ChangeSet, EditorState } from "@codemirror/state";
import type { DocumentTab, MarkdownFile, MarkdownSave, ProjectQuery } from "../shared/contracts";

export interface MarkdownDraft {
  path: string;
  file?: MarkdownFile;
  text: string;
  external?: MarkdownFile | null;
  error: string;
  loading: boolean;
  readId: number;
  saving: boolean;
  revision: number;
  views: Map<string, MarkdownView>;
  saveTimer?: ReturnType<typeof setTimeout>;
  pendingSave?: Promise<void>;
}
export interface MarkdownView {
  editor?: EditorState;
  live?: EditorView;
  composition?: ChangeSet;
  snapshot?: ReturnType<EditorView["scrollSnapshot"]>;
  mode: "read" | "edit" | "split";
  scroll: number;
  readScroll: number;
  cursor: number;
  text?: string;
}

export const isMarkdown = (path?: string) => !!path && /\.(md|markdown)$/i.test(path);
export const isDirty = (draft: MarkdownDraft) => !!draft.file && draft.text !== draft.file.text;
const composing = (draft: MarkdownDraft) => [...draft.views.values()].some((view) => view.composition);

function createDraft(path: string, file?: MarkdownFile): MarkdownDraft {
  return {
    path,
    file,
    text: file?.text ?? "",
    revision: 0,
    readId: 0,
    loading: !file,
    saving: false,
    error: "",
    views: new Map(),
  };
}

export type ResultDrafts = Extract<ProjectQuery, { type: "coreResultCards" }>["drafts"];
const noUnsavedDrafts: ResultDrafts = [];

export function useMarkdownDocuments(
  root: string | undefined,
  tabs: DocumentTab[],
  confirmDiscard: () => Promise<boolean>,
  notifySaving: (message: string) => void,
) {
  const [, render] = useReducer((n) => n + 1, 0);
  const store = useRef<{
    root?: string;
    drafts: Map<string, MarkdownDraft>;
    unsavedDrafts?: ResultDrafts;
  }>({ drafts: new Map() });
  if (store.current.root !== root) store.current = { root, drafts: new Map() };
  const { drafts } = store.current;
  const alive = useCallback(() => store.current.drafts === drafts, [drafts]);
  const notify = useCallback(() => {
    if (!alive()) return;
    const sources = [...drafts.values()].filter(isDirty).map(({ path, text }) => ({ path, text }));
    store.current.unsavedDrafts = sources.length ? sources : noUnsavedDrafts;
    render();
  }, [alive, drafts]);

  const sync = useCallback(
    async (draft: MarkdownDraft) => {
      const path = draft.path;
      const readId = ++draft.readId;
      const latest = () => alive() && drafts.get(path) === draft && draft.readId === readId;
      if (draft.pendingSave) await draft.pendingSave;
      if (!latest()) return;
      const baseline = draft.file;
      try {
        const file = await window.desktop.query({
          type: "readMarkdown",
          root: root!,
          path,
        });
        if (!latest() || draft.file !== baseline || draft.saving) return;
        if (!draft.file || (!isDirty(draft) && !composing(draft)) || draft.text === file.text) {
          if (draft.text !== file.text) {
            draft.text = file.text;
            draft.revision++;
          }
          draft.error = "";
          draft.file = file;
          draft.external = undefined;
        } else draft.external = file.version === draft.file.version ? undefined : file;
      } catch (error) {
        if (!latest() || draft.file !== baseline || draft.saving) return;
        draft.error = (error as Error).message;
        if (draft.file && draft.error.includes("ENOENT")) {
          draft.external = null;
          draft.error = "文件已被删除或移动，你的内容仍保留在此标签中。";
        }
      } finally {
        if (latest()) {
          draft.loading = false;
          notify();
        }
      }
    },
    [alive, drafts, notify, root],
  );
  useEffect(() => {
    if (!root) return;
    for (const tab of tabs) {
      if (!isMarkdown(tab.path)) continue;
      let draft = drafts.get(tab.path!);
      if (!draft) {
        draft = createDraft(tab.path!);
        drafts.set(tab.path!, draft);
        void sync(draft);
      }
      if (!draft.views.has(tab.key)) {
        draft.views.set(tab.key, {
          mode: tab.markdown?.mode ?? "read",
          scroll: tab.markdown?.scroll ?? 0,
          readScroll: tab.markdown?.readScroll ?? 0,
          cursor: tab.markdown?.cursor ?? 0,
        });
        notify();
      }
    }
  }, [root, tabs, drafts, notify, sync]);

  function changed(draft: MarkdownDraft) {
    if (!alive() || drafts.get(draft.path) !== draft) return;
    clearTimeout(draft.saveTimer);
    if (isDirty(draft) && !composing(draft) && draft.external === undefined)
      draft.saveTimer = setTimeout(() => void save(draft), 600);
    notify();
  }
  async function save(draft: MarkdownDraft): Promise<void> {
    clearTimeout(draft.saveTimer);
    if (draft.pendingSave) {
      await draft.pendingSave;
      return;
    }
    if (!draft.file || composing(draft) || draft.external !== undefined || !isDirty(draft)) return;
    draft.pendingSave = persist(draft);
    await draft.pendingSave;
    draft.pendingSave = undefined;
    if (isDirty(draft) && !draft.error && draft.external === undefined && !composing(draft)) changed(draft);
  }
  async function persist(draft: MarkdownDraft) {
    draft.saving = true;
    draft.error = "";
    notify();
    const text = draft.text;
    try {
      const result = await window.desktop.invoke<MarkdownSave>({
        type: "saveMarkdown",
        root: root!,
        path: draft.path,
        text,
        version: draft.file!.version,
      });
      if (!alive()) return;
      if (result.saved) {
        draft.file = result.file;
        draft.external = undefined;
      } else {
        draft.external = result.file;
        draft.error = "文件已在外部变化，尚未覆盖。请查看双方内容。";
      }
    } catch (error) {
      if (alive()) draft.error = "保存失败：" + (error as Error).message;
    } finally {
      draft.saving = false;
      notify();
    }
  }
  useEffect(
    () => () => {
      for (const draft of drafts.values()) clearTimeout(draft.saveTimer);
    },
    [drafts],
  );
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if ([...drafts.values()].some((d) => isDirty(d) || d.saving)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [drafts]);

  async function flush(path?: string) {
    const selected = path ? [drafts.get(path)].filter((d): d is MarkdownDraft => !!d) : [...drafts.values()];
    await Promise.all(
      selected.map(async (draft) => {
        do {
          await save(draft);
        } while (isDirty(draft) && !draft.error && draft.external === undefined && !composing(draft));
      }),
    );
    return !selected.some((draft) => isDirty(draft) || draft.saving);
  }
  async function mayLeave(path?: string) {
    if (await flush(path)) return true;
    const selected = path ? [drafts.get(path)].filter((d): d is MarkdownDraft => !!d) : [...drafts.values()];
    if (selected.some((d) => d.saving)) {
      notifySaving("文档正在保存，请稍后再关闭。");
      return false;
    }
    return !selected.some(isDirty) || (await confirmDiscard());
  }
  return {
    drafts,
    unsavedDrafts: store.current.unsavedDrafts ?? noUnsavedDrafts,
    open(path: string, file: MarkdownFile) {
      if (!drafts.has(path)) drafts.set(path, createDraft(path, file));
    },
    refreshForResult(path: string) {
      const draft = drafts.get(path);
      if (!draft || draft.loading || isDirty(draft) || composing(draft)) return;
      draft.loading = true;
      void sync(draft);
    },
    reload: (paths?: ReadonlySet<string>) => {
      for (const draft of drafts.values()) {
        if (!paths || paths.has(draft.path)) void sync(draft);
      }
    },
    changed,
    save,
    flush,
    mayLeave,
    async close(key: string, path: string) {
      const draft = drafts.get(path);
      if (!draft) return true;
      if (draft.views.size === 1 && !(await mayLeave(path))) return false;
      if (!draft.views.delete(key) || draft.views.size) return true;
      clearTimeout(draft.saveTimer);
      drafts.delete(path);
      if (isDirty(draft)) notify();
      return true;
    },
    retarget: (from: string, to: string) => {
      const draft = drafts.get(from);
      if (draft) {
        drafts.delete(from);
        draft.path = to;
        drafts.set(to, draft);
        void sync(draft);
      }
    },
  };
}
