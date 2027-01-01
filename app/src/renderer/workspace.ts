import type {
  DocumentAddress,
  PaneId,
  SavedPane,
  SavedTab as WorkspaceTab,
  WorkspaceLayout,
} from "../shared/workspace";
import { referenceLabel } from "../shared/pdf-reference";
import type { ResultOccurrence } from "../shared/results";
import type { ResultTarget } from "./reader/ResultMarks";

export { workspaceSnapshot } from "../shared/workspace";
export type { DocumentAddress, PaneId, WorkspaceTab };
export type ResultDestination = { location: ResultOccurrence; text: string };
export type Destination = { result: ResultTarget } | ResultDestination | { page: number };
export type Side = "left" | "right";
export type TabPlacement =
  | { kind: "reorder"; index: number }
  | { kind: "across"; index?: number }
  | { kind: "split"; side: Side };

export interface Pane extends SavedPane {
  target?: Destination;
}

export interface Workspace extends Pick<WorkspaceLayout, "focused" | "ratio" | "recent"> {
  panes: [Pane] | [Pane, Pane];
}

type Action =
  | { type: "reset"; workspace: Workspace }
  | { type: "focus"; id: PaneId }
  | { type: "activate"; id: PaneId; tab: WorkspaceTab; target?: Destination; keepFocus?: boolean }
  | { type: "close"; key: string }
  | { type: "move"; key: string; to: TabPlacement }
  | { type: "resize"; ratio: number }
  | { type: "rename"; from: string; to: string }
  | { type: "translation"; revisionId: string; language: string };

export function newTab(address: DocumentAddress, duplicate = false): WorkspaceTab {
  const title =
    address.kind === "file"
      ? address.pair
        ? referenceLabel(address.pair.reference)
        : address.path.split("/").at(-1)!
      : address.kind === "paper"
        ? "原始论文"
        : "笔记";
  const key =
    address.kind === "file"
      ? crypto.randomUUID()
      : address.kind === "paper" && duplicate
        ? `paper:${crypto.randomUUID()}`
        : address.kind;
  return { ...address, key, title };
}

export function singlePane(tabs: WorkspaceTab[] = [], selected?: string): Workspace {
  const active = tabs.find((tab) => tab.key === selected)?.key ?? tabs[0]?.key ?? "";
  return {
    panes: [{ id: "a", tabs, active }],
    focused: "a",
    ratio: 50,
    recent: active ? [active, ...tabs.filter((tab) => tab.key !== active).map((tab) => tab.key)] : [],
  };
}

export function focusedPane(workspace: Workspace) {
  return workspace.panes.find((pane) => pane.id === workspace.focused)!;
}

export function activeTab(pane: Pane) {
  return pane.tabs.find((tab) => tab.key === pane.active);
}

export function openDestination(workspace: Workspace, source: PaneId, address: DocumentAddress, side: boolean | "new") {
  const origin = workspace.panes.find((pane) => pane.id === source)!;
  const other = workspace.panes.find((pane) => pane.id !== source);
  for (const pane of side === "new" ? [] : side ? [other, origin] : [origin, other]) {
    if (!pane) continue;
    const matches = pane.tabs.filter((tab) => {
      if (tab.kind !== address.kind || tab.path !== address.path) return false;
      if (tab.kind !== "file" || address.kind !== "file") return true;
      if (!address.pair) return !tab.pair;
      const { reference, paperKey } = address.pair;
      return (
        pane !== origin &&
        tab.pair?.paperKey === paperKey &&
        tab.pair.reference.kind === reference.kind &&
        tab.pair.reference.sourceSnapshotId === reference.sourceSnapshotId &&
        tab.pair.reference.sha256 === reference.sha256 &&
        (reference.kind !== "local" ||
          (tab.pair.reference.kind === "local" && tab.pair.reference.name === reference.name))
      );
    });
    if (matches.length) {
      const tab = matches.sort((a, b) => workspace.recent.indexOf(a.key) - workspace.recent.indexOf(b.key))[0];
      return { id: pane.id, tab };
    }
  }
  const id: PaneId = side && origin.tabs.length ? (source === "a" ? "b" : "a") : source;
  return { id, tab: undefined };
}

function mapPanes({ panes }: Workspace, update: (pane: Pane) => Pane): Workspace["panes"] {
  const [first, second] = panes;
  const next: Workspace["panes"] = second ? [update(first), update(second)] : [update(first)];
  return next.every((pane, index) => pane === panes[index]) ? panes : next;
}

function focus(workspace: Workspace, id: PaneId): Workspace {
  const active = workspace.panes.find((pane) => pane.id === id)!.active;
  const recent = workspace.recent.filter((key) => key !== active);
  if (active) recent.unshift(active);
  return { ...workspace, focused: id, recent };
}

function withoutTab(pane: Pane, key: string): Pane {
  const tabs = pane.tabs.filter((tab) => tab.key !== key);
  if (tabs.length === pane.tabs.length) return pane;
  if (pane.active !== key) return { ...pane, tabs };
  return { ...pane, tabs, active: tabs.at(-1)?.key ?? "", target: undefined };
}

function moveTab(workspace: Workspace, key: string, to: TabPlacement): Workspace {
  const source = workspace.panes.find((pane) => pane.tabs.some((tab) => tab.key === key));
  if (!source) return workspace;
  const tab = source.tabs.find((tab) => tab.key === key)!;
  const active = source.active === key;
  if (to.kind === "reorder") {
    if (to.index < 0 || to.index >= source.tabs.length || source.tabs[to.index] === tab) return workspace;
    const tabs = source.tabs.filter((item) => item !== tab);
    tabs.splice(to.index, 0, tab);
    const panes = mapPanes(workspace, (pane) => (pane === source ? { ...pane, tabs } : pane));
    return active ? focus({ ...workspace, panes }, source.id) : { ...workspace, panes };
  }
  const other = workspace.panes.find((pane) => pane !== source);
  if (to.kind === "split" && (other || source.tabs.length === 1)) return workspace;
  if (to.kind === "across" && !other) return workspace;

  const tabs = other ? [...other.tabs] : [];
  tabs.splice(to.kind === "across" ? (to.index ?? tabs.length) : 0, 0, tab);
  const otherId = source.id === "a" ? "b" : "a";
  const destination: Pane = {
    id: active ? source.id : otherId,
    tabs,
    active: key,
    target: active ? source.target : undefined,
  };
  const remaining: Pane = { ...withoutTab(source, key), id: active ? otherId : source.id };
  const left = to.kind === "split" ? to.side === "left" : other === workspace.panes[0];
  const panes: Workspace["panes"] = !remaining.tabs.length
    ? [destination]
    : left
      ? [destination, remaining]
      : [remaining, destination];
  return focus({ ...workspace, panes }, destination.id);
}

export function workspaceReducer(workspace: Workspace, action: Action): Workspace {
  switch (action.type) {
    case "reset":
      return action.workspace;
    case "resize":
      return { ...workspace, ratio: action.ratio };
    case "focus":
      return focus(workspace, action.id);
    case "activate": {
      const { id, tab, target } = action;
      const panes: Workspace["panes"] = workspace.panes.some((pane) => pane.id === id)
        ? mapPanes(workspace, (pane) => {
            if (pane.id !== id) return pane;
            const tabs = pane.tabs.some((item) => item.key === tab.key) ? pane.tabs : [...pane.tabs, tab];
            return { ...pane, tabs, active: tab.key, target };
          })
        : [workspace.panes[0], { id, tabs: [tab], active: tab.key, target }];
      const updated = focus({ ...workspace, panes }, id);
      return action.keepFocus ? focus(updated, workspace.focused) : updated;
    }
    case "move":
      return moveTab(workspace, action.key, action.to);
    case "close": {
      const remaining = mapPanes(workspace, (pane) => {
        const rest = withoutTab(pane, action.key);
        if (!rest.tabs.some((tab) => tab.kind === "file" && tab.pair?.paperKey === action.key)) return rest;
        return {
          ...rest,
          tabs: rest.tabs.map((tab) =>
            tab.kind === "file" && tab.pair?.paperKey === action.key
              ? { ...tab, pair: { ...tab.pair, paperKey: null } }
              : tab,
          ),
        };
      });
      const [first, second] = remaining;
      const panes: Workspace["panes"] =
        second && !first.tabs.length ? [second] : !second?.tabs.length ? [first] : remaining;
      const recent = workspace.recent.filter((key) => key !== action.key);
      return focus({ ...workspace, panes, recent }, panes.length === 1 ? panes[0].id : workspace.focused);
    }
    case "rename":
      return {
        ...workspace,
        panes: mapPanes(workspace, (pane) => ({
          ...pane,
          tabs: pane.tabs.map((tab) =>
            tab.path === action.from ? { ...tab, path: action.to, title: action.to.split("/").at(-1)! } : tab,
          ),
        })),
      };
    case "translation":
      return {
        ...workspace,
        panes: mapPanes(workspace, (pane) => {
          const target = pane.target;
          return target &&
            "result" in target &&
            target.result.revisionId === action.revisionId &&
            target.result.view?.language === action.language
            ? { ...pane, target: undefined }
            : pane;
        }),
      };
  }
}
