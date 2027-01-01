import type { OpenedProject, PdfPosition, ProjectCommand } from "../shared/contracts";
import type { ReadingPosition } from "../shared/reader/position";
import type { SavedPane, ViewPositions, WorkspaceLayout, WorkspaceRecovery } from "../shared/workspace";
import { WorkspaceDrafts, type DraftOwner } from "./workspace-drafts";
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
  readonly managed: boolean;
  readonly drafts: WorkspaceDrafts;
  private pending = Promise.resolve(true);
  private readonly discarding = new Set<DraftOwner>();
  private workspace: Workspace;
  private request = 0;
  private submitted?: string;
  private warning?: WorkspaceWarning;

  constructor(
    project: OpenedProject,
    pendingPdf: string | undefined,
    private readonly notify: (issue?: WorkspaceWarning) => void,
  ) {
    this.root = project.root;
    this.id = project.session.id;
    this.managed = !!project.workspace;
    const layout = project.workspace?.status === "ready" ? project.workspace.layout : undefined;
    this.drafts = new WorkspaceDrafts(layout, () => this.save());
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

  update(workspace: Workspace) {
    this.workspace = workspace;
    this.save();
  }

  savePdf(tab: Extract<WorkspaceTab, { kind: "file" }>, position: PdfPosition) {
    this.positions.pdfViews[tab.key] = position;
    if (!tab.pair) this.positions.pdf[tab.path] = position;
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
    const first = savePane(left, this.drafts.markdown);
    const panes: WorkspaceLayout["panes"] = right ? [first, savePane(right, this.drafts.markdown)] : [first];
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
    const request = ++this.request;
    this.pending = this.managed
      ? this.pending.then(() => request === this.request && this.persist(request, legacyPosition))
      : this.persist(request, legacyPosition);
  }

  async flush(discard?: DraftOwner) {
    if (discard) this.discarding.add(discard);
    try {
      this.submitted = undefined;
      this.save();
      for (;;) {
        const current = this.pending;
        const success = await current;
        if (current === this.pending) return success;
      }
    } finally {
      if (discard) this.discarding.delete(discard);
    }
  }

  private async persist(
    request: number,
    legacyPosition?: Extract<ProjectCommand, { type: "savePdfPosition" | "saveReaderPosition" }>,
  ) {
    try {
      const layout = this.snapshot();
      let signature: string | undefined;
      if (this.managed) {
        const drafts = await this.drafts.snapshot(layout, { discarding: this.discarding });
        if (request !== this.request) return false;
        if (drafts.length) layout.drafts = drafts;
        signature = JSON.stringify(layout);
        if (signature === this.submitted) {
          this.notify(this.warning);
          return true;
        }
      }
      const command: ProjectCommand = this.managed
        ? { type: "checkpointWorkspace", root: this.root, sessionId: this.id, layout }
        : (legacyPosition ?? { type: "saveWorkspace", root: this.root, ...workspaceSnapshot(layout) });
      const result = await window.desktop.invoke<WorkspaceRecovery | undefined>(command);
      this.warning =
        result?.status === "choose"
          ? { message: result.message + " 当前输入已单独保留。重开工程时请选择要接续的现场。", retry: false }
          : undefined;
      this.submitted = request === this.request ? signature : undefined;
      if (request === this.request) this.notify(this.warning);
      return true;
    } catch (error) {
      if (request === this.request) {
        this.submitted = undefined;
        const message = (error as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, "");
        this.notify({ message: "保存工作区时遇到问题。" + message, retry: true });
      }
      return false;
    }
  }
}
