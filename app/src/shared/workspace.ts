import type { DocumentTab, ReadingState } from "./contracts.js";
import type { PdfReference } from "./pdf-reference.js";

export type PaneId = "a" | "b";
export type DocumentAddress =
  | { kind: "file"; path: string; pair?: { paperKey: string | null; reference: PdfReference } }
  | { kind: "paper" | "notes"; path?: undefined };
export type SavedTab = DocumentTab & DocumentAddress;

export interface SavedPane {
  id: PaneId;
  tabs: SavedTab[];
  active: string;
}

export type ViewPositions = Required<Pick<ReadingState, "pdf" | "pdfViews" | "reader">>;

export interface WorkspaceDraft {
  id: string;
  kind: "correction" | "source" | "markdown";
  tab?: string;
  title: string;
  payload: string;
}

export type DraftCopy = WorkspaceDraft | { id: string; kind: "raw"; title: string; payload: string };

export interface WorkspaceLayout extends ViewPositions {
  panes: [SavedPane] | [SavedPane, SavedPane];
  focused: PaneId;
  ratio: number;
  recent: string[];
  drafts?: WorkspaceDraft[];
}

export interface WorkspaceChoice {
  id: string;
  savedAt: string;
  titles: string[];
  tabs: number;
  drafts?: number;
}

export type WorkspaceRecovery =
  | { status: "fresh" }
  | { status: "ready"; layout: WorkspaceLayout; warning?: string }
  | { status: "choose"; message: string; options: WorkspaceChoice[]; recoverable?: DraftCopy[] };

export function workspaceSnapshot({
  panes,
  focused,
}: Pick<WorkspaceLayout, "panes" | "focused">): Pick<ReadingState, "tabs" | "active"> {
  return {
    tabs: panes.flatMap((pane) => pane.tabs.map(({ kind: _kind, ...tab }) => tab)),
    active: panes.find((pane) => pane.id === focused)!.active,
  };
}

export function readingProjection(layout: WorkspaceLayout): ReadingState {
  const { reader, pdf, pdfViews } = layout;
  return { ...workspaceSnapshot(layout), reader, pdf, pdfViews };
}
