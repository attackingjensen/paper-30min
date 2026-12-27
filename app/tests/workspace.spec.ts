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
