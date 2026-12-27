import { CorrectionDrafts } from "./reader/correction-draft";
import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  File,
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
  DocumentTab,
  PdfPosition,
} from "../shared/contracts";
import type { ResultLocation } from "../shared/results";
import type { ResultTarget } from "./reader/ResultMarks";
import { FullReader } from "./reader/FullReader";
import { usePanelLayout } from "./usePanelLayout";
import { DocumentActions, DocumentTabs } from "./DocumentTabs";
import { PdfReader } from "./PdfReader";
import { MarkdownDocument } from "./MarkdownDocument";
import { AgentPanel } from "./AgentPanel";
import { SessionDrafts } from "./session-drafts";
import type { ParsingSettings, PdfParseTaskRecord } from "../shared/parsing";
import type { ReadingPosition } from "../shared/reader/position";
import { AgentSettingsForm } from "./AgentSettingsForm";
import { ProductSkillsForm } from "./ProductSkillsForm";
import { ParsingSettingsForm } from "./ParsingSettingsForm";
import { useMarkdownDocuments, isMarkdown } from "./useMarkdownDocuments";
import { Button, IconButton } from "./ui/Button";
import { Dialog as Modal } from "./ui/Dialog";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { Field } from "./ui/Field";
import { EmptyState, InlineMessage } from "./ui/Feedback";
import { pdfRecoveryAction, PdfTaskStatus, runPdfImport } from "./PdfTaskStatus";
import { ArxivProjectDialog, type ArxivRecovery } from "./ArxivProjectDialog";
import { chooseProjectPath, ProjectLocation } from "./ProjectLocation";
import "./home.css";

const desktop = window.desktop;
const settingsPages = [
  { id: "projects", title: "工程文件夹", icon: Folder },
  { id: "agent", title: "Agent 模型", icon: Sparkles },
  { id: "search", title: "Agent 网络搜索", icon: Search },
  { id: "skills", title: "产品 Skill", icon: FileText },
  { id: "parsing", title: "解析模型", icon: FileSearch },
  { id: "proxy", title: "代理配置", icon: Network },
] as const;
type SettingsPage = (typeof settingsPages)[number]["id"];
type Tab = DocumentTab;
interface PdfRecovery {
  root: string;
  sourceSnapshotId: string;
  task?: PdfParseTaskRecord;
  taskError?: string;
  operationId?: string;
}

function originalTab(path: string): Tab {
  return path ? { key: path, path, title: path.split("/").at(-1)! } : { key: "paper", title: "原始论文" };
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
  const [project, setProject] = useState<Project | null>(null);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState("");
  const [navigation, setNavigation] = useState<"reading" | "files">("reading");
  const layout = usePanelLayout();
  const { left, right, setLeft, setRight } = layout;
  const [settings, setSettingsState] = useState<SettingsPage | null>(null);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const navigationRequest = useRef(0);
  const [target, setTarget] = useState<
    | { request: number; root: string; path?: undefined; result: ResultTarget }
    | { request: number; root: string; path: string; location: ResultLocation }
    | { request: number; root: string; path: string; page: number }
  >();
  const contentPanel = useRef<HTMLElement>(null);
  const [confirmation, setConfirmation] = useState<ConfirmationRequest | null>(null);
  const confirmationReply = useRef<((confirmed: boolean) => void) | null>(null);
  const directoryRequest = useRef(0);
  const [readerRefresh, setReaderRefresh] = useState(0);
  const [fileRefresh, setFileRefresh] = useState(0);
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
    navigationRequest.current++;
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
  const [content, setContent] = useState<string | null>(null);
  const [readerToolbar, setReaderToolbar] = useState<HTMLDivElement | null>(null);
  const current = tabs.find((t) => t.key === active);
  const root = project?.root;
  const missingCurrent = !!current?.path && !project?.files.some((f) => f.path === current.path && !f.directory);
  const activeRoot = useRef(root);
  activeRoot.current = root;
  function closeProject(previous: string) {
    void desktop.invoke({ type: "closeProject", root: previous }).catch((error) => {
      if (!activeRoot.current) setError(error.message);
    });
  }
  const correctionTabs = useRef(new Map<string, CorrectionDrafts>());
  useEffect(() => {
    const protect = (event: BeforeUnloadEvent) => {
      if (settingsDirty || [...correctionTabs.current.values()].some((tab) => tab.size)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [settingsDirty]);
  const documents = useMarkdownDocuments(
    root,
    tabs,
    () =>
      confirmAction({
        title: "放弃未保存的编辑",
        description: "有未保存的编辑。确定放弃这些编辑并离开吗？",
        confirmLabel: "放弃并离开",
      }),
    setError,
  );
  const positions = useRef<Record<string, Record<string, PdfPosition>>>({});
  const agentViews = useRef(new Map<string, SessionDrafts>());
  function sessionDrafts(directory: string) {
    let drafts = agentViews.current.get(directory);
    if (!drafts) {
      drafts = new SessionDrafts();
      agentViews.current.set(directory, drafts);
    }
    return drafts;
  }
  // Full 阅读器逻辑位置：按工程 root 隔离（tab key 固定为 paper），
  // reader 捕获后经 saveReaderPosition 持久化；重开工程按锚点恢复。
  const readerPositions = useRef<Record<string, ReadingPosition>>({});
  useEffect(() => {
    if (root)
      void desktop.invoke({ type: "saveWorkspace", root, tabs, active }).catch((e) => setError((e as Error).message));
  }, [root, tabs, active]);
  function savePosition(projectRoot: string, file: string, position: PdfPosition) {
    (positions.current[projectRoot] ??= {})[file] = position;
    void desktop
      .invoke({
        type: "savePdfPosition",
        root: projectRoot,
        path: file,
        position,
      })
      .catch((e) => setError((e as Error).message));
  }
  const saveReaderPosition = useCallback(
    (projectRoot: string, position: ReadingPosition) => {
      readerPositions.current[projectRoot] = position;
      void desktop
        .invoke({ type: "saveReaderPosition", root: projectRoot, tab: "paper", position })
        .catch((e) => setError((e as Error).message));
    },
    [setError],
  );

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

  useEffect(() => {
    let disposed = false;
    setContent(null);
    if (root && current?.path && !missingCurrent && !isMarkdown(current.path) && !/\.pdf$/i.test(current.path)) {
      desktop
        .query({ type: "read", root, path: current.path })
        .then((value) => {
          if (!disposed) setContent(value);
        })
        .catch((e) => {
          if (!disposed) setError((e as Error).message);
        });
    }
    return () => {
      disposed = true;
    };
  }, [root, current?.path, missingCurrent, fileRefresh]);

  const refreshDirectory = useCallback(
    async (directory: string) => {
      const id = ++directoryRequest.current;
      try {
        const next = await desktop.query({ type: "refresh", root: directory });
        if (id === directoryRequest.current && activeRoot.current === directory) setProject(next);
      } catch (error) {
        if (id === directoryRequest.current && activeRoot.current === directory) setError((error as Error).message);
      }
    },
    [setError],
  );

  const applyChanges = useEffectEvent((directory: string, changes: ProjectChange[]) => {
    if (directory !== root) return;
    const paths = new Set<string>();
    let recover = false;
    let listing = false;
    for (const change of changes) {
      switch (change.kind) {
        case "error":
          setError(change.message);
          break;
        case "recover":
          recover = true;
          break;
        case "translation":
          setTarget((target) =>
            target &&
            "result" in target &&
            target.root === directory &&
            target.result.revisionId === change.revisionId &&
            target.result.view?.language === change.language
              ? undefined
              : target,
          );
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
      if (current?.path && !isMarkdown(current.path) && (recover || paths.has(current.path)))
        setFileRefresh((value) => value + 1);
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
    setFileRefresh((value) => value + 1);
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

  async function openTab(tab: Tab, activate?: () => void, request = ++navigationRequest.current) {
    if (request !== navigationRequest.current || activeRoot.current !== root) return;
    if (layout.overlay) setRight(false);
    activate?.();
    setTabs((old) => (old.some((t) => t.key === tab.key) ? old : [...old, tab]));
    setActive(tab.key);
  }
  function openPath(filePath: string, activate?: () => void, request?: number) {
    return openTab(
      {
        key: isMarkdown(filePath) ? (tabs.find((t) => t.path === filePath)?.key ?? crypto.randomUUID()) : filePath,
        path: filePath,
        title: filePath.split("/").at(-1)!,
      },
      activate,
      request,
    );
  }
  async function openPaperLink(url: string) {
    if (!root) return;
    const request = ++navigationRequest.current;
    const target = await desktop.query({ type: "coreResolveAnchorLink", root, url });
    await openTab(
      originalTab(""),
      () => {
        correctionTabs.current.get(JSON.stringify([root, "paper"]))?.select(null);
        setTarget({ request, root, result: target });
      },
      request,
    );
  }

  function enter(p: OpenedProject, pending: PdfRecovery | null = null) {
    directoryRequest.current++;
    setProject(p);
    setPdf(pending ?? (p.pdfSourceSnapshotId ? { sourceSnapshotId: p.pdfSourceSnapshotId } : null));
    const tab = originalTab(pending ? `sources/${pending.sourceSnapshotId}/paper.pdf` : p.manifest.paper.path);
    positions.current[p.root] = p.reading.pdf;
    const savedReader = p.reading.reader?.paper;
    if (savedReader) readerPositions.current[p.root] = savedReader;
    const restored = p.reading.tabs.filter(
      (t) =>
        !(pending && t.key === "paper") &&
        !["map", "explanations", "translations", "materials", "parsing"].includes(t.key) &&
        (!t.path || p.files.some((f) => f.path === t.path && !f.directory)),
    );
    setTabs(restored.length ? restored : [tab]);
    setActive(restored.some((t) => t.key === p.reading.active) ? p.reading.active : (restored[0]?.key ?? tab.key));
    setSettingsState(null);
  }
  async function closeTab(key: string) {
    navigationRequest.current++;
    const path = tabs.find((t) => t.key === key)?.path;
    if (path && !(await documents.mayLeave(path))) return;
    if (root && key === "paper") {
      const id = JSON.stringify([root, key]);
      const drafts = correctionTabs.current.get(id);
      if (
        drafts?.size &&
        !(await confirmAction({
          title: "放弃未发布的修正",
          description: "关闭此页签会丢弃 " + drafts.size + " 份修正草稿。确定关闭吗？",
          confirmLabel: "放弃并关闭",
        }))
      )
        return;
      correctionTabs.current.delete(id);
    }
    if (path) documents.forget(key, path);
    if (activeRoot.current !== root) return;
    setTabs((currentTabs) => {
      const remaining = currentTabs.filter((t) => t.key !== key);
      setActive((currentActive) => (currentActive === key ? (remaining.at(-1)?.key ?? "") : currentActive));
      return remaining;
    });
  }
  async function openProject(folder?: string) {
    if (!(await documents.mayLeave())) return;
    dialogReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const selected = folder ?? (await chooseProjectPath("folder", setError));
    if (!selected) return;
    await run(async () => {
      const p = await desktop.invoke<OpenedProject>({
        type: "open",
        root: selected,
      });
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
      if (recentWarning) setError(recentWarning);
      else await reloadPreferences();
    });
  }
  async function newProject() {
    dialogReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!(await documents.mayLeave())) return;
    const source = await chooseProjectPath("pdf", setError);
    if (!source) return;
    setDialog({
      type: "create",
      source,
      name: source
        .split(/[\\/]/)
        .at(-1)!
        .replace(/\.pdf$/i, ""),
      parent: preferences.defaultFolder ?? "",
      makeDefault: !preferences.defaultFolder,
    });
  }
  async function newArxivProject() {
    dialogReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!(await documents.mayLeave())) return;
    setError("");
    setDialog({ type: "arxiv" });
  }
  async function finishArxivProject(root: string, parent: string, makeDefault: boolean) {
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
    enter(p);
    setDialog(null);
    if (warnings.length) setError(warnings.join("；"));
  }
  async function registerArxivRecovery(root: string) {
    const { recentWarning } = await desktop.invoke<OpenedProject>({ type: "open", root });
    setDialog((current) => (current?.type === "arxiv" ? { ...current, registeredRoot: root } : current));
    if (recentWarning) throw new Error(recentWarning);
    await reloadPreferences();
  }
  async function importPdf(pending: PdfRecovery, jobId?: string) {
    const { root, sourceSnapshotId, task } = pending;
    if (pending.taskError) {
      setPdf(await pendingPdf(root, sourceSnapshotId));
      return;
    }
    const operationId = crypto.randomUUID();
    setPdf({ ...pending, operationId });
    try {
      const result = await runPdfImport({ root, operationId, sourceSnapshotId, task, jobId });
      if (result.outcome === "published") {
        const opened = await desktop.invoke<OpenedProject>({ type: "open", root });
        directoryRequest.current++;
        setProject(opened);
        setPdf({ sourceSnapshotId });
        const tab = originalTab("");
        setTabs((tabs) => [...tabs.filter((t) => t.key !== tab.key), tab]);
        setActive(tab.key);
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
      const input: CreateInput = { ...d, operationId };
      const p = await desktop.invoke<CreatedPdfProject>({ type: "create", input });
      const pending = { root: p.root, sourceSnapshotId: p.pdfSourceSnapshotId };
      enter(p, pending);
      setDialog(null);
      setCreating(null);
      if (p.recentWarning) setError(p.recentWarning);
      else await reloadPreferences().catch((error) => setError("最近工程读取失败：" + error.message));
      const config = await desktop.parsing<ParsingSettings>({ type: "settings" });
      if (config.hasKey && !config.keyError) await importPdf(pending);
    });
    setCreating(null);
  }
  async function update(command: Extract<Command, { type: "move" }>) {
    if (!(await documents.flush())) {
      setError("Markdown 自动保存尚未完成或存在冲突，暂不能移动文件。");
      return;
    }
    return run(async () => {
      const p = await desktop.invoke<Project>(command);
      if (activeRoot.current !== root) return;
      directoryRequest.current++;
      setProject(p);
      return p;
    });
  }
  function retargetTabs(from: string, to: string) {
    documents.retarget(from, to);
    const saved = positions.current[root!];
    if (saved?.[from]) {
      saved[to] = saved[from];
      delete saved[from];
    }
    setTabs((old) =>
      old.map((t) =>
        t.path === from
          ? {
              ...t,
              key: isMarkdown(from) ? t.key : to,
              path: to,
              title: to.split("/").at(-1)!,
            }
          : t,
      ),
    );
    if (!isMarkdown(from)) setActive((old) => (old === from ? to : old));
  }
  const pdfPath = pdf ? `sources/${pdf.sourceSnapshotId}/paper.pdf` : undefined;

  function nav(label: string, icon: ReactNode, tab: Tab) {
    return (
      <button className="nav" aria-current={active === tab.key ? "page" : undefined} onClick={() => openTab(tab)}>
        {icon}
        <span>{label}</span>
      </button>
    );
  }
  function contentView() {
    if (!current) return <EmptyState>尚未打开文档</EmptyState>;
    const destination =
      target && target.request === navigationRequest.current && target.root === root && target.path === current.path
        ? target
        : undefined;
    if (!current.path && current.key === "paper" && root) {
      const id = JSON.stringify([root, current.key]);
      let drafts = correctionTabs.current.get(id);
      if (!drafts) {
        drafts = new CorrectionDrafts();
        correctionTabs.current.set(id, drafts);
      }
      return (
        <FullReader
          key={id}
          drafts={drafts}
          toolbarHost={readerToolbar}
          onClose={() => void closeTab(current.key)}
          root={root}
          epoch={readerRefresh}
          originalPdf={
            pdf && pdfPath && !pdfRecovery
              ? {
                  sourceSnapshotId: pdf.sourceSnapshotId,
                  open: (page) => {
                    const request = ++navigationRequest.current;
                    void openTab(
                      originalTab(pdfPath),
                      () => setTarget({ request, root, path: pdfPath, page }),
                      request,
                    );
                  },
                }
              : undefined
          }
          unsavedDrafts={documents.unsavedDrafts}
          onOpenResult={(path, location) => {
            const request = ++navigationRequest.current;
            void openPath(
              path,
              () => {
                documents.refreshForResult(path);
                const tab = tabs.find((tab) => tab.path === path);
                const view = tab && documents.views.get(tab.key);
                if (view?.mode === "edit") view.mode = "read";
                setTarget({ root, request, path, location });
              },
              request,
            );
          }}
          resultTarget={destination && "result" in destination ? destination.result : undefined}
          onLocateResult={(card) =>
            void openPaperLink(card.occurrences[0].url).catch((error: Error) => setError(error.message))
          }
          savedPosition={readerPositions.current[root] ?? null}
          onPosition={(position) => saveReaderPosition(root, position)}
          onAsk={(action) => {
            sessionDrafts(root).ask(action);
            setRight(true);
            requestAnimationFrame(() => {
              if (activeRoot.current === root) composer.current?.focus();
            });
          }}
        />
      );
    }
    if (current.path && isMarkdown(current.path)) {
      const draft = documents.drafts.get(current.path);
      const pane = documents.views.get(current.key);
      return draft && pane ? (
        <MarkdownDocument
          key={JSON.stringify([root, current.key])}
          pane={pane}
          root={root!}
          draft={draft}
          onChange={() => documents.changed(draft)}
          onSave={() => void documents.save(draft)}
          onOpen={openPath}
          onPaperLink={openPaperLink}
          target={destination && "location" in destination ? destination.location : undefined}
          onPosition={(position) => {
            const updatePosition = (items: Tab[]) =>
              items.map((t) =>
                t.key === current.key && JSON.stringify(t.markdown) !== JSON.stringify(position)
                  ? { ...t, markdown: position }
                  : t,
              );
            if (activeRoot.current !== root) {
              // Unmount flush belongs to the old project, never its successor's tabs.
              void desktop
                .invoke({
                  type: "saveWorkspace",
                  root: root!,
                  tabs: updatePosition(tabs),
                  active,
                })
                .catch((e) => setError(e.message));
              return;
            }
            setTabs(updatePosition);
          }}
        />
      ) : (
        <EmptyState>正在读取文档…</EmptyState>
      );
    }
    const managedOriginal = current.path === pdfPath;
    if (current.path && /\.pdf$/i.test(current.path) && (!missingCurrent || managedOriginal))
      return (
        <PdfReader
          key={root + "/" + current.path}
          root={root!}
          path={current.path}
          managedOriginal={managedOriginal}
          initialPage={destination && "page" in destination ? destination.page : undefined}
          onReturn={
            managedOriginal && !pdfRecovery
              ? () => void openTab(originalTab(""), () => contentPanel.current?.focus({ preventScroll: true }))
              : undefined
          }
          revision={fileRefresh}
          position={positions.current[root!]?.[current.path]}
          onPosition={(p) => savePosition(root!, current.path!, p)}
        />
      );
    if (current.path)
      return (
        <article className="article">
          <FileText className="tw:mb-4 tw:size-9 tw:rounded-panel tw:bg-accent-soft tw:p-1.5 tw:text-accent-ink" />
          <h1>{missingCurrent ? "找不到文件" : current.title}</h1>
          <p className="path tw:mt-3 tw:mb-6 tw:text-muted">{current.path}</p>
          {missingCurrent ? null : content !== null ? (
            <pre className="tw:mt-8 tw:leading-[1.75] tw:whitespace-pre-wrap tw:text-text-secondary tw:[font-family:inherit]">
              {content}
            </pre>
          ) : (
            <Button disabled={busy} onClick={() => void run(() => desktop.openFile(root!, current.path!))}>
              <FolderOpen /> 在外部应用中打开
            </Button>
          )}
        </article>
      );
    const paths = project?.files.filter((f) => !f.directory && f.path.startsWith("notes/")).map((f) => f.path) ?? [];
    return (
      <article className="article">
        <h1>{current.title}</h1>
        {paths.length ? (
          paths.map((p) => (
            <Button variant="ghost" className="document-row" key={p} onClick={() => openPath(p)}>
              <FileText />
              {p.split("/").at(-1)}
            </Button>
          ))
        ) : (
          <EmptyState>尚无{current.title}</EmptyState>
        )}
      </article>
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
      {error && (!dialog || dialog.type === "arxiv") && (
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
                  setProject(null);
                  setTabs([]);
                  setActive("");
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
                <button aria-pressed={navigation === "files"} onClick={() => setNavigation("files")}>
                  工程文件
                </button>
              </div>
              <nav className="left-nav" aria-label={navigation === "reading" ? "阅读导航" : "工程文件"}>
                {navigation === "reading" ? (
                  <>
                    {nav(
                      "原始论文",
                      <FileText />,
                      originalTab(pdfRecovery && pdfPath ? pdfPath : project.manifest.paper.path),
                    )}
                    {!pdfRecovery && pdfPath && nav("原始 PDF", <FileText />, originalTab(pdfPath))}
                    {nav("笔记", <FileText />, { key: "notes", title: "笔记" })}
                  </>
                ) : (
                  <FileTree files={project.files} activePath={current?.path} onOpen={openPath} />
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
            <DocumentTabs tabs={tabs} active={active} drafts={documents.drafts} onOpen={openTab} onClose={closeTab} />
            <div className="body">
              <main
                ref={contentPanel}
                tabIndex={-1}
                className="main"
                onFocus={() => {
                  if (right && layout.overlay) setRight(false);
                }}
              >
                <div className="toolbar" role="toolbar" aria-label="内容操作">
                  {current?.key === "paper" && !current.path ? (
                    <div className="toolbar-title reader-toolbar" ref={setReaderToolbar} />
                  ) : (
                    <div className="toolbar-title">
                      <FileText />
                      <span title={current?.path ?? current?.title}>{current?.title ?? "文档"}</span>
                    </div>
                  )}
                  <div className="toolbar-actions">
                    {current?.key === "notes" && (
                      <Button
                        onClick={() => {
                          setError("");
                          setDialog({ type: "note", name: "新笔记.md" });
                        }}
                      >
                        <Plus /> 新建笔记
                      </Button>
                    )}
                    {current?.path && current.path !== pdfPath && !missingCurrent && (
                      <IconButton
                        label="改名或移动"
                        disabled={busy}
                        onClick={() => {
                          setError("");
                          setDialog({ type: "move", path: current.path!, destination: current.path! });
                        }}
                      >
                        <Pencil />
                      </IconButton>
                    )}
                    {current && current.key !== "paper" && (
                      <DocumentActions
                        onExternal={
                          current.path && !missingCurrent && !busy
                            ? () => void run(() => desktop.openFile(root!, current.path!))
                            : undefined
                        }
                        onClose={() => void closeTab(current.key)}
                      />
                    )}
                  </div>
                </div>
                {pdfRecovery && (current?.path === pdfPath || pdfRecovery.operationId) && (
                  <PdfRecoveryBar
                    key={pdfRecovery.root}
                    pending={pdfRecovery}
                    busy={busy}
                    onResume={(jobId) => void run(() => importPdf(pdfRecovery, jobId))}
                    onSettings={() => void setSettings("parsing")}
                    onStop={(operationId) =>
                      void desktop
                        .invoke({ type: "coreArxivCancel", operationId })
                        .catch((error) => setError(error.message))
                    }
                  />
                )}
                {contentView()}
              </main>
              {right && <div className="panel-resizer right-resizer" {...layout.separator("right")} />}
              <div className="right-slot" inert={!right} aria-hidden={!right}>
                <AgentPanel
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
                if (activeRoot.current !== root) return;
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
                    setDialog({ ...dialog, name: e.target.value });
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
                onParentChange={(parent) => setDialog({ ...dialog, parent })}
                onDefaultChange={(makeDefault) => setDialog({ ...dialog, makeDefault })}
                onError={setError}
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
  onOpen,
  prefix = "",
}: {
  files: Project["files"];
  activePath?: string;
  onOpen: (path: string) => void;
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
              <FileTree files={files} activePath={activePath} onOpen={onOpen} prefix={f.path + "/"} />
            </details>
          ) : (
            <button
              key={f.path}
              aria-current={f.path === activePath ? "page" : undefined}
              onClick={() => onOpen(f.path)}
              title={f.path}
            >
              <File /> <span>{f.path.slice(prefix.length)}</span>
            </button>
          ),
        )}
    </div>
  );
}
