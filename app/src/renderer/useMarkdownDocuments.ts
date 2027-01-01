import { flushSync } from "react-dom";
import type { EditorView } from "@codemirror/view";
import { useCallback, useEffect, useReducer, useRef } from "react";
import type { ChangeSet, EditorState } from "@codemirror/state";
import type { DocumentTab, MarkdownFile, MarkdownSave, ProjectQuery } from "../shared/contracts";

import type { WorkspaceSession } from "./workspace-session";

export interface MarkdownDraft {
  id: string;
  restored?: boolean;
  path: string;
  file?: MarkdownFile;
  text: string;
  external?: MarkdownFile | null;
  error: string;
  loading: boolean;
  reading?: Promise<boolean | undefined>;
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
  selectionAnchor?: number;
  text?: string;
}

export const isMarkdown = (path?: string) => !!path && /\.(md|markdown)$/i.test(path);
export const isDirty = (draft: MarkdownDraft) => !!draft.file && draft.text !== draft.file.text;
const composing = (draft: MarkdownDraft) => [...draft.views.values()].some((view) => view.composition);
const canSave = (draft: MarkdownDraft) => isDirty(draft) && !composing(draft) && draft.external === undefined;

function scheduleSave(draft: MarkdownDraft, save: (draft: MarkdownDraft) => Promise<void>) {
  clearTimeout(draft.saveTimer);
  if (!draft.restored && canSave(draft)) draft.saveTimer = setTimeout(() => void save(draft), 600);
}

export function createDraft(path: string, file?: MarkdownFile): MarkdownDraft {
  return {
    id: crypto.randomUUID(),
    path,
    file,
    text: file?.text ?? "",
    revision: 0,
    loading: !file,
    error: "",
    views: new Map(),
  };
}

export type ResultDrafts = Extract<ProjectQuery, { type: "coreResultCards" }>["drafts"];
const noUnsavedDrafts: ResultDrafts = [];

function collectResultDrafts(drafts: Map<string, MarkdownDraft>): ResultDrafts {
  const sources = [...drafts.values()].filter(isDirty).map(({ path, text }) => ({ path, text }));
  return sources.length ? sources : noUnsavedDrafts;
}

export function useMarkdownDocuments(
  session: WorkspaceSession | null,
  tabs: DocumentTab[],
  confirmDiscard: (scope: "workspace" | "markdown") => Promise<boolean>,
  notifySaving: (message: string) => void,
) {
  const root = session?.root;
  const [, render] = useReducer((n) => n + 1, 0);
  const store = useRef<{
    session?: WorkspaceSession | null;
    drafts: Map<string, MarkdownDraft>;
    closingViews: Set<string>;
    reserved: Set<string>;
    unsavedDrafts: ResultDrafts;
  }>({ drafts: new Map(), closingViews: new Set(), reserved: new Set(), unsavedDrafts: noUnsavedDrafts });
  if (store.current.session !== session) {
    const drafts = session?.drafts.markdown ?? new Map<string, MarkdownDraft>();
    store.current = {
      session,
      drafts,
      closingViews: new Set(),
      reserved: new Set(),
      unsavedDrafts: collectResultDrafts(drafts),
    };
  }
  const { drafts, closingViews, reserved } = store.current;
  const alive = useCallback(() => store.current.drafts === drafts, [drafts]);
  const notify = useCallback(() => {
    if (!alive()) return;
    const sources = collectResultDrafts(drafts);
    const changed = sources.length || store.current.unsavedDrafts.length;
    store.current.unsavedDrafts = sources;
    render();
    if (session?.managed && changed) session.save();
  }, [alive, drafts, session]);

  const save = useCallback(
    async function save(draft: MarkdownDraft, overwrite?: MarkdownFile): Promise<void> {
      clearTimeout(draft.saveTimer);
      if (draft.pendingSave) return draft.pendingSave;
      if (!alive() || drafts.get(draft.path) !== draft || !draft.file) return;
      if (overwrite ? composing(draft) || draft.external?.version !== overwrite.version : !canSave(draft)) return;
      draft.error = "";
      draft.pendingSave = window.desktop
        .invoke<MarkdownSave>({
          type: "saveMarkdown",
          root: root!,
          path: draft.path,
          text: draft.text,
          version: (overwrite ?? draft.file).version,
        })
        .then(({ saved, file }) => {
          if (file && (saved || file.text === draft.text)) {
            draft.restored = false;
            draft.file = file;
            draft.external = undefined;
          } else draft.external = file;
        })
        .catch((error: Error) => {
          draft.error = "保存失败：" + error.message;
        })
        .finally(() => {
          draft.pendingSave = undefined;
          if (!alive() || drafts.get(draft.path) !== draft) return;
          if (!draft.error) scheduleSave(draft, save);
          notify();
        });
      notify();
      return draft.pendingSave;
    },
    [alive, drafts, notify, root],
  );
  const sync = useCallback(
    (draft: MarkdownDraft, discard?: MarkdownFile) => {
      const { path, text } = draft;
      const latest = (): boolean => alive() && drafts.get(path) === draft && draft.reading === reading;
      const reading: Promise<boolean | undefined> = Promise.resolve().then(async () => {
        if (draft.pendingSave) await draft.pendingSave;
        if (!latest()) return;
        const baseline = draft.file;
        try {
          const file = await window.desktop.query({
            type: "readMarkdown",
            root: root!,
            path,
          });
          if (!latest() || draft.file !== baseline || draft.pendingSave) return;
          const confirmed = discard?.version === file.version && draft.text === text;
          if (!draft.file || ((!isDirty(draft) || confirmed) && !composing(draft)) || draft.text === file.text) {
            if (draft.text !== file.text) {
              draft.text = file.text;
              draft.revision++;
            }
            draft.error = "";
            draft.restored = false;
            draft.file = file;
            draft.external = undefined;
          } else if (file.version !== draft.file.version) {
            draft.external = file;
          } else if (draft.external !== undefined) {
            draft.external = undefined;
            draft.error = "";
            scheduleSave(draft, save);
          }
          return true;
        } catch (error) {
          if (!latest() || draft.file !== baseline || draft.pendingSave) return;
          draft.error = (error as Error).message;
          if (draft.error.includes("ENOENT")) {
            draft.external = null;
            draft.error = "";
          }
        } finally {
          if (latest()) {
            draft.loading = false;
            notify();
          }
        }
      });
      draft.reading = reading;
      return reading;
    },
    [alive, drafts, notify, root, save],
  );
  useEffect(() => {
    if (!root) return;
    for (const key of closingViews) {
      if (!tabs.some((tab) => tab.key === key)) closingViews.delete(key);
    }
    for (const tab of tabs) {
      if (!isMarkdown(tab.path) || closingViews.has(tab.key)) continue;
      let draft = drafts.get(tab.path!);
      if (!draft) {
        draft = createDraft(tab.path!);
        drafts.set(tab.path!, draft);
      }
      if (!draft.views.size && (!draft.file || draft.restored)) {
        draft.loading = true;
        void sync(draft);
      }
      if (!draft.views.has(tab.key)) {
        draft.views.set(tab.key, {
          mode: tab.markdown?.mode ?? (draft.restored ? "edit" : "read"),
          scroll: tab.markdown?.scroll ?? 0,
          readScroll: tab.markdown?.readScroll ?? 0,
          cursor: tab.markdown?.cursor ?? 0,
          selectionAnchor: tab.markdown?.selectionAnchor,
        });
        notify();
      }
    }
  }, [root, tabs, drafts, closingViews, notify, sync]);

  useEffect(
    () =>
      window.desktop.guardResultWrite((directory, target, reserve) => {
        if (!alive() || directory !== root) return false;
        const key = target.toLowerCase();
        const open = [...drafts.values()].filter((draft) => draft.path.toLowerCase() === key);
        if (reserve) {
          if (
            reserved.has(key) ||
            open.some((d) => isDirty(d) || d.pendingSave || composing(d) || d.external !== undefined || d.loading)
          )
            return false;
          reserved.add(key);
          flushSync(render);
        } else {
          void Promise.all(open.map((d) => sync(d))).finally(() => {
            reserved.delete(key);
            if (alive()) render();
          });
        }
        return true;
      }),
    [alive, drafts, reserved, root, sync],
  );

  function changed(draft: MarkdownDraft) {
    if (!alive() || drafts.get(draft.path) !== draft) return;
    draft.restored = false;
    scheduleSave(draft, save);
    notify();
  }
  useEffect(
    () => () => {
      for (const draft of drafts.values()) clearTimeout(draft.saveTimer);
    },
    [drafts],
  );
  useEffect(() => {
    if (session?.managed) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if ([...drafts.values()].some((d) => isDirty(d) || d.pendingSave || composing(d))) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [drafts, session]);

  async function flush(path?: string) {
    const selected = path ? [drafts.get(path)].filter((d): d is MarkdownDraft => !!d) : [...drafts.values()];
    if (selected.some((draft) => draft.restored && isDirty(draft))) return false;
    await Promise.all(
      selected.map(async (draft) => {
        do {
          await save(draft);
        } while (!draft.error && canSave(draft));
      }),
    );
    return !selected.some((draft) => isDirty(draft) || draft.pendingSave || composing(draft));
  }
  function resume(draft: MarkdownDraft) {
    if (alive() && draft.views.size && drafts.get(draft.path) === draft) scheduleSave(draft, save);
  }

  async function settle(path?: string) {
    const selected = [...drafts.values()].filter((d) => !path || d.path === path);
    for (const draft of selected) clearTimeout(draft.saveTimer);
    await Promise.all(selected.flatMap((d) => (d.pendingSave ? [d.pendingSave] : [])));
    for (const draft of selected) clearTimeout(draft.saveTimer);
    if (selected.some(composing)) {
      selected.forEach(resume);
      notifySaving("请等输入完成后再关闭。");
      return false;
    }
    return true;
  }
  async function mayLeave(path?: string) {
    if (session?.managed) {
      if (!(await settle(path))) return false;
      const leave = (await session.flush()) || (alive() && (await confirmDiscard("workspace")));
      drafts.forEach(resume);
      return leave && alive();
    }
    if (await flush(path)) return true;
    const selected = path ? [drafts.get(path)].filter((d): d is MarkdownDraft => !!d) : [...drafts.values()];
    if (selected.some((d) => d.pendingSave || composing(d))) {
      notifySaving("请等输入或保存完成后再关闭。");
      return false;
    }
    return !selected.some(isDirty) || (await confirmDiscard("markdown"));
  }
  return {
    drafts,
    reserved,
    unsavedDrafts: store.current.unsavedDrafts,
    changeMode(view: MarkdownView, mode: MarkdownView["mode"]) {
      view.mode = mode;
      render();
    },
    open(path: string, file: MarkdownFile) {
      if (!drafts.has(path)) drafts.set(path, createDraft(path, file));
    },
    reload: (paths?: ReadonlySet<string>) => {
      for (const draft of drafts.values()) {
        if (draft.views.size && (!paths || paths.has(draft.path))) void sync(draft);
      }
    },
    changed,
    save,
    sync,
    async verify(draft: MarkdownDraft) {
      let pending = sync(draft);
      for (;;) {
        const ok = await pending;
        if (!draft.reading || draft.reading === pending) return ok;
        pending = draft.reading;
      }
    },
    flush,
    mayLeave,
    settle,
    resume,
    async close(key: string, path: string, keep: boolean) {
      const draft = drafts.get(path);
      if (!draft || closingViews.has(key)) return true;
      if (!session?.managed && draft.views.size === 1 && !(await mayLeave(path))) return false;
      // An effect for the previous tab list can run before the workspace commits the close.
      closingViews.add(key);
      if (!draft.views.delete(key) || draft.views.size) return true;
      clearTimeout(draft.saveTimer);
      if (keep && isDirty(draft)) draft.restored = true;
      else drafts.delete(path);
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
