import { expect, test } from "@playwright/test";
import {
  activeTab,
  focusedPane,
  newTab,
  openDestination,
  singlePane,
  workspaceReducer,
  workspaceSnapshot,
} from "../src/renderer/workspace";

test("双栏打开优先使用目标栏中的最近实例，另一栏已有的页面不移动也不复制", () => {
  const paper = newTab({ kind: "paper" });
  const first = newTab({ kind: "file", path: "notes/a.md" });
  const second = newTab({ kind: "file", path: "notes/a.md" });
  let workspace = singlePane([paper, first, second], second.key);
  expect(openDestination(workspace, "a", paper, true)).toEqual({ id: "a", tab: paper });
  const notes = newTab({ kind: "notes" });
  expect(openDestination(workspace, "a", notes, true).id).toBe("b");
  workspace = workspaceReducer(workspace, { type: "activate", id: "b", tab: notes });
  expect(openDestination(workspace, "b", first, false)).toEqual({ id: "a", tab: second });
  workspace = workspaceReducer(workspace, { type: "activate", id: "a", tab: first });
  const third = newTab({ kind: "file", path: first.path! });
  workspace = workspaceReducer(workspace, { type: "activate", id: "b", tab: third });
  expect(openDestination(workspace, "a", third, false)).toEqual({ id: "a", tab: first });
  expect(openDestination(workspace, "a", first, true)).toEqual({ id: "b", tab: third });
  expect(openDestination(workspace, "b", first, true)).toEqual({ id: "a", tab: first });
  expect(openDestination(workspace, "b", paper, false)).toEqual({ id: "a", tab: paper });
});

test("仅明确要求新视图时在对侧创建副本，普通打开仍复用当前栏最近阅读的实例", () => {
  const original = newTab({ kind: "paper" });
  let workspace = singlePane([original]);
  const first = newTab(original, true);
  const second = newTab(original, true);
  workspace = workspaceReducer(workspace, { type: "activate", id: "b", tab: first });
  expect(openDestination(workspace, "a", original, true)).toEqual({ id: "b", tab: first });
  expect(openDestination(workspace, "a", original, "new")).toEqual({ id: "b", tab: undefined });
  workspace = workspaceReducer(workspace, { type: "activate", id: "b", tab: second });
  expect(workspaceSnapshot(workspace).tabs.map((tab) => tab.key)).toEqual([original.key, first.key, second.key]);
  expect(workspaceSnapshot(workspace).active).toBe(second.key);
  expect(openDestination(workspace, "b", original, false)).toEqual({ id: "b", tab: second });
  expect(openDestination(workspace, "b", original, "new")).toEqual({ id: "a", tab: undefined });
  workspace = workspaceReducer(workspace, { type: "activate", id: "b", tab: first });
  expect(openDestination(workspace, "b", original, false)).toEqual({ id: "b", tab: first });
  expect(activeTab(workspace.panes[0])).toBe(original);
});

test("收起空栏保持另一栏的实例、定位、焦点和改名后的路径，兼容原有阅读记录", () => {
  const paper = newTab({ kind: "paper" });
  const file = newTab({ kind: "file", path: "notes/a.pdf" });
  let workspace = singlePane([paper]);
  workspace = workspaceReducer(workspace, { type: "activate", id: "b", tab: file, target: { page: 2 } });
  workspace = workspaceReducer(workspace, { type: "focus", id: "a" });
  expect(workspaceSnapshot(workspace)).toEqual({
    tabs: [
      { key: "paper", title: "原始论文" },
      { key: file.key, title: "a.pdf", path: "notes/a.pdf" },
    ],
    active: "paper",
  });
  workspace = workspaceReducer(workspace, { type: "rename", from: "notes/a.pdf", to: "notes/b.pdf" });
  workspace = workspaceReducer(workspace, { type: "close", key: paper.key });
  const remaining = focusedPane(workspace);
  expect(workspace.panes).toHaveLength(1);
  expect(remaining.target).toEqual({ page: 2 });
  expect(activeTab(remaining)).toMatchObject({ key: file.key, title: "b.pdf", path: "notes/b.pdf" });
  expect(openDestination(workspace, remaining.id, paper, true).id).not.toBe(remaining.id);
  workspace = workspaceReducer(workspace, { type: "close", key: file.key });
  expect(workspaceSnapshot(workspace)).toEqual({ tabs: [], active: "" });
});

test("重排只改变页签顺序，分栏与跨栏移动保留原实例及其定位", () => {
  const paper = newTab({ kind: "paper" });
  const file = newTab({ kind: "file", path: "notes/a.pdf" });
  const copy = newTab({ kind: "file", path: "notes/a.pdf" });
  let workspace = singlePane([paper, file, copy]);
  workspace = workspaceReducer(workspace, { type: "activate", id: "a", tab: file, target: { page: 2 } });
  workspace = workspaceReducer(workspace, { type: "move", key: copy.key, to: { kind: "reorder", index: 0 } });
  expect(focusedPane(workspace).tabs).toEqual([copy, paper, file]);
  expect(activeTab(focusedPane(workspace))).toEqual(file);
  expect(focusedPane(workspace).target).toEqual({ page: 2 });
  workspace = workspaceReducer(workspace, { type: "move", key: file.key, to: { kind: "split", side: "left" } });
  expect(workspace.panes.map((pane) => pane.tabs)).toEqual([[file], [copy, paper]]);
  expect(workspace.panes[1]?.target).toBeUndefined();
  expect(focusedPane(workspace).target).toEqual({ page: 2 });
  workspace = workspaceReducer(workspace, { type: "move", key: copy.key, to: { kind: "across", index: 0 } });
  expect(workspace.panes.map((pane) => pane.tabs)).toEqual([[copy, file], [paper]]);
  expect(activeTab(focusedPane(workspace))).toEqual(copy);
  expect(focusedPane(workspace).target).toBeUndefined();
  workspace = workspaceReducer(workspace, { type: "move", key: paper.key, to: { kind: "across" } });
  expect(workspace.panes.map((pane) => pane.tabs)).toEqual([[copy, file, paper]]);
  expect(activeTab(focusedPane(workspace))).toEqual(paper);
});

test("单页不能分栏，已有双栏不能再次分栏，失效目标不影响布局", () => {
  const paper = newTab({ kind: "paper" });
  const single = singlePane([paper]);
  const split = { type: "move", key: paper.key, to: { kind: "split", side: "right" } } as const;
  expect(workspaceReducer(single, split)).toEqual(single);
  expect(workspaceReducer(single, { type: "move", key: paper.key, to: { kind: "across" } })).toEqual(single);
  const notes = newTab({ kind: "notes" });
  const dual = workspaceReducer(singlePane([paper, notes]), split);
  expect(dual.panes.map((pane) => pane.tabs)).toEqual([[notes], [paper]]);
  expect(workspaceReducer(dual, split)).toEqual(dual);
  expect(workspaceReducer(dual, { type: "move", key: "closed", to: { kind: "across" } })).toEqual(dual);
});
