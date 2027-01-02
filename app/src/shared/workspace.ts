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

type ViewPositions = Required<Pick<ReadingState, "pdf" | "pdfViews">>;

interface WorkspaceDraft {
  id: string;
  kind: "correction" | "source" | "markdown";
  tab?: string;
  title: string;
  payload: string;
}

export interface WorkspaceLayout extends ViewPositions {
  panes: [SavedPane] | [SavedPane, SavedPane];
  focused: PaneId;
  ratio: number;
  recent: string[];
  drafts?: WorkspaceDraft[];
}

export function workspaceSnapshot({
  panes,
  focused,
}: Pick<WorkspaceLayout, "panes" | "focused">): Pick<ReadingState, "tabs" | "active"> {
  return {
    tabs: panes.flatMap((pane) => pane.tabs.map(({ kind: _kind, ...tab }) => tab)),
    active: panes.find((pane) => pane.id === focused)!.active,
  };
}
