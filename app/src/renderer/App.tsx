import { CopyDraft, DraftCloseDialog, type CloseRequest, type CloseChoice } from "./DraftDialogs";
import type { WorkspaceDraft } from "../shared/workspace";
import { referencePath, type PdfReferenceChoice, type PreparedPdfReference } from "../shared/pdf-reference";
import type { DraftOwner } from "./workspace-drafts";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  FileText,
  FileSearch,
  Folder,
  FolderOpen,
  Home,
  Network,
  Pencil,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import type {
  Command,
  CreateInput,
  CreatedPdfProject,
  PdfUploadConfirmation,
  Preferences,
  Project,
  ProjectChange,
  OpenedProject,
  MarkdownFile,
  PdfSource,
} from "../shared/contracts";
import { FullReader, readPaper } from "./reader/FullReader";
import { DocumentPane, FilePreview, OpenDocument, PaneDivider } from "./DocumentPane";
import {
  activeTab,
  focusedPane,
  newTab,
  openDestination,
  singlePane,
  workspaceReducer,
  type Destination,
  type DocumentAddress,
  type Pane,
  type PaneId,
  type TabPlacement,
  type WorkspaceTab,
} from "./workspace";
import { usePanelLayout } from "./usePanelLayout";
import { DocumentActions } from "./DocumentTabs";
import { PdfReader } from "./PdfReader";
import { MarkdownDocument } from "./MarkdownDocument";
import { AgentPanel } from "./AgentPanel";
import { SessionDrafts } from "./session-drafts";
import type { ParsingSettings, PdfParseTaskRecord } from "../shared/parsing";
import { WorkspaceSession, type WorkspaceWarning } from "./workspace-session";
import { WorkspaceRecoveryDialog } from "./WorkspaceRecoveryDialog";
import type { WorkspaceRecovery } from "../shared/workspace";
import { AgentSettingsForm } from "./AgentSettingsForm";
import { ProductSkillsForm } from "./ProductSkillsForm";
import { ParsingSettingsForm } from "./ParsingSettingsForm";
import { useMarkdownDocuments, isDirty, isMarkdown, type MarkdownDraft } from "./useMarkdownDocuments";
import type { ResultCard, ResultLocation, ResultOpenPosition } from "../shared/results";
import { hasMarkdownOccurrence } from "../shared/markdown-references";
import { Button, IconButton } from "./ui/Button";
import { Dialog as Modal } from "./ui/Dialog";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { Field } from "./ui/Field";
import { EmptyState, InlineMessage } from "./ui/Feedback";
import { pdfRecoveryAction, PdfTaskStatus, runPdfImport } from "./PdfTaskStatus";
import { ArxivProjectDialog, type ArxivRecovery } from "./ArxivProjectDialog";
import { TranslationTargetField, type TranslationTarget } from "./TranslationTarget";
import { chooseProjectPath, ProjectLocation } from "./ProjectLocation";
import "./home.css";

const desktop = window.desktop;
const settingsPages = [
  { id: "projects", title: "工程文件夹", icon: Folder },
  { id: "results", title: "成果打开位置", icon: BookOpen },
  { id: "agent", title: "Agent 模型", icon: Sparkles },
  { id: "search", title: "Agent 网络搜索", icon: Search },
  { id: "skills", title: "产品 Skill", icon: FileText },
  { id: "parsing", title: "解析模型", icon: FileSearch },
  { id: "proxy", title: "代理配置", icon: Network },
] as const;
type SettingsPage = (typeof settingsPages)[number]["id"];
interface Opening {
  key: string;
  request: number;
  paper?: Awaited<ReturnType<typeof readPaper>>;
  text?: string | null;
}

interface OpeningPdf {
  tab: Extract<WorkspaceTab, { kind: "file" }>;
  source: PdfSource;
  target?: Destination;
  finish: (error?: string) => void;
}

interface PdfRecovery {
  root: string;
  sourceSnapshotId: string;
  task?: PdfParseTaskRecord;
  taskError?: string;
  operationId?: string;
}

function original(path: string): DocumentAddress {
  return path ? { kind: "file", path } : { kind: "paper" };
}

async function pendingPdf(root: string, sourceSnapshotId: string): Promise<PdfRecovery> {
  try {
    const tasks = await desktop.query({ type: "corePdfTasks", root });
    const task = tasks.find((entry) => entry.parentSourceSnapshotId === sourceSnapshotId);
    return { root, sourceSnapshotId, ...(task ? { task } : {}) };
  } catch (error) {
    return { root, sourceSnapshotId, taskError: (error as Error).message || "读取任务记录失败。" };
  }
}

type Dialog =
  | { type: "arxiv"; recovery?: ArxivRecovery; registeredRoot?: string }
  | {
      type: "create";
      language: TranslationTarget;
      source: string;
      parent: string;
      name: string;
      makeDefault: boolean;
    }
  | { type: "note"; name: string }
  | { type: "move"; path: string; destination: string };

interface ConfirmationRequest {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
}

export function App() {
  const [preferences, setPreferences] = useState<Preferences>({
    defaultFolder: null,
    recent: [],
  });
  const [openedProject, setOpenedProject] = useState<{ project: Project; session: WorkspaceSession } | null>(null);
  const project = openedProject?.project ?? null;
  const session = openedProject?.session ?? null;
  const workspaceSession = useRef<WorkspaceSession | null>(null);
  const updateProject = useCallback((project: Project, owner: WorkspaceSession) => {
    setOpenedProject((current) => (current?.session === owner ? { project, session: owner } : current));
  }, []);
  const [workspace, dispatch] = useReducer(workspaceReducer, undefined, () => singlePane());
  const { panes, focused, ratio } = workspace;
  const current = activeTab(focusedPane(workspace));
  const tabs = useMemo(() => panes.flatMap((pane) => pane.tabs), [panes]);
  const toLeft = panes[1]?.id === focused;
  const [navigation, setNavigation] = useState<"reading" | "files">("reading");
  const filesButton = useRef<HTMLButtonElement>(null);
  const layout = usePanelLayout();
  const { left, right, setLeft, setRight } = layout;
  const [settings, setSettingsState] = useState<SettingsPage | null>(null);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const navigationRequest = useRef(0);
  const pendingResult = useRef<((change: ProjectChange) => void) | null>(null);
  const [loading, setLoading] = useState<{ id: PaneId; pdf?: OpeningPdf } | null>(null);
  const [comparison, setComparison] = useState<{ operationId: string; kind: PdfReferenceChoice["kind"] }>();
  function nextRequest() {
    pendingResult.current = null;
    if (comparison?.kind === "auto") {
      void desktop
        .invoke({ type: "coreTaskCancel", operationId: comparison.operationId })
        .catch((error: Error) => setError(error.message));
    }
    setComparison(undefined);
    setLoading(null);
    return ++navigationRequest.current;
  }
  const opening = useRef<Opening | null>(null);
  const tabFocus = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    opening.current = null;
    tabFocus.current = undefined;
  }, [panes]);
  const [confirmation, setConfirmation] = useState<ConfirmationRequest | null>(null);
  const confirmationReply = useRef<((confirmed: boolean) => void) | null>(null);
  const directoryRequest = useRef(0);
  const [readerRefresh, setReaderRefresh] = useState(0);
  const [initialLanguage, setInitialLanguage] = useState<TranslationTarget>(null);
  const [fileRefresh, setFileRefresh] = useState<Record<string, number>>({});
  const composer = useRef<HTMLTextAreaElement>(null);
  function confirmAction(request: ConfirmationRequest): Promise<boolean> {
    if (confirmationReply.current) return Promise.resolve(false);
    const { promise, resolve } = Promise.withResolvers<boolean>();
    confirmationReply.current = resolve;
    setConfirmation(request);
    return promise;
  }
  function replyConfirmation(confirmed: boolean) {
    setConfirmation(null);
    const reply = confirmationReply.current;
    confirmationReply.current = null;
    reply?.(confirmed);
  }
  async function setSettings(value: SettingsPage | null) {
    if (value === settings) return;
    if (settingsDirty) {
      const subject = settings === "skills" ? "提示词" : "设置";
      const confirmed = await confirmAction({
        title: "未保存的" + subject,
        description: `离开后会丢弃尚未保存的${subject}修改。确定离开吗？`,
        confirmLabel: "放弃并离开",
      });
      if (!confirmed) return;
    }
    nextRequest();
    setSettingsState(value);
  }
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const dialogInput = useRef<HTMLInputElement>(null);
  const dialogReturnFocus = useRef<HTMLElement | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pdf, setPdf] = useState<PdfRecovery | { sourceSnapshotId: string } | null>(null);
  const pdfRecovery = pdf && "root" in pdf ? pdf : null;
  const [creating, setCreating] = useState<string | null>(null);
  const [uploadConfirms, setUploadConfirms] = useState<PdfUploadConfirmation[]>([]);
  const dismissUpload = useCallback((confirmationId: string) => {
    setUploadConfirms((queue) => queue.filter((entry) => entry.confirmationId !== confirmationId));
  }, []);
  useEffect(
    () =>
      desktop.watchPdfUploadConfirm(
        (confirmation) =>
          // 按 confirmationId 排队，不覆盖并发请求；重复投递去重。
          setUploadConfirms((queue) =>
            queue.some((entry) => entry.confirmationId === confirmation.confirmationId)
              ? queue
              : [...queue, confirmation],
          ),
        dismissUpload,
      ),
    [dismissUpload],
  );
  const uploadConfirm = uploadConfirms[0] ?? null;
  const replyUpload = (confirmed: boolean) => {
    if (!uploadConfirm) return;
    const { operationId, confirmationId } = uploadConfirm;
    dismissUpload(confirmationId);
    void desktop
      .replyPdfUploadConfirm({ operationId, confirmationId, confirmed })
      .catch((e) => setError((e as Error).message));
  };
  const root = project?.root;
  function closeProject(previous: string) {
    void desktop.invoke({ type: "closeProject", root: previous }).catch((error) => {
      if (!workspaceSession.current) setError(error.message);
    });
  }
  const [closeRequest, setCloseRequest] = useState<CloseRequest>();
  const [copies, setCopies] = useState<WorkspaceDraft[]>();
  async function prepareClose(
    target: DraftOwner,
    mode: "dismiss" | "return" = "dismiss",
  ): Promise<CloseChoice | "failed"> {
    let choice: CloseChoice = "keep";
    if (mode === "dismiss") {
      const { promise, resolve } = Promise.withResolvers<CloseChoice>();
      setCloseRequest({ target, reply: resolve });
      choice = await promise;
    }
    try {
      if (choice === "cancel" || workspaceSession.current !== session) return "cancel";
      if (session?.managed && !(await session.flush(choice === "discard" ? target : undefined))) return "failed";
      return choice;
    } finally {
      if (mode === "dismiss") setCloseRequest(undefined);
    }
  }
  useEffect(() => {
    const protect = (event: BeforeUnloadEvent) => {
      if (settingsDirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [settingsDirty]);
  const documents = useMarkdownDocuments(
    session,
    tabs,
    (scope) =>
      confirmAction(
        scope === "workspace"
          ? {
              title: "工作区未能保存",
              description: "离开会丢失尚未保存的更改。可以先继续编辑，复制草稿或重试保存。",
              confirmLabel: "仍然离开",
            }
          : {
              title: "放弃未保存的编辑",
              description: "有未保存的编辑。确定放弃这些编辑并离开吗？",
              confirmLabel: "放弃并离开",
            },
      ),
    setError,
  );
  const flushWindow = useEffectEvent(() => documents.mayLeave());
  useEffect(() => {
    if (session?.managed) return desktop.watchWindowClose(() => flushWindow());
  }, [session]);
  const [workspaceWarning, setWorkspaceWarning] = useState<WorkspaceWarning>();
  const [workspaceChoice, setWorkspaceChoice] = useState<OpenedProject>();
  const agentViews = useRef(new Map<string, SessionDrafts>());
  function sessionDrafts(directory: string) {
    let drafts = agentViews.current.get(directory);
    if (!drafts) {
      drafts = new SessionDrafts();
      agentViews.current.set(directory, drafts);
    }
    return drafts;
  }
  useLayoutEffect(() => {
    session?.update(workspace);
  }, [session, workspace]);

  const run = useCallback(
    async <T,>(operation: () => Promise<T>): Promise<T | undefined> => {
      setError("");
      setBusy(true);
      try {
        return await operation();
      } catch (e) {
        setError((e as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
      } finally {
        setBusy(false);
      }
    },
    [setError],
  );
  const reloadPreferences = () => desktop.query({ type: "preferences" }).then(setPreferences);
  useEffect(() => {
    void run(reloadPreferences);
  }, [run]);

  const refreshDirectory = useCallback(
    async (directory: string) => {
      const owner = workspaceSession.current;
      if (owner?.root !== directory) return;
      const id = ++directoryRequest.current;
      try {
        const next = await desktop.query({ type: "refresh", root: directory });
        if (id === directoryRequest.current) updateProject(next, owner);
      } catch (error) {
        if (id === directoryRequest.current && workspaceSession.current === owner) setError((error as Error).message);
      }
    },
    [setError, updateProject],
  );

  const applyChanges = useEffectEvent((directory: string, changes: ProjectChange[]) => {
    if (directory !== root) return;
    const paths = new Set<string>();
    let recover = false;
    let listing = false;
    for (const change of changes) {
      pendingResult.current?.(change);
      switch (change.kind) {
        case "error":
          setError(change.message);
          break;
        case "recover":
          recover = true;
          break;
        case "current":
          if (comparison || loading?.pdf?.tab.pair) {
            nextRequest();
            setError("正文已更新，请重新打开对照 PDF。");
          }
          for (const tab of tabs) if (tab.kind === "file" && tab.pair) paths.add(tab.path);
          break;
        case "translation":
          dispatch({ type: "translation", revisionId: change.revisionId, language: change.language });
          break;
        case "directory":
          listing = true;
          for (const path of change.paths) {
            for (const tab of tabs) {
              if (tab.path?.startsWith(path + "/")) paths.add(tab.path);
            }
          }
          break;
        case "document":
          paths.add(change.path);
          break;
      }
    }
    if (recover || listing) void refreshDirectory(directory);
    if (recover || paths.size) {
      documents.reload(recover ? undefined : paths);
      const affected = tabs.flatMap(({ path }) =>
        path && !isMarkdown(path) && (recover || paths.has(path)) ? [path] : [],
      );
      if (affected.length)
        setFileRefresh((old) => {
          const next = { ...old };
          for (const path of affected) next[path] = (old[path] ?? 0) + 1;
          return next;
        });
    }
  });

  useEffect(() => {
    if (!root) return;
    const stop = desktop.watchProject(root, (changes) => applyChanges(root, changes));
    return () => {
      stop();
      closeProject(root);
    };
  }, [root]);

  const refresh = () => {
    if (!root) return;
    documents.reload();
    setReaderRefresh((value) => value + 1);
    void run(() => refreshDirectory(root));
  };
  const refreshOnFocus = useEffectEvent(() => {
    if (!busy && !creating) refresh();
  });
  useEffect(() => {
    const onFocus = () => refreshOnFocus();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  function focusPane(id: PaneId) {
    if (layout.overlay && right) setRight(false);
    if (id === focused) return;
    nextRequest();
    dispatch({ type: "focus", id });
  }
  function selectTab(id: PaneId, tab: WorkspaceTab) {
    nextRequest();
    if (layout.overlay) setRight(false);
    dispatch({ type: "activate", id, tab });
  }
  function moveTab(key: string, to: TabPlacement) {
    if (to.kind !== "reorder" || panes.some((pane) => pane.active === key)) tabFocus.current = nextRequest();
    dispatch({ type: "move", key, to });
  }

  async function comparePdf(pane: Pane, choice: PdfReferenceChoice, baseRevision: string) {
    if (!root || !session || session !== workspaceSession.current) return;
    const request = nextRequest();
    const operationId = crypto.randomUUID();
    setComparison({ operationId, kind: choice.kind });
    setError("");
    try {
      const prepared = await desktop.invoke<PreparedPdfReference | null>({
        type: "corePdfReference",
        root,
        operationId,
        choice,
        baseRevision,
      });
      if (request !== navigationRequest.current || session !== workspaceSession.current || !prepared) return;
      const { reference, source } = prepared;
      await openDocument(
        { kind: "file", path: referencePath(reference), pair: { paperKey: pane.active, reference } },
        pane.id,
        true,
        { compared: source },
      );
    } catch (error) {
      if (request === navigationRequest.current && session === workspaceSession.current) {
        const message = (error as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, "");
        setError(`无法打开对照 PDF。${message}`);
      }
    } finally {
      if (request === navigationRequest.current) setComparison(undefined);
    }
  }

  async function openDocument(
    address: DocumentAddress,
    source: PaneId,
    side: boolean | "new" = false,
    destination?:
      | { location: ResultLocation }
      | { compared: PdfSource }
      | { page: number }
      | { url: string; source?: { draft: MarkdownDraft; text: string } },
  ) {
    if (!root || !session || session !== workspaceSession.current) return;
    const request = nextRequest();
    const valid = () => request === navigationRequest.current && session === workspaceSession.current;
    const { id, tab: existing } = openDestination(workspace, source, address, side);
    setLoading({ id });
    const tab = existing ?? newTab(address, side === "new");
    const saved = session.positions;
    const origin = panes.find((pane) => pane.id === source)!.active;
    const ready: Opening = { key: tab.key, request };
    try {
      let target: Destination | undefined = destination && "page" in destination ? destination : undefined;
      const sourceLink = destination && "url" in destination ? destination.source : undefined;
      const sourceDraft = sourceLink?.draft;
      const sourceText = sourceLink?.text;
      const sourcePath = sourceDraft?.path;
      const checkSource = async () => {
        if (!sourceDraft) return;
        if (
          !(await documents.verify(sourceDraft)) ||
          sourceDraft.path !== sourcePath ||
          sourceDraft.text !== sourceText
        )
          throw new Error("成果内容已变化，无法确认该处引用。");
        return sourceDraft.external ?? sourceDraft.file;
      };
      const confirmResult = async <T extends MarkdownFile | undefined>(
        url: string,
        result: Pick<ResultCard, "view"> & { revisionId: string },
        path: string | undefined,
        read: () => Promise<T>,
      ) => {
        let documentChanged = false;
        let revisionChanged = false;
        pendingResult.current = (change) => {
          if (
            change.kind === "recover" ||
            (change.kind === "document" && path === change.path) ||
            (change.kind === "directory" && change.paths.some((item) => path?.startsWith(item + "/")))
          )
            documentChanged = true;
          if (
            (change.kind === "current" && change.revisionId !== result.revisionId) ||
            (change.kind === "translation" &&
              change.revisionId === result.revisionId &&
              change.language === result.view?.language)
          )
            revisionChanged = true;
        };
        const file = await read();
        if (!valid()) return file;
        do {
          documentChanged = false;
          if (result.view) {
            const current = await desktop.query({ type: "coreResolveAnchorLink", root, url });
            if (current.revisionId !== result.revisionId) throw new Error("正文已更新，请重新定位。");
          }
          const { currentRevision } = await desktop.query({
            type: "projectHead",
            root,
            expectedMarkdown: path && file ? { path, version: file.version } : undefined,
          });
          if (revisionChanged || currentRevision !== result.revisionId) throw new Error("正文已更新，请重新定位。");
        } while (documentChanged && valid());
        return file;
      };
      const finish = (error?: string) => {
        if (!valid()) return;
        setLoading(null);
        if (error) {
          setError(`无法打开${tab.title}。${error}`);
          return;
        }
        setError("");
        if (layout.overlay) setRight(false);
        const keepFocus = !!destination && "compared" in destination;
        if (!keepFocus) opening.current = ready;
        dispatch({ type: "activate", id, tab, target, keepFocus });
      };
      const visible = panes.some((pane) => pane.active === tab.key);
      if (destination && "location" in destination && tab.kind === "file") {
        const path = tab.path;
        const draft = documents.drafts.get(path);
        const read = async (): Promise<MarkdownFile> => {
          if (!draft) return desktop.query({ type: "readMarkdown", root, path });
          if (
            !(await documents.verify(draft)) ||
            documents.drafts.get(path) !== draft ||
            !draft.file ||
            [...draft.views.values()].some((view) => view.composition)
          )
            throw new Error("无法确认当前成果内容，请完成编辑后重试。");
          return { version: (draft.external ?? draft.file).version, text: draft.text };
        };
        const { text } = await read();
        if (!valid()) return;
        const { location } = destination;
        const resolved = await desktop.query({
          type: "coreResolveAnchorLink",
          root,
          url: location.url,
          occurrence: { text, location },
        });
        if (!valid()) return;
        const { occurrence } = resolved;
        if (!occurrence || !hasMarkdownOccurrence(text, occurrence)) throw new Error("无法确认该处引用。");
        const latest = await confirmResult(location.url, resolved, path, read);
        if (!valid()) return;
        if (latest.text !== text || (draft && draft.text !== text) || documents.drafts.get(path) !== draft)
          throw new Error("成果内容已变化，无法确认该处引用。");
        if (!draft) documents.open(path, latest);
        target = { location: occurrence, text };
      } else if (!visible && tab.kind === "paper") {
        const { currentRevision } = await desktop.query({ type: "coreOpen", root });
        if (!valid()) return;
        if (!currentRevision) throw new Error("尚未发布正文。");
        ready.paper = await readPaper(root, currentRevision);
        if (valid() && side === "new" && saved.reader[origin]) saved.reader[tab.key] = saved.reader[origin];
      } else if (!visible && tab.kind === "file") {
        const path = tab.path;
        if (isMarkdown(path)) {
          if (!documents.drafts.has(path)) {
            const file = await desktop.query({ type: "readMarkdown", root, path });
            if (!valid()) return;
            documents.open(path, file);
          }
        } else if (/\.pdf$/i.test(path)) {
          const source =
            destination && "compared" in destination
              ? destination.compared
              : await desktop.query({ type: "readPdf", root, path, reference: tab.pair?.reference });
          if (!valid()) return;
          const position = side === "new" ? saved.pdfViews[origin] : tab.pair ? undefined : saved.pdf[path];
          if (!existing && position) saved.pdfViews[tab.key] = position;
          setLoading({ id, pdf: { tab, target, source, finish } });
          return;
        } else ready.text = await desktop.query({ type: "read", root, path });
      }
      if (!valid()) return;
      if (destination && "url" in destination) {
        await checkSource();
        if (!valid()) return;
        const result = await desktop.query({ type: "coreResolveAnchorLink", root, url: destination.url });
        if (!valid()) return;
        await confirmResult(destination.url, result, sourcePath, checkSource);
        if (!valid()) return;
        if (ready.paper && ready.paper.revisionId !== result.revisionId) throw new Error("正文已更新，请重新定位。");
        if (
          sourceDraft &&
          (sourceDraft.text !== sourceText ||
            sourceDraft.path !== sourcePath ||
            sourceDraft.external === null ||
            documents.drafts.get(sourceDraft.path) !== sourceDraft)
        )
          throw new Error("成果内容已变化，无法确认该处引用。");
        target = { result };
        session?.drafts.papers.get(tab.key)?.select(null);
      }
      if (target && "location" in target && tab.path && existing) {
        const view = documents.drafts.get(tab.path)?.views.get(tab.key);
        if (view?.mode === "edit") view.mode = "read";
      }
      finish();
    } catch (error) {
      if (!valid()) return;
      setLoading(null);
      if (destination && "url" in destination) throw error;
      const message = (error as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, "");
      setError(`无法打开${tab.title}。${message}`);
    } finally {
      if (valid()) pendingResult.current = null;
    }
  }
  function openPath(path: string, side = false, source = focused) {
    return openDocument({ kind: "file", path }, source, side);
  }

  function enter(p: OpenedProject, pending: PdfRecovery | null = null, language: TranslationTarget = null) {
    directoryRequest.current++;
    setInitialLanguage(language);
    setPdf(pending ?? (p.pdfSourceSnapshotId ? { sourceSnapshotId: p.pdfSourceSnapshotId } : null));
    nextRequest();
    setFileRefresh({});
    const session = new WorkspaceSession(
      p,
      pending ? `sources/${pending.sourceSnapshotId}/paper.pdf` : undefined,
      (warning) => {
        if (workspaceSession.current === session) setWorkspaceWarning(warning);
      },
    );
    workspaceSession.current = session;
    setOpenedProject({ project: p, session });
    setWorkspaceWarning(undefined);
    const initial = session.initial;
    if (p.workspace?.status === "ready") {
      opening.current = { key: focusedPane(initial).active, request: navigationRequest.current };
    }
    dispatch({ type: "reset", workspace: initial });
    setSettingsState(null);
    return initial.focused;
  }
  async function closeTab(key: string) {
    const request = nextRequest();
    const tab = tabs.find((t) => t.key === key);
    if (!tab) return;
    const path = tab.path;
    const paper = session?.drafts.papers.get(key);
    const draft = path ? documents.drafts.get(path) : undefined;
    const last = draft && draft.views.size === 1;
    if (last && session?.managed && !(await documents.settle(path))) return;
    const target =
      session?.managed && last && isDirty(draft) ? draft : paper?.size || paper?.sources.size ? paper : undefined;
    const choice = target ? await prepareClose(target) : "keep";
    if (choice === "cancel" || choice === "failed") {
      if (draft) documents.resume(draft);
      return;
    }
    if (workspaceSession.current !== session) return;
    if (path && !(await documents.close(key, path, choice === "keep"))) return;
    if (choice === "discard" || (!paper?.size && !paper?.sources.size)) session?.drafts.papers.delete(key);
    if (workspaceSession.current !== session) return;
    const source = focusedPane(workspace);
    const other = panes.find((pane) => pane.id !== source.id);
    if (request === navigationRequest.current && source.active === key) {
      if (source.tabs.length === 1) opening.current = { key: other?.active ?? "", request };
      else tabFocus.current = request;
    }
    dispatch({ type: "close", key });
  }
  async function openProject(folder?: string) {
    if (!(await documents.mayLeave())) return;
    dialogReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const selected = folder ?? (await chooseProjectPath("folder", setError));
    if (!selected) return;
    await run(async () => resumeProject(await desktop.invoke<OpenedProject>({ type: "open", root: selected })));
  }

  async function resumeProject(p: OpenedProject) {
    if (p.workspace?.status === "choose") {
      setWorkspaceChoice(p);
      return;
    }
    setWorkspaceChoice(undefined);
    const { core, recentWarning, pdfSourceSnapshotId } = p;
    const recovery = core?.importRecord?.arxiv;
    if (core && core.manifest.paper.currentRevision === null && recovery) {
      const pdfTasks = await desktop.query({ type: "corePdfTasks", root: core.root }).catch((error) => {
        closeProject(core.root);
        throw error;
      });
      setDialog({
        type: "arxiv",
        recovery: {
          root: core.root,
          input: recovery.reference.canonicalId,
          name: p.manifest.name,
          parent: core.root.replace(/[\\/][^\\/]+$/, ""),
          reference: recovery.reference,
          stage: recovery.stage,
          diagnostic: recovery.diagnostic ?? null,
          pdfTask: pdfTasks.find((task) => task.phase !== "candidate-complete") ?? null,
        },
      });
    } else if (pdfSourceSnapshotId && p.session.state === "recovery") {
      enter(p, await pendingPdf(p.root, pdfSourceSnapshotId));
    } else {
      enter(p);
    }
    const warning = [recentWarning, p.workspace?.status === "ready" && p.workspace.warning].filter(Boolean).join("；");
    if (warning) setError(warning);
    if (!recentWarning) await reloadPreferences();
  }
  async function newProject() {
    dialogReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!(await documents.mayLeave())) return;
    const source = await chooseProjectPath("pdf", setError);
    if (!source) return;
    setDialog({
      type: "create",
      language: null,
      source,
      name: source
        .split(/[\\/]/)
        .at(-1)!
        .replace(/\.pdf$/i, ""),
      parent: preferences.defaultFolder ?? "",
      makeDefault: !preferences.defaultFolder,
    });
  }
  function updateNewProject(fields: Partial<Extract<Dialog, { type: "create" }>>) {
    setDialog((current) => (current?.type === "create" ? { ...current, ...fields } : current));
  }
  async function newArxivProject() {
    dialogReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!(await documents.mayLeave())) return;
    setError("");
    setDialog({ type: "arxiv" });
  }
  async function finishArxivProject(root: string, parent: string, makeDefault: boolean, language: TranslationTarget) {
    const warnings: string[] = [];
    if (makeDefault) {
      try {
        await desktop.invoke({ type: "setDefault", folder: parent });
      } catch (cause) {
        warnings.push("默认工程位置未保存：" + (cause as Error).message);
      }
    }
    const p = await desktop.invoke<OpenedProject>({ type: "open", root });
    if (p.recentWarning) warnings.push(p.recentWarning);
    else await reloadPreferences().catch((cause) => warnings.push("最近工程读取失败：" + (cause as Error).message));
    enter(p, null, language);
    setDialog(null);
    if (warnings.length) setError(warnings.join("；"));
  }
  async function registerArxivRecovery(root: string) {
    const { recentWarning } = await desktop.invoke<OpenedProject>({ type: "open", root });
    setDialog((current) => (current?.type === "arxiv" ? { ...current, registeredRoot: root } : current));
    if (recentWarning) throw new Error(recentWarning);
    await reloadPreferences();
  }
  async function importPdf(pending: PdfRecovery, source: PaneId, jobId?: string) {
    const { root, sourceSnapshotId, task } = pending;
    const owner = workspaceSession.current;
    if (owner?.root !== root) return;
    if (pending.taskError) {
      setPdf(await pendingPdf(root, sourceSnapshotId));
      return;
    }
    const request = navigationRequest.current;
    const operationId = crypto.randomUUID();
    setPdf({ ...pending, operationId });
    try {
      const result = await runPdfImport({ root, operationId, sourceSnapshotId, task, jobId });
      if (owner !== workspaceSession.current) return;
      if (result.outcome === "published") {
        const opened = await desktop.invoke<OpenedProject>({ type: "open", root });
        if (owner !== workspaceSession.current) return;
        directoryRequest.current++;
        updateProject(opened, owner);
        setPdf({ sourceSnapshotId });
        if (request === navigationRequest.current) {
          nextRequest();
          dispatch({ type: "activate", id: source, tab: newTab({ kind: "paper" }) });
        }
        if (opened.recentWarning) setError(opened.recentWarning);
      } else {
        setPdf(result.outcome === "cancelled" ? pending : { root, sourceSnapshotId, task: result.task });
      }
    } catch (error) {
      setPdf(await pendingPdf(root, sourceSnapshotId));
      throw error;
    }
  }
  async function createProject(d: Extract<Dialog, { type: "create" }>) {
    const operationId = crypto.randomUUID();
    setCreating(operationId);
    await run(async () => {
      const { language, ...projectInput } = d;
      const input: CreateInput = { ...projectInput, operationId };
      const p = await desktop.invoke<CreatedPdfProject>({ type: "create", input });
      const pending = { root: p.root, sourceSnapshotId: p.pdfSourceSnapshotId };
      const source = enter(p, pending, language);
      setDialog(null);
      setCreating(null);
      if (p.recentWarning) setError(p.recentWarning);
      else await reloadPreferences().catch((error) => setError("最近工程读取失败：" + error.message));
      const config = await desktop.parsing<ParsingSettings>({ type: "settings" });
      if (config.hasKey && !config.keyError) await importPdf(pending, source);
    });
    setCreating(null);
  }
  async function update(command: Extract<Command, { type: "move" }>) {
    if (command.path !== command.destination && documents.drafts.has(command.destination)) {
      setError("目标路径已有打开的笔记，请先关闭它或选择其他路径。");
      return;
    }
    if (!(await documents.flush(command.path))) {
      setError("Markdown 自动保存尚未完成或存在冲突，暂不能移动文件。");
      return;
    }
    return run(async () => {
      const p = await desktop.invoke<Project>(command);
      if (!session || workspaceSession.current !== session) return;
      directoryRequest.current++;
      updateProject(p, session);
      return p;
    });
  }
  function retargetTabs(from: string, to: string) {
    if (!session || workspaceSession.current !== session) return;
    nextRequest();
    documents.retarget(from, to);
    const saved = session.positions.pdf;
    if (saved?.[from]) {
      saved[to] = saved[from];
      delete saved[from];
    }
    dispatch({ type: "rename", from, to });
  }
  const pdfPath = pdf ? `sources/${pdf.sourceSnapshotId}/paper.pdf` : undefined;

  function nav(label: string, address: DocumentAddress) {
    return (
      <OpenDocument
        label={label}
        selected={current?.kind === address.kind && current.path === address.path}
        toLeft={toLeft}
        onOpen={(side) => void openDocument(address, focused, side)}
      />
    );
  }

  const secondPane: Pane | undefined =
    panes[1] ?? (loading?.pdf && loading.id !== panes[0].id ? { id: loading.id, tabs: [], active: "" } : undefined);
  function renderPane(pane: Pane, index: number) {
    if (!openedProject) return null;
    const {
      project: { root, files },
      session,
    } = openedProject;
    const saved = session.positions;
    const current = activeTab(pane);
    const isFocused = focused === pane.id;
    const destination = isFocused ? pane.target : undefined;
    const ready = opening.current?.key === pane.active ? opening.current : null;
    const missingCurrent = !!current?.path && !files.some((file) => file.path === current.path && !file.directory);
    const fileBusy = busy || loading?.id === pane.id;
    const external =
      current?.kind === "file" && !current.pair && !missingCurrent && !fileBusy
        ? () => void run(() => desktop.openFile(root, current.path))
        : undefined;
    const pending = loading?.id === pane.id ? loading.pdf : undefined;
    function pdfView(tab: OpeningPdf["tab"], preparing?: OpeningPdf) {
      const { path } = tab;
      const managedOriginal = tab.pair ? tab.pair.reference.kind === "original" : path === pdfPath;
      const target = preparing ? preparing.target : pane.target;
      const paperPane = tab.pair?.paperKey
        ? panes.find((candidate) => candidate.tabs.some((item) => item.key === tab.pair?.paperKey))
        : undefined;
      const paper = paperPane?.tabs.find((item) => item.key === tab.pair?.paperKey);
      const pairing =
        paper && paperPane
          ? `配对${paperPane === panes[0] ? "左" : "右"}侧第 ${paperPane.tabs.indexOf(paper) + 1} 个页签「${paper.title}」`
          : "配对正文已关闭";
      function returnToPaper() {
        if (paper && paperPane) {
          selectTab(paperPane.id, paper);
          opening.current = { key: paper.key, request: navigationRequest.current };
        } else if (!tab.pair) void openDocument({ kind: "paper" }, pane.id);
      }
      return (
        <PdfReader
          key={tab.key}
          active={!preparing && isFocused}
          root={root}
          path={path}
          initialSource={preparing?.source}
          onOpened={preparing?.finish}
          managedOriginal={managedOriginal}
          reference={tab.pair?.reference}
          pairing={pairing}
          paperKey={paper?.key}
          target={target && "page" in target ? target : undefined}
          onReturn={paper || (!tab.pair && managedOriginal && !pdfRecovery) ? returnToPaper : undefined}
          revision={`${readerRefresh}/${fileRefresh[path] ?? 0}`}
          position={saved.pdfViews[tab.key]}
          onPosition={(position) => {
            if (!preparing) session.savePdf(tab, position);
          }}
        />
      );
    }
    function contentView(readerToolbar: HTMLDivElement | null) {
      if (!current) return <EmptyState>尚未打开文档</EmptyState>;
      if (current.kind === "paper") {
        const id = JSON.stringify([root, current.key]);
        const drafts = session.drafts.paper(current.key);
        return (
          <FullReader
            key={id}
            active={isFocused}
            initial={ready?.paper}
            drafts={drafts}
            prepareClose={prepareClose}
            toolbarHost={readerToolbar}
            onClose={() => void closeTab(current.key)}
            onNewView={() => void openDocument(current, pane.id, "new")}
            onReference={(choice, revisionId) => void comparePdf(pane, choice, revisionId)}
            root={root}
            epoch={readerRefresh}
            initialLanguage={initialLanguage}
            onInitialLanguageRead={() => setInitialLanguage(null)}
            onModelSettings={() => void setSettings("agent")}
            originalPdf={
              pdf && pdfPath && !pdfRecovery
                ? {
                    sourceSnapshotId: pdf.sourceSnapshotId,
                    open: (page) => void openDocument(original(pdfPath), pane.id, false, { page }),
                  }
                : undefined
            }
            unsavedDrafts={documents.unsavedDrafts}
            onOpenResult={(card, location, position) => {
              const preferred =
                card.kind === "note" || card.kind === "explanation" ? preferences.resultOpen?.[card.kind] : undefined;
              void openDocument({ kind: "file", path: card.path }, pane.id, (position ?? preferred) === "side", {
                location,
              });
            }}
            resultTarget={pane.target && "result" in pane.target ? pane.target.result : undefined}
            onLocateResult={(card) =>
              void openDocument({ kind: "paper" }, pane.id, false, { url: card.occurrences[0].url }).catch(
                (error: Error) => setError(error.message),
              )
            }
            savedPosition={saved.reader[current.key] ?? null}
            onPosition={(position) => session.saveReader(current.key, position)}
            onAsk={(action) => {
              sessionDrafts(root).ask(action);
              setRight(true);
              const request = navigationRequest.current;
              requestAnimationFrame(() => {
                if (workspaceSession.current === session && request === navigationRequest.current)
                  composer.current?.focus();
              });
            }}
          />
        );
      }
      if (current.path && isMarkdown(current.path)) {
        const draft = documents.drafts.get(current.path);
        const view = draft?.views.get(current.key);
        return draft && view ? (
          <MarkdownDocument
            key={JSON.stringify([root, current.key])}
            pane={view}
            savingResult={documents.reserved.has(draft.path.toLowerCase())}
            root={root}
            draft={draft}
            onChange={() => documents.changed(draft)}
            onSave={() => void documents.save(draft)}
            onResolve={async (action) => {
              const external = draft.external;
              const text = draft.text;
              if (!external) return;
              const overwrite = action === "save";
              const confirmed = await confirmAction({
                title: overwrite ? "覆盖磁盘文件" : "丢弃未保存的编辑",
                description: overwrite
                  ? `用当前草稿覆盖 ${draft.path} 的磁盘内容？所有视图都会使用这份草稿。`
                  : `丢弃 ${draft.path} 的草稿？所有视图都会重新读取磁盘内容。`,
                confirmLabel: overwrite ? "确认覆盖" : "确认丢弃",
                cancelLabel: "继续编辑",
              });
              if (!confirmed || draft.text !== text) return;
              if (overwrite) await documents.save(draft, external);
              else await documents.sync(draft, external);
            }}
            onRetry={() => {
              void documents.sync(draft);
              void refreshDirectory(root);
            }}
            onOtherFile={() => {
              focusPane(pane.id);
              setLeft(true);
              setNavigation("files");
              requestAnimationFrame(() => filesButton.current?.focus());
            }}
            onClose={() => void closeTab(current.key)}
            onOpen={(path) => void openPath(path, false, pane.id)}
            onPaperLink={(url, text) =>
              openDocument({ kind: "paper" }, pane.id, false, { url, source: { draft, text } })
            }
            target={destination && "location" in destination ? destination : undefined}
            onMode={(mode) => documents.changeMode(view, mode)}
            onPosition={() => session.save()}
          />
        ) : (
          <EmptyState>正在读取文档…</EmptyState>
        );
      }
      if (current.kind === "file") {
        const path = current.path;
        if (/\.pdf$/i.test(path) && (current.pair || !missingCurrent || path === pdfPath)) return pdfView(current);
        const revision = `${readerRefresh}/${fileRefresh[path] ?? 0}`;
        return (
          <FilePreview
            root={root}
            path={path}
            missing={missingCurrent}
            initial={ready?.text}
            revision={revision}
            onExternal={external}
            onError={setError}
          />
        );
      }
      const paths = files.filter((file) => !file.directory && file.path.startsWith("notes/")).map((file) => file.path);
      return (
        <article className="article">
          <h1>{current.title}</h1>
          {paths.length ? (
            paths.map((path) => (
              <OpenDocument
                key={path}
                label={path.split("/").at(-1)!}
                path={path}
                inNotes
                toLeft={index === 1}
                onOpen={(side) => void openPath(path, side, pane.id)}
              />
            ))
          ) : (
            <EmptyState>尚无{current.title}</EmptyState>
          )}
        </article>
      );
    }
    return (
      <DocumentPane
        key={pane.id}
        pane={pane}
        label={index ? "右侧窗格" : "左侧窗格"}
        otherSide={panes[1] ? (index ? "left" : "right") : undefined}
        focused={isFocused}
        focusRequest={ready?.request}
        tabFocus={isFocused ? tabFocus.current : undefined}
        drafts={documents.drafts}
        onFocus={() => focusPane(pane.id)}
        onSelect={(tab) => selectTab(pane.id, tab)}
        onMove={moveTab}
        onClose={closeTab}
        pending={pending ? { tab: pending.tab, content: pdfView(pending.tab, pending) } : undefined}
        actions={
          <div className="toolbar-actions">
            {current?.kind === "notes" && (
              <Button
                onClick={() => {
                  setError("");
                  setDialog({ type: "note", name: "新笔记.md" });
                }}
              >
                <Plus /> 新建笔记
              </Button>
            )}
            {current?.kind === "file" && !current.pair && current.path !== pdfPath && !missingCurrent && (
              <IconButton
                label="改名或移动"
                disabled={fileBusy}
                onClick={() => {
                  setError("");
                  setDialog({ type: "move", path: current.path, destination: current.path });
                }}
              >
                <Pencil />
              </IconButton>
            )}
            {current && current.kind !== "paper" && (
              <DocumentActions
                onExternal={external}
                onNewView={
                  current.kind === "file" &&
                  (isMarkdown(current.path) || /\.pdf$/i.test(current.path)) &&
                  (current.pair || !missingCurrent) &&
                  !fileBusy
                    ? () => void openDocument({ kind: "file", path: current.path, pair: current.pair }, pane.id, "new")
                    : undefined
                }
                onClose={() => void closeTab(current.key)}
              />
            )}
          </div>
        }
        recovery={
          pdfRecovery &&
          (current?.path === pdfPath ||
            (pdfRecovery.operationId && isFocused && !panes.some((pane) => activeTab(pane)?.path === pdfPath))) && (
            <PdfRecoveryBar
              key={pdfRecovery.root}
              pending={pdfRecovery}
              busy={busy}
              onResume={(jobId) => void run(() => importPdf(pdfRecovery, pane.id, jobId))}
              onSettings={() => void setSettings("parsing")}
              onStop={(operationId) =>
                void desktop.invoke({ type: "coreArxivCancel", operationId }).catch((error) => setError(error.message))
              }
            />
          )
        }
      >
        {contentView}
      </DocumentPane>
    );
  }

  return (
    <>
      <header className="top">
        {project && !settings && (
          <IconButton label={left ? "收起左侧栏" : "展开左侧栏"} aria-expanded={left} onClick={() => setLeft(!left)}>
            <PanelLeft />
          </IconButton>
        )}
        <BookOpen className="tw:text-accent-ink" />
        <span className="tw:font-semibold tw:text-text">Paper30Min</span>
        <span className="tw:text-muted">/</span>
        <span>{settings ? "设置" : project ? "工作台" : "本地工程"}</span>
        <span className="tw:flex-1" />
        {project && !settings && (
          <>
            <span className="tw:text-[11px] tw:text-muted tw:max-[641px]:hidden">本地工程</span>
            <IconButton
              label={right ? "收起 Agent" : "展开 Agent"}
              aria-expanded={right}
              onClick={() => {
                setRight(!right);
                if (!right && layout.overlay) requestAnimationFrame(() => composer.current?.focus());
              }}
            >
              <PanelRight />
            </IconButton>
          </>
        )}
      </header>
      {project && session && !settings && (
        <>
          <div className="tw:flex tw:max-h-28 tw:shrink-0 tw:flex-wrap tw:gap-2 tw:overflow-auto tw:px-3 tw:empty:hidden">
            {Array.from(session.drafts.papers, ([key, drafts]) =>
              !workspace.recent.includes(key) && (drafts.size || drafts.sources.size) ? (
                <InlineMessage key={key}>
                  <Button
                    onClick={() => {
                      nextRequest();
                      if (!drafts.selectedTarget()) drafts.select(drafts.targets().next().value ?? null);
                      dispatch({ type: "activate", id: focused, tab: { ...newTab({ kind: "paper" }), key } });
                    }}
                  >
                    找回原文草稿 · {drafts.get(drafts.targets().next().value ?? "")?.text.slice(0, 22) || "来源冲突"}
                  </Button>
                </InlineMessage>
              ) : null,
            )}
            {Array.from(documents.drafts.values(), (draft) =>
              !tabs.some((t) => t.path === draft.path) && isDirty(draft) ? (
                <InlineMessage key={draft.id}>
                  <Button onClick={() => void openPath(draft.path)}>找回草稿 · {draft.path}</Button>
                </InlineMessage>
              ) : null,
            )}
          </div>
          {comparison && (
            <InlineMessage className="notice">
              正在准备对照 PDF…
              {comparison.kind === "auto" && (
                <Button
                  onClick={() => {
                    nextRequest();
                    setError("已取消 PDF 下载或打开操作。");
                  }}
                >
                  取消下载
                </Button>
              )}
            </InlineMessage>
          )}
          {!!session.drafts.damaged.length && (
            <InlineMessage variant="error" className="notice">
              部分草稿格式损坏，无法直接恢复。
              <Button onClick={() => setCopies(session.drafts.damaged)}>查看可复制内容</Button>
            </InlineMessage>
          )}
        </>
      )}
      {closeRequest && <DraftCloseDialog request={closeRequest} />}
      {copies && (
        <Modal open title="取回草稿" onClose={() => setCopies(undefined)}>
          <div className="tw:grid tw:max-h-[55vh] tw:gap-3 tw:overflow-auto">
            {copies.map((item) => (
              <CopyDraft key={item.id} draft={item} />
            ))}
          </div>
        </Modal>
      )}
      {project && workspaceWarning && (
        <InlineMessage variant="error" className="notice">
          <span className="tw:min-w-0 tw:flex-1 tw:py-1">{workspaceWarning.message}</span>
          {session?.drafts.hasContent && (
            <Button
              onClick={() =>
                void session.drafts
                  .snapshot({ ...workspace, ...session.positions }, { copyOnly: true })
                  .then(setCopies, (e) => setError((e as Error).message))
              }
            >
              查看可复制内容
            </Button>
          )}
          {workspaceWarning.retry && <Button onClick={() => workspaceSession.current?.save()}>重试保存</Button>}
        </InlineMessage>
      )}
      {error && !workspaceChoice && (!dialog || dialog.type === "arxiv") && (
        <InlineMessage variant="error" className="notice">
          <span className="tw:min-w-0 tw:flex-1 tw:py-1">{error}</span>
          <IconButton label="关闭错误提示" className="tw:sticky tw:top-0" onClick={() => setError("")}>
            <X />
          </IconButton>
        </InlineMessage>
      )}
      {settings ? (
        <section className="settings-workspace">
          <aside className="settings-nav">
            <button className="nav" onClick={() => setSettings(null)}>
              <ArrowLeft /> 返回{project ? "工作台" : "工程"}
            </button>
            <div className="section-label">设置</div>
            {settingsPages.map(({ id, title, icon: Icon }) => (
              <button
                key={id}
                className="nav"
                aria-current={settings === id ? "page" : undefined}
                onClick={() => setSettings(id)}
              >
                <Icon />
                <span>{title}</span>
              </button>
            ))}
          </aside>
          <main className="settings-canvas" key={settings}>
            <article className="settings-content">
              <h1>{settingsPages.find((page) => page.id === settings)?.title}</h1>
              {settings === "projects" ? (
                <>
                  <p>默认工程文件夹</p>
                  <div className="setting-value path">{preferences.defaultFolder ?? "尚未设置"}</div>
                  <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const folder = await desktop.choose("folder");
                          if (folder)
                            setPreferences(
                              await desktop.invoke<Preferences>({
                                type: "setDefault",
                                folder,
                              }),
                            );
                        })
                      }
                    >
                      <FolderOpen /> 选择文件夹
                    </Button>
                    {preferences.defaultFolder && (
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void run(async () =>
                            setPreferences(
                              await desktop.invoke<Preferences>({
                                type: "setDefault",
                                folder: null,
                              }),
                            ),
                          )
                        }
                      >
                        清除默认位置
                      </Button>
                    )}
                  </div>
                </>
              ) : settings === "results" ? (
                <div className="tw:grid tw:gap-4">
                  {(
                    [
                      ["note", "笔记默认打开位置"],
                      ["explanation", "精解默认打开位置"],
                    ] as const
                  ).map(([kind, label]) => (
                    <Field.Root key={kind}>
                      <Field.Label htmlFor={`result-open-${kind}`}>{label}</Field.Label>
                      <select
                        className="ui-input"
                        id={`result-open-${kind}`}
                        disabled={busy}
                        value={preferences.resultOpen?.[kind] ?? "current"}
                        onChange={(event) => {
                          const position = event.currentTarget.value as ResultOpenPosition;
                          void run(async () =>
                            setPreferences(
                              await desktop.invoke<Preferences>({ type: "setResultOpen", kind, position }),
                            ),
                          );
                        }}
                      >
                        <option value="current">当前栏</option>
                        <option value="side">侧栏</option>
                      </select>
                    </Field.Root>
                  ))}
                </div>
              ) : settings === "skills" ? (
                <ProductSkillsForm onDirty={setSettingsDirty} />
              ) : settings === "parsing" ? (
                <ParsingSettingsForm onDirty={setSettingsDirty} />
              ) : (
                <AgentSettingsForm section={settings} onDirty={setSettingsDirty} />
              )}
            </article>
          </main>
        </section>
      ) : !project ? (
        <main className="home">
          <div className="home-heading">
            <span>
              <BookOpen />
            </span>
            <h1>Paper30Min</h1>
            <IconButton label="设置" onClick={() => setSettings("projects")}>
              <Settings />
            </IconButton>
          </div>
          <div className="home-actions">
            <Button variant="primary" disabled={busy} onClick={() => void newProject()}>
              <Plus /> 从 PDF 新建工程
            </Button>
            <Button disabled={busy} onClick={() => void newArxivProject()}>
              <FileText /> 从 arXiv 新建工程
            </Button>
            <Button disabled={busy} onClick={() => void openProject()}>
              <FolderOpen /> 打开工程文件夹
            </Button>
          </div>
          <section aria-label="最近工程">
            <h2>最近工程</h2>
            <div className="recent-projects">
              {preferences.recent.length ? (
                preferences.recent.map(({ name, root }) => (
                  <Button
                    variant="ghost"
                    key={root}
                    title={root}
                    onClick={() => void openProject(root)}
                    disabled={busy}
                  >
                    <Folder />
                    <span>
                      <strong title={name}>{name}</strong>
                      <small>{root}</small>
                    </span>
                    <ChevronRight />
                  </Button>
                ))
              ) : (
                <EmptyState>
                  <FolderOpen />
                  <strong>尚无最近工程</strong>
                  <p>新建或打开工程后，可以在这里继续阅读。</p>
                </EmptyState>
              )}
            </div>
          </section>
        </main>
      ) : (
        <div
          className={`shell ${!left ? "left-collapsed" : ""} ${!right ? "right-collapsed" : ""} ${layout.resizing ? "resizing" : ""}`}
          style={layout.style}
        >
          <div className="sidebar-slot" inert={!left} aria-hidden={!left}>
            <aside className="sidebar" aria-label="工程导航">
              <div className="workspace">
                <span className="avatar">
                  <BookOpen />
                </span>
                本地工作空间
              </div>
              <button
                className="nav"
                disabled={busy}
                onClick={async () => {
                  if (!(await documents.mayLeave())) return;
                  if (workspaceSession.current !== session) return;
                  workspaceSession.current = null;
                  directoryRequest.current++;
                  setOpenedProject(null);
                  nextRequest();
                  dispatch({ type: "reset", workspace: singlePane() });
                }}
              >
                <Home />
                <span>所有工程</span>
              </button>
              <button className="nav" disabled={busy} onClick={() => void newProject()}>
                <Plus />
                <span>从 PDF 新建工程</span>
              </button>
              <button className="nav" title="从 arXiv 新建工程" disabled={busy} onClick={() => void newArxivProject()}>
                <FileText />
                <span>从 arXiv 新建工程</span>
              </button>
              <div className="section-label">当前工程</div>
              <div className="project-name" title={project.manifest.name}>
                <FolderOpen />
                <span>{project.manifest.name}</span>
              </div>
              {project.manifest.paper.path && (
                <p className="tw:mx-2 tw:mt-1 tw:leading-relaxed tw:text-muted">
                  旧格式工程。若要解析正文，请用原始 PDF 新建工程。
                </p>
              )}
              <div className="switch" role="group" aria-label="导航模式">
                <button aria-pressed={navigation === "reading"} onClick={() => setNavigation("reading")}>
                  阅读导航
                </button>
                <button ref={filesButton} aria-pressed={navigation === "files"} onClick={() => setNavigation("files")}>
                  工程文件
                </button>
              </div>
              <nav className="left-nav" aria-label={navigation === "reading" ? "阅读导航" : "工程文件"}>
                {navigation === "reading" ? (
                  <>
                    {nav("原始论文", original(pdfRecovery && pdfPath ? pdfPath : project.manifest.paper.path))}
                    {!pdfRecovery && pdfPath && nav("原始 PDF", original(pdfPath))}
                    {nav("笔记", { kind: "notes" })}
                  </>
                ) : (
                  <FileTree files={project.files} activePath={current?.path} toLeft={toLeft} onOpen={openPath} />
                )}
              </nav>
              <footer className="sidebar-footer">
                <IconButton label="设置" onClick={() => setSettings("projects")}>
                  <Settings />
                </IconButton>
                <span className="tw:flex-1" />
                <IconButton label="刷新工程" onClick={refresh} disabled={busy}>
                  <RefreshCw />
                </IconButton>
              </footer>
            </aside>
          </div>
          {left && <div className="panel-resizer left-resizer" {...layout.separator("left")} />}
          <div className="frame">
            <div
              className="document-panes"
              style={{
                gridTemplateColumns: panes[1]
                  ? `minmax(0, ${ratio}fr) 8px minmax(0, ${100 - ratio}fr)`
                  : "minmax(0, 1fr)",
              }}
            >
              {renderPane(panes[0], 0)}
              {panes[1] && <PaneDivider ratio={ratio} onResize={(ratio) => dispatch({ type: "resize", ratio })} />}
              {secondPane && renderPane(secondPane, 1)}
            </div>
            {right && <div className="panel-resizer right-resizer" {...layout.separator("right")} />}
            <div className="right-slot" inert={!right} aria-hidden={!right} onFocusCapture={nextRequest}>
              <AgentPanel
                tab={current}
                onOpenFile={openPath}
                key={root}
                root={root!}
                onSettings={() => setSettings("agent")}
                drafts={sessionDrafts(root!)}
                inputRef={composer}
              />
            </div>
          </div>
        </div>
      )}
      {confirmation && (
        <ConfirmDialog
          title={confirmation.title}
          description={confirmation.description}
          confirmLabel={confirmation.confirmLabel}
          cancelLabel={confirmation.cancelLabel ?? "继续编辑"}
          onConfirm={() => replyConfirmation(true)}
          onClose={() => replyConfirmation(false)}
        />
      )}
      {workspaceChoice?.workspace?.status === "choose" && (
        <WorkspaceRecoveryDialog
          recovery={workspaceChoice.workspace}
          busy={busy}
          error={error}
          onClose={() => {
            closeProject(workspaceChoice.root);
            setWorkspaceChoice(undefined);
            setError("");
          }}
          onChoose={(id) =>
            void run(async () => {
              const workspace = await desktop.invoke<WorkspaceRecovery>({
                type: "chooseWorkspace",
                root: workspaceChoice.root,
                sessionId: workspaceChoice.session.id,
                id,
              });
              await resumeProject({ ...workspaceChoice, workspace });
            })
          }
        />
      )}
      {dialog?.type === "arxiv" && (
        <ArxivProjectDialog
          recovery={dialog.recovery}
          initialParent={preferences.defaultFolder ?? ""}
          initialMakeDefault={!preferences.defaultFolder}
          returnFocus={dialogReturnFocus}
          confirmAction={confirmAction}
          onRecovery={registerArxivRecovery}
          onCreated={finishArxivProject}
          onClose={() => {
            const recoveryRoot = dialog.recovery?.root ?? dialog.registeredRoot;
            if (recoveryRoot && recoveryRoot !== root) closeProject(recoveryRoot);
            setDialog(null);
            setError("");
          }}
        />
      )}
      {dialog && dialog.type !== "arxiv" && (
        <Modal
          open
          title={dialog.type === "create" ? "新建工程" : dialog.type === "note" ? "新建笔记" : "改名或移动"}
          allowDismiss={!busy}
          initialFocus={dialogInput}
          error={error}
          finalFocus={dialog.type === "create" ? dialogReturnFocus : undefined}
          onClose={() => {
            setDialog(null);
            setError("");
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (dialog.type === "create") void createProject(dialog);
            if (dialog.type === "note" && root)
              void run(async () => {
                const path = await desktop.invoke<string>({
                  type: "createNote",
                  root,
                  name: dialog.name,
                });
                await refreshDirectory(root);
                if (workspaceSession.current !== session) return;
                void openPath(path);
                setDialog(null);
              });
            if (dialog.type === "move" && root)
              void update({
                type: "move",
                root,
                path: dialog.path,
                destination: dialog.destination,
              }).then((p) => {
                if (p) {
                  retargetTabs(dialog.path, dialog.destination);
                  setDialog(null);
                }
              });
          }}
          footer={
            <>
              <Button
                onClick={() => {
                  if (creating)
                    void desktop
                      .invoke({ type: "cancelCreate", operationId: creating })
                      .catch((e) => setError((e as Error).message));
                  else {
                    setDialog(null);
                    setError("");
                  }
                }}
                disabled={busy && !creating}
              >
                {creating ? "取消创建" : "取消"}
              </Button>
              <Button
                variant="primary"
                type="submit"
                disabled={busy || (dialog.type === "create" && (!dialog.parent || !dialog.name.trim()))}
              >
                {busy
                  ? "处理中…"
                  : dialog.type === "create"
                    ? "创建工程"
                    : dialog.type === "note"
                      ? "创建笔记"
                      : "保存"}
              </Button>
            </>
          }
        >
          {dialog.type === "create" ? (
            <>
              <Field.Root validationMode="onBlur">
                <Field.Label>工程名称</Field.Label>
                <Field.Control
                  id="project-name"
                  ref={dialogInput}
                  value={dialog.name}
                  disabled={busy}
                  onChange={(e) => {
                    updateNewProject({ name: e.target.value });
                    setError("");
                  }}
                  required
                />
                <Field.Error match="valueMissing">请输入工程名称。</Field.Error>
              </Field.Root>
              <div className="tw:grid tw:gap-2">
                <span className="ui-field-label">原始 PDF</span>
                <div className="path">{dialog.source}</div>
                <p className="ui-field-description">原件保存在工程中。生成正文需要云端解析，上传前会另行确认。</p>
              </div>
              <ProjectLocation
                name={dialog.name}
                parent={dialog.parent}
                makeDefault={dialog.makeDefault}
                busy={busy}
                previewId="project-preview"
                onParentChange={(parent) => updateNewProject({ parent })}
                onDefaultChange={(makeDefault) => updateNewProject({ makeDefault })}
                onError={setError}
              />
              <TranslationTargetField
                value={dialog.language}
                disabled={busy}
                onChange={(language) => updateNewProject({ language })}
              />
            </>
          ) : dialog.type === "note" ? (
            <Field.Root validationMode="onBlur">
              <Field.Label>笔记名称</Field.Label>
              <Field.Control
                id="note-name"
                ref={dialogInput}
                value={dialog.name}
                onChange={(e) => {
                  setDialog({ ...dialog, name: e.target.value });
                  setError("");
                }}
                required
                disabled={busy}
              />
              <Field.Error match="valueMissing">请输入笔记名称。</Field.Error>
            </Field.Root>
          ) : (
            <Field.Root validationMode="onBlur">
              <Field.Label>工程内相对路径</Field.Label>
              <Field.Control
                id="destination"
                ref={dialogInput}
                value={dialog.destination}
                disabled={busy}
                onChange={(e) => {
                  setDialog({ ...dialog, destination: e.target.value });
                  setError("");
                }}
                required
              />
              <Field.Error match="valueMissing">请输入工程内相对路径。</Field.Error>
            </Field.Root>
          )}
        </Modal>
      )}
      {uploadConfirm && (
        <Modal
          open
          key={uploadConfirm.confirmationId}
          title="确认上传 PDF"
          ariaLabel="确认上传 PDF 到云端解析"
          className="pdf-upload-confirm"
          allowDismiss={false}
          footer={
            <>
              <Button onClick={() => replyUpload(false)}>取消</Button>
              <Button variant="primary" onClick={() => replyUpload(true)}>
                确认上传并解析
              </Button>
            </>
          }
        >
          <p>上传整份 PDF 可能产生费用。停止本机等待不会取消云端任务。取消上传会保留本地原件。</p>
          <dl>
            <dt>上传文件</dt>
            <dd>
              {uploadConfirm.request.originalName}（{uploadConfirm.request.pageCount} 页）
            </dd>
            <dt>解析服务</dt>
            <dd>
              百度 AI Studio（{uploadConfirm.request.provider}） · {uploadConfirm.request.model}
            </dd>
            <dt>服务地址</dt>
            <dd>{uploadConfirm.request.endpoint}</dd>
            <dt>PDF SHA-256</dt>
            <dd className="pdf-upload-hash">{uploadConfirm.request.pdfSha256}</dd>
          </dl>
        </Modal>
      )}
    </>
  );
}

function PdfRecoveryBar({
  pending,
  busy,
  onResume,
  onSettings,
  onStop,
}: {
  pending: PdfRecovery;
  busy: boolean;
  onResume: (jobId?: string) => void;
  onSettings: () => void;
  onStop: (operationId: string) => void;
}) {
  const { task, operationId, taskError } = pending;
  const [configIssue, setConfigIssue] = useState("");
  useEffect(() => {
    if (busy || task || taskError || operationId) return;
    let disposed = false;
    void desktop
      .parsing<ParsingSettings>({ type: "settings" })
      .then((settings) => {
        if (disposed) return;
        setConfigIssue(
          settings.keyError
            ? "无法读取百度 Token，请重新保存。"
            : settings.hasKey
              ? ""
              : "请先在解析设置中保存百度 Token。",
        );
      })
      .catch(() => {
        if (!disposed) setConfigIssue("无法读取解析配置，请重新保存。");
      });
    return () => {
      disposed = true;
    };
  }, [busy, task, taskError, operationId]);

  return (
    <section className="pdf-recovery" aria-label="本地 PDF 导入">
      {operationId ? (
        <>
          <div className="pdf-recovery-status" role="status">
            <strong>本地 PDF · {task && pdfRecoveryAction(task) !== "retry" ? "正在恢复原任务" : "正文导入中"}</strong>
            <span>停止本机处理不会取消云端任务。</span>
          </div>
          <Button onClick={() => onStop(operationId)}>停止导入</Button>
        </>
      ) : taskError ? (
        <>
          <InlineMessage variant="error" className="pdf-recovery-status">
            无法核对 PDF 任务，已暂停上传。原页仍可离线阅读。{taskError}
          </InlineMessage>
          <Button disabled={busy} onClick={() => onResume()}>
            重新读取任务
          </Button>
        </>
      ) : (
        <>
          {task ? (
            <PdfTaskStatus key={task.parseBatchId} task={task} busy={busy} onResume={onResume} />
          ) : (
            <>
              <div className="pdf-recovery-status" role="status">
                <strong>本地 PDF · 工程已创建，尚未发布正文</strong>
                <span>原始 PDF 已保存，可离线阅读。{configIssue || "上传前会再次确认。"}</span>
              </div>
              <Button variant="primary" disabled={busy || !!configIssue} onClick={() => onResume()}>
                继续导入
              </Button>
            </>
          )}
          <Button disabled={busy} onClick={onSettings}>
            解析设置
          </Button>
        </>
      )}
    </section>
  );
}

function FileTree({
  files,
  activePath,
  toLeft,
  onOpen,
  prefix = "",
}: {
  files: Project["files"];
  activePath?: string;
  toLeft: boolean;
  onOpen: (path: string, side: boolean) => void;
  prefix?: string;
}) {
  return (
    <div className="filetree">
      {files
        .filter((f) => f.path.startsWith(prefix) && !f.path.slice(prefix.length).includes("/"))
        .map((f) =>
          f.directory ? (
            <details key={f.path} open>
              <summary title={f.path}>
                <ChevronRight />
                <Folder />
                <span>{f.path.slice(prefix.length)}</span>
              </summary>
              <FileTree files={files} activePath={activePath} toLeft={toLeft} onOpen={onOpen} prefix={f.path + "/"} />
            </details>
          ) : (
            <OpenDocument
              key={f.path}
              label={f.path.slice(prefix.length)}
              path={f.path}
              selected={f.path === activePath}
              toLeft={toLeft}
              onOpen={(side) => onOpen(f.path, side)}
            />
          ),
        )}
    </div>
  );
}
