import type { OpenedProject, PdfPosition, ProjectCommand } from "../shared/contracts";
import type { ReadingPosition } from "../shared/reader/position";
import type { SavedPane, ViewPositions, WorkspaceLayout, WorkspaceRecovery } from "../shared/workspace";
import type { MarkdownDraft } from "./useMarkdownDocuments";
import { newTab, singlePane, workspaceSnapshot, type Pane, type Workspace, type WorkspaceTab } from "./workspace";

export interface WorkspaceWarning {
  message: string;
  retry: boolean;
}

function restoreTabs(project: OpenedProject, paper: WorkspaceTab, pending: boolean) {
  const restored: WorkspaceTab[] = [];
  for (const tab of project.reading.tabs) {
    if (tab.path) restored.push({ ...tab, kind: "file", path: tab.path });
    else if (tab.key === "notes" || (!pending && (tab.key === "paper" || tab.key.startsWith("paper:"))))
      restored.push({ ...tab, kind: tab.key === "notes" ? "notes" : "paper", path: undefined });
  }
  return singlePane(restored.length ? restored : [paper], project.reading.active);
}

function savePane({ id, tabs, active }: Pane, drafts: ReadonlyMap<string, MarkdownDraft>): SavedPane {
  return {
    id,
    active,
    tabs: tabs.map((tab) => {
      const view = tab.path && drafts.get(tab.path)?.views.get(tab.key);
      if (!view) return tab;
      const { mode, scroll, readScroll, cursor, selectionAnchor } = view;
      return { ...tab, markdown: { mode, scroll, readScroll, cursor, selectionAnchor } };
    }),
  };
}

export class WorkspaceSession {
  readonly root: string;
  readonly positions: ViewPositions;
  readonly initial: Workspace;
  private readonly id: string;
  private readonly managed: boolean;
  private workspace: Workspace;
  private drafts: ReadonlyMap<string, MarkdownDraft> = new Map();
  private request = 0;
  private submitted?: string;

  constructor(
    project: OpenedProject,
    pendingPdf: string | undefined,
    private readonly notify: (issue?: WorkspaceWarning) => void,
  ) {
    this.root = project.root;
    this.id = project.session.id;
    this.managed = !!project.workspace;
    const layout = project.workspace?.status === "ready" ? project.workspace.layout : undefined;
    const path = pendingPdf ?? project.manifest.paper.path;
    this.initial = this.workspace =
      layout ?? restoreTabs(project, newTab(path ? { kind: "file", path } : { kind: "paper" }), !!pendingPdf);
    if (layout) this.submitted = JSON.stringify(layout);
    const { pdf, pdfViews = {}, reader = {} } = layout ?? project.reading;
    this.positions = { pdf, pdfViews, reader };
    if (!layout) {
      for (const tab of this.initial.panes[0].tabs) {
        if (tab.path && pdf[tab.path]) pdfViews[tab.key] ??= pdf[tab.path];
      }
    }
  }

  update(workspace: Workspace, drafts: ReadonlyMap<string, MarkdownDraft>) {
    this.workspace = workspace;
    this.drafts = drafts;
    this.save();
  }

  savePdf(tab: Extract<WorkspaceTab, { kind: "file" }>, position: PdfPosition) {
    this.positions.pdfViews[tab.key] = position;
    this.positions.pdf[tab.path] = position;
    this.save({ type: "savePdfPosition", root: this.root, path: tab.path, tab: tab.key, position });
  }

  saveReader(tab: string, position: ReadingPosition) {
    this.positions.reader[tab] = position;
    this.save({ type: "saveReaderPosition", root: this.root, tab, position });
  }

  private snapshot(): WorkspaceLayout {
    const {
      panes: [left, right],
      focused,
      ratio,
      recent,
    } = this.workspace;
    const first = savePane(left, this.drafts);
    const panes: WorkspaceLayout["panes"] = right ? [first, savePane(right, this.drafts)] : [first];
    const { pdf, pdfViews, reader } = this.positions;
    const open = new Set(recent);
    return {
      panes,
      focused,
      ratio,
      recent,
      pdf,
      pdfViews: Object.fromEntries(Object.entries(pdfViews).filter(([key]) => open.has(key))),
      reader: Object.fromEntries(Object.entries(reader).filter(([key]) => key === "paper" || open.has(key))),
    };
  }

  save(legacyPosition?: Extract<ProjectCommand, { type: "savePdfPosition" | "saveReaderPosition" }>) {
    const layout = this.snapshot();
    if (this.managed) {
      const signature = JSON.stringify(layout);
      if (signature === this.submitted) return;
      this.submitted = signature;
    }
    const request = ++this.request;
    const command: ProjectCommand = this.managed
      ? { type: "checkpointWorkspace", root: this.root, sessionId: this.id, layout }
      : (legacyPosition ?? { type: "saveWorkspace", root: this.root, ...workspaceSnapshot(layout) });
    void window.desktop.invoke<WorkspaceRecovery | undefined>(command).then(
      (result) => {
        if (request !== this.request) return;
        if (result?.status === "choose")
          this.notify({ message: result.message + " 请重新打开工程选择要接续的现场。", retry: false });
        else this.notify();
      },
      (error: Error) => {
        if (request !== this.request) return;
        this.submitted = undefined;
        const message = error.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
        this.notify({ message: "保存工作区时遇到问题。" + message, retry: true });
      },
    );
  }
}
