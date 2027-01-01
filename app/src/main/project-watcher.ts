import { watch, type FSWatcher } from "node:fs";
import path from "node:path";
import type { ProjectChange, ProjectHead } from "../shared/contracts.js";
import { pdfReferenceDirectory } from "../shared/pdf-reference.js";
import { manifestName } from "./project-files.js";
import { indexBudget, indexDigest, managedDirectory, readBytes } from "./translation/files.js";

type Translation = Extract<ProjectChange, { kind: "translation" }>;

async function readIndexDigest(root: string, relative: string) {
  const directory = await managedDirectory(root, relative, false);
  if (!directory) return;
  return indexDigest(await readBytes(path.join(directory, "index.json"), indexBudget, "译文 index"));
}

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
    if (path.startsWith(pdfReferenceDirectory + "/") && path.endsWith(".pdf")) {
      this.objects.set(path, { kind: "document", path });
      return;
    }
    if (path.split("/").some((part) => part.startsWith(".") || part === "node_modules")) return;
    if (event === "rename") this.paths.add(path);
    this.objects.set(path, { kind: "document", path });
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
  const translations = new Map<string, { digest: string | undefined; local: boolean }>();

  async function notifyTranslation(root: string, change: Translation, committed?: string) {
    const key = `.paper30min/revisions/${change.revisionId}/translations/${change.language}`;
    const previous = translations.get(key);
    const next = { digest: previous?.digest, local: false };
    translations.set(key, next);
    const digest =
      committed && (!previous || previous.local) ? committed : await readIndexDigest(root, key).catch(() => undefined);
    if (translations.get(key) !== next) return;
    next.digest = digest;
    next.local = digest !== undefined && digest === committed;
    if (!digest || digest !== previous?.digest) send([change]);
  }

  function disconnect(error: Error) {
    if (closed) return;
    watcher?.close();
    watcher = undefined;
    watchingRoot = undefined;
    translations.clear();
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
              if (watcher !== current) return;
              const others = changes.filter((change) => change.kind !== "translation");
              if (others.length) send(others);
              for (const change of changes) {
                if (change.kind === "translation") void notifyTranslation(root, change);
                if (change.kind === "recover") translations.clear();
              }
            },
            () => {
              if (watcher !== current) return;
              translations.clear();
              send([{ kind: "recover" }]);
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
    committed(root: string, change: Translation, digest?: string) {
      if (root !== watchingRoot) return;
      if (digest) void notifyTranslation(root, change, digest);
      else send([change]);
    },
    close() {
      closed = true;
      watchingRoot = undefined;
      translations.clear();
      watcher?.close();
      watcher = undefined;
      clearTimeout(timer);
    },
  };
}
