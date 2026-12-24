import { watch, type FSWatcher } from "node:fs";
import type { ProjectChange, ProjectHead } from "../shared/contracts.js";
import { manifestName } from "./project-files.js";

type Translation = Extract<ProjectChange, { kind: "translation" }>;

export class ProjectChanges {
  private readonly paths = new Set<string>();
  private readonly objects = new Map<string, ProjectChange>();
  private manifest = false;
  private recover = false;

  add(event: "change" | "rename", filename: string | null) {
    if (!filename) {
      this.recover = true;
      return;
    }
    const path = filename.replaceAll("\\", "/");
    if (path === manifestName) {
      this.manifest = true;
      return;
    }
    const sidecar = /^\.paper30min\/revisions\/([^/]+)\/(annotations|verification)\.json$/.exec(path);
    if (sidecar) {
      this.objects.set(path, {
        kind: sidecar[2] === "annotations" ? "annotations" : "verification",
        revisionId: sidecar[1],
      });
      return;
    }
    const index = /^\.paper30min\/revisions\/([^/]+)\/translations\/(zh|en)\/index\.json$/.exec(path);
    if (index) {
      this.objects.set(path, {
        kind: "translation",
        revisionId: index[1],
        language: index[2] === "zh" ? "zh" : "en",
      });
      return;
    }
    if (path.split("/").some((part) => part.startsWith(".") || part === "node_modules")) return;
    if (event === "rename") this.paths.add(path);
    this.objects.set(path, { kind: "document", path });
  }

  committed({ revisionId, language }: Translation) {
    this.objects.delete(`.paper30min/revisions/${revisionId}/translations/${language}/index.json`);
  }

  async collect(head: () => Promise<ProjectHead>): Promise<ProjectChange[]> {
    if (this.recover) return [{ kind: "recover" }];
    const changes = Array.from(this.objects.values());
    if (this.paths.size) changes.push({ kind: "directory", paths: Array.from(this.paths) });
    if (this.manifest) {
      const { currentRevision } = await head();
      if (currentRevision === undefined) return [{ kind: "recover" }];
      changes.push({ kind: "current", revisionId: currentRevision });
    }
    return changes;
  }
}

export function watchProject(head: () => Promise<ProjectHead>, send: (changes: ProjectChange[]) => void) {
  let closed = false;
  let watcher: FSWatcher | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending = new ProjectChanges();
  let watchingRoot: string | undefined;

  function disconnect(error: Error) {
    if (closed) return;
    watcher?.close();
    watcher = undefined;
    watchingRoot = undefined;
    clearTimeout(timer);
    pending = new ProjectChanges();
    send([{ kind: "error", message: "文件监听失败：" + error.message }]);
    timer = setTimeout(connect, 2000);
  }

  async function connect() {
    try {
      const { root } = await head();
      if (closed) return;
      watchingRoot = root;
      const current = watch(root, { recursive: true }, (event, filename) => {
        if (watcher !== current) return;
        pending.add(event, filename);
        if (timer) return;
        timer = setTimeout(() => {
          timer = undefined;
          const batch = pending;
          pending = new ProjectChanges();
          void batch.collect(head).then(
            (changes) => {
              if (watcher === current && changes.length) send(changes);
            },
            () => {
              if (watcher === current) send([{ kind: "recover" }]);
            },
          );
        }, 120);
      });
      watcher = current;
      timer = undefined;
      current.on("error", (error) => {
        if (watcher === current) disconnect(error);
      });
      current.on("close", () => {
        if (watcher === current) disconnect(new Error("文件监听已中断，正在重连。"));
      });
      send([{ kind: "recover" }]);
    } catch (error) {
      disconnect(error as Error);
    }
  }

  void connect();
  return {
    committed(root: string, change: Translation) {
      if (root !== watchingRoot) return;
      pending.committed(change);
      send([change]);
    },
    close() {
      closed = true;
      watcher?.close();
      watcher = undefined;
      clearTimeout(timer);
    },
  };
}
