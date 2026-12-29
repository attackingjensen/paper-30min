import { expect, test } from "@playwright/test";
import { fork } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import path from "node:path";
import { commitRevision, createProject, publishSourceSnapshot } from "../src/main/project-core";
import { ProjectService } from "../src/main/project-service";
import type { Command, OpenedProject } from "../src/shared/contracts";
import type { WorkspaceLayout, WorkspaceRecovery } from "../src/shared/workspace";
import { testRevisionFiles } from "./fixtures/document-tree";

type WorkspaceCommand = Extract<Command, { type: "open" | "closeProject" | "checkpointWorkspace" | "chooseWorkspace" }>;

type Reply = { ok: true; result: unknown } | { ok: false; error: string };

function instance(config: string) {
  const child = fork("tests/fixtures/workspace-competition.mjs", [config], {
    serialization: "advanced",
    execArgv: [],
  });
  const exit = once(child, "exit");
  const stopped = new AbortController();
  child.once("exit", () => stopped.abort());

  async function request<T = unknown>(command: WorkspaceCommand): Promise<T> {
    const reply = once(child, "message", { signal: stopped.signal });
    child.send(command);
    const [result] = (await reply) as [Reply];
    if (!result.ok) throw new Error(result.error);
    return result.result as T;
  }

  function open(root: string) {
    return request<OpenedProject>({ type: "open", root });
  }

  function checkpoint(project: OpenedProject, layout: WorkspaceLayout) {
    return request<WorkspaceRecovery | undefined>({
      type: "checkpointWorkspace",
      root: project.root,
      sessionId: project.session.id,
      layout,
    });
  }

  function choose(project: OpenedProject, id: string) {
    return request<WorkspaceRecovery>({
      type: "chooseWorkspace",
      root: project.root,
      sessionId: project.session.id,
      id,
    });
  }

  return { child, exit, request, open, checkpoint, choose };
}

function layout(title: string, ratio: number): WorkspaceLayout {
  return {
    panes: [
      { id: "a", active: "paper", tabs: [{ key: "paper", kind: "paper", title: "论文" }] },
      {
        id: "b",
        active: "note",
        tabs: [
          {
            key: "note",
            kind: "file",
            path: "notes/reading.md",
            title,
            markdown: { mode: "split", scroll: ratio * 10, readScroll: ratio * 20, cursor: 2 },
          },
        ],
      },
    ],
    focused: "b",
    recent: ["note", "paper"],
    ratio,
    pdf: {},
    pdfViews: {},
    reader: {},
  };
}

async function seed(parent: string, name: string) {
  const { root, manifest } = await createProject({ parent, name });
  const { sourceSnapshotId } = await publishSourceSnapshot({
    root,
    files: { "document.html": Buffer.from("paper") },
  });
  const { revisionId } = await commitRevision({
    root,
    baseRevision: null,
    sourceSnapshotId,
    files: testRevisionFiles(manifest.paper.id, "已发布正文"),
  });
  const service = new ProjectService(path.join(parent, "seed.json"));
  try {
    await service.dispatch({ type: "open", root });
    await fs.mkdir(path.join(root, "notes"), { recursive: true });
    await fs.writeFile(path.join(root, "notes", "reading.md"), "# Reading\n");
    await service.dispatch({ type: "closeProject", root });
  } finally {
    await service.close();
  }
  return { root, projectId: manifest.id, revisionId };
}

function workspace(root: string) {
  return path.join(root, ".paper30min", "workspace");
}

async function disk(root: string) {
  const directory = workspace(root);
  const current = await fs.readFile(path.join(directory, "current.json"));
  const pointer = JSON.parse(current.toString("utf8")) as {
    projectId: string;
    selected: { id: string } | null;
    branches: Array<{ id: string }>;
    retained: Array<{ id: string }>;
  };
  const sessions = Object.fromEntries(
    await Promise.all(
      (await fs.readdir(path.join(directory, "sessions")))
        .sort()
        .map(async (id) => [id, await fs.readFile(path.join(directory, "sessions", id, "layout.json"))] as const),
    ),
  );
  return { current, pointer, sessions };
}

async function paper(root: string, revisionId: string) {
  return {
    manifest: await fs.readFile(path.join(root, "paper30min.json")),
    document: await fs.readFile(path.join(root, "paper", "revisions", revisionId, "document.json")),
  };
}

function expectLayout(state: Awaited<ReturnType<typeof disk>>, id: string, expected: WorkspaceLayout) {
  expect(JSON.parse(state.sessions[id].toString("utf8"))).toMatchObject({
    projectId: state.pointer.projectId,
    sessionId: id,
    layout: expected,
  });
}

async function stop(worker: ReturnType<typeof instance>) {
  if (worker.child.exitCode === null && worker.child.signalCode === null) worker.child.kill();
  await worker.exit;
}

for (const { release, selectOwner } of [
  { release: "正常退出", selectOwner: true },
  { release: "强制终止", selectOwner: false },
]) {
  test(`真实进程竞争恢复工作区，${release}后接管并选择独立现场`, async () => {
    const sandbox = test.info().outputPath("projects");
    await fs.mkdir(sandbox, { recursive: true });
    const { root, projectId, revisionId } = await seed(sandbox, "Paper");
    const originalPaper = await paper(root, revisionId);
    const owner = instance(path.join(sandbox, "owner.json"));
    const contender = instance(path.join(sandbox, "contender.json"));
    const processes = [owner, contender];
    try {
      const baseline = layout("共同基线", 50);
      await owner.checkpoint(await owner.open(root), baseline);
      await owner.request({ type: "closeProject", root });
      const initial = await disk(root);
      expect(initial.pointer.projectId).toBe(projectId);
      expectLayout(initial, initial.pointer.selected!.id, baseline);

      const [a, b] = await Promise.all([owner.open(root), contender.open(root)]);
      expect(owner.child.pid).not.toBe(contender.child.pid);
      for (const project of [a, b]) {
        expect(project.workspace).toEqual({ status: "ready", layout: baseline });
        expect(project.core?.manifest.paper.currentRevision).toBe(revisionId);
      }
      expect(a.session.id).not.toBe(b.session.id);

      const layoutA = layout("甲的现场", 60);
      const layoutB = layout("乙的现场", 40);
      await owner.checkpoint(a, layoutA);
      const first = await disk(root);
      const idA = first.pointer.selected!.id;
      expect(idA).not.toBe(initial.pointer.selected!.id);
      expectLayout(first, idA, layoutA);

      await expect(contender.checkpoint(b, layoutB)).rejects.toThrow(/占用/);
      expect(await disk(root)).toEqual(first);
      expect(await paper(root, revisionId)).toEqual(originalPaper);

      if (release === "强制终止") {
        owner.child.kill("SIGKILL");
        await owner.exit;
        expect(owner.child.signalCode).toBe("SIGKILL");
      } else {
        owner.child.send("stop");
        expect(await owner.exit).toEqual([0, null]);
      }
      expect(await disk(root)).toEqual(first);

      const recovery = await contender.checkpoint(b, layoutB);
      const competing = await disk(root);
      const idB = competing.pointer.branches[0].id;
      expect(idB).not.toBe(idA);
      expect(competing.pointer.selected?.id).toBe(idA);
      expect(competing.sessions[idA]).toEqual(first.sessions[idA]);
      expectLayout(competing, idA, layoutA);
      expectLayout(competing, idB, layoutB);
      expect(recovery).toMatchObject({
        status: "choose",
        options: [
          { id: idA, titles: ["论文", "甲的现场"] },
          { id: idB, titles: ["论文", "乙的现场"] },
        ],
      });

      const observer = instance(path.join(sandbox, "observer.json"));
      processes.push(observer);
      const opened = await observer.open(root);
      expect(opened.workspace).toEqual(recovery);
      await expect(observer.choose(opened, idA)).rejects.toThrow(/占用/);
      expect(await disk(root)).toEqual(competing);

      const [selectedId, otherId, selectedLayout] = selectOwner
        ? ([idA, idB, layoutA] as const)
        : ([idB, idA, layoutB] as const);
      expect(await contender.choose(b, selectedId)).toEqual({ status: "ready", layout: selectedLayout });
      const mirror = JSON.parse(await fs.readFile(path.join(root, ".paper30min-reading.json"), "utf8"));
      expect(mirror.tabs.map((tab: { title: string }) => tab.title)).toEqual(
        selectedLayout.panes.flatMap((pane) => pane.tabs.map((tab) => tab.title)),
      );
      const chosen = await disk(root);
      expect(chosen.pointer.selected?.id).toBe(selectedId);
      expect(chosen.pointer.retained.map(({ id }) => id)).toContain(otherId);
      expect(chosen.pointer.branches).toEqual([]);
      expect(chosen.sessions[idA]).toEqual(competing.sessions[idA]);
      expect(chosen.sessions[idB]).toEqual(competing.sessions[idB]);
      await contender.request({ type: "closeProject", root });

      await expect(observer.choose(opened, otherId)).rejects.toThrow(/变化/);
      expect((await observer.open(root)).workspace).toEqual({ status: "ready", layout: selectedLayout });
      expect(await disk(root)).toEqual(chosen);
      await observer.request({ type: "closeProject", root });
      const reopened = await observer.open(root);
      expect(reopened.workspace).toEqual({ status: "ready", layout: selectedLayout });
      expect(reopened.session.id).not.toBe(opened.session.id);
      await expect(observer.checkpoint(opened, layout("迟到的现场", 55))).rejects.toThrow(/会话/);
      await expect(observer.choose(opened, otherId)).rejects.toThrow(/会话/);
      expect(await disk(root)).toEqual(chosen);
      expect(await paper(root, revisionId)).toEqual(originalPaper);
    } finally {
      await Promise.all(processes.map(stop));
    }
  });
}

test("工程整体搬迁及原路径重新利用后，旧会话和其他工程会话不能覆盖新现场", async () => {
  const sandbox = test.info().outputPath("projects");
  await fs.mkdir(sandbox, { recursive: true });
  const { root, revisionId } = await seed(sandbox, "Paper");
  const originalPaper = await paper(root, revisionId);
  const worker = instance(path.join(sandbox, "instance.json"));
  try {
    const opened = await worker.open(root);
    const saved = layout("原工程现场", 60);
    await worker.checkpoint(opened, saved);
    const original = await disk(root);
    await worker.request({ type: "closeProject", root });

    const moved = path.join(sandbox, "Moved");
    await fs.rename(root, moved);
    const replacement = await seed(sandbox, "Paper");
    expect(replacement.root).toBe(root);
    const replacementPaper = await paper(root, replacement.revisionId);
    const movedProject = await worker.open(moved);
    const newProject = await worker.open(root);
    expect(movedProject.workspace).toEqual({ status: "ready", layout: saved });
    expect(newProject.workspace).toEqual({ status: "fresh" });
    expect(movedProject.manifest.id).not.toBe(newProject.manifest.id);

    const replacementLayout = layout("另一工程现场", 40);
    await worker.checkpoint(newProject, replacementLayout);
    const newDisk = await disk(root);

    const foreign = layout("迟到的旧现场", 50);
    await expect(worker.checkpoint(opened, foreign)).rejects.toThrow(/会话/);
    await expect(worker.checkpoint({ ...movedProject, session: opened.session }, foreign)).rejects.toThrow(/会话/);
    await expect(worker.checkpoint({ ...movedProject, session: newProject.session }, foreign)).rejects.toThrow(/会话/);
    await expect(worker.checkpoint({ ...newProject, session: movedProject.session }, foreign)).rejects.toThrow(/会话/);
    expect(await disk(moved)).toEqual(original);
    expect(await disk(root)).toEqual(newDisk);
    expect(await paper(moved, revisionId)).toEqual(originalPaper);
    expect(await paper(root, replacement.revisionId)).toEqual(replacementPaper);

    const updated = layout("搬迁后保存", 70);
    await worker.checkpoint(movedProject, updated);
    await worker.request({ type: "closeProject", root: moved });
    expect((await worker.open(moved)).workspace).toEqual({ status: "ready", layout: updated });
    expect(await disk(root)).toEqual(newDisk);
    expect(await paper(moved, revisionId)).toEqual(originalPaper);
    expect(await paper(root, replacement.revisionId)).toEqual(replacementPaper);
  } finally {
    await stop(worker);
  }
});
