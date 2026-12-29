import * as fs from "node:fs/promises";
import { isProjectQuery } from "../shared/contracts.js";
import { constants } from "node:fs";
import { snapshotLocalPdf } from "./pdf/snapshot.js";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { releaseProjectWriter, retainProjectWriter, withProjectWriteLock } from "./project-writer.js";
import { renameManaged } from "./managed-rename.js";
import { listProjectFiles, manifestName } from "./project-files.js";
import {
  canonicalRoot,
  createProject,
  originalPdfId,
  updateInitialImport,
  verifyOriginalPdf,
  openProject,
  parseProjectIdentity,
  parseProjectManifest,
  readManagedJson,
  readRevisionAsset,
} from "./project-core.js";
import { readUpdateCandidateAsset } from "./document/candidate-store.js";
import type {
  Command,
  CoreCommand,
  CreateInput,
  CreatedPdfProject,
  DocumentRecord,
  Manifest,
  OpenedProject,
  Preferences,
  Project,
  ReadingState,
  MarkdownFile,
  MarkdownSave,
} from "../shared/contracts.js";

const directories = ["text", "notes", "memories", "tmp"];
const invalidName = /[<>:"/\\|?*]/;
const readingName = ".paper30min-reading.json";
export interface AgentFile {
  bytes: Buffer;
  version: string;
}

function validateReading(value: ReadingState): ReadingState {
  if (
    !value ||
    !Array.isArray(value.tabs) ||
    value.tabs.length > 100 ||
    typeof value.active !== "string" ||
    !value.pdf ||
    typeof value.pdf !== "object" ||
    Array.isArray(value.pdf) ||
    (value.pdfViews !== undefined &&
      (!value.pdfViews || typeof value.pdfViews !== "object" || Array.isArray(value.pdfViews)))
  )
    throw new Error("阅读位置文件已损坏。");
  for (const tab of value.tabs) {
    if (!tab || typeof tab.key !== "string" || typeof tab.title !== "string") throw new Error("文档标签无效。");
    if (tab.path) relativePath(tab.path);
    if (
      tab.markdown &&
      (!["read", "edit", "split"].includes(tab.markdown.mode) ||
        !Number.isFinite(tab.markdown.scroll) ||
        tab.markdown.scroll < 0 ||
        (tab.markdown.readScroll !== undefined &&
          (!Number.isFinite(tab.markdown.readScroll) || tab.markdown.readScroll < 0)) ||
        !Number.isInteger(tab.markdown.cursor) ||
        tab.markdown.cursor < 0)
    )
      throw new Error("Markdown 阅读位置无效。");
  }
  for (const file of Object.keys(value.pdf)) relativePath(file);
  for (const p of [...Object.values(value.pdf), ...Object.values(value.pdfViews ?? {})]) {
    if (
      !p ||
      !Number.isInteger(p.page) ||
      p.page < 1 ||
      !Number.isFinite(p.x) ||
      p.x < 0 ||
      !Number.isFinite(p.y) ||
      p.y < 0 ||
      !Number.isFinite(p.zoom) ||
      p.zoom < 0.2 ||
      p.zoom > 60 ||
      (p.scrollStrategy !== undefined && !["vertical", "horizontal"].includes(p.scrollStrategy)) ||
      (p.spreadMode !== undefined && !["none", "odd", "even"].includes(p.spreadMode)) ||
      (p.rotation !== undefined && (!Number.isInteger(p.rotation) || p.rotation < 0 || p.rotation > 3))
    )
      throw new Error("PDF 阅读位置无效。");
  }
  if (value.reader !== undefined) {
    if (!value.reader || typeof value.reader !== "object" || Array.isArray(value.reader))
      throw new Error("Full 阅读位置无效。");
    for (const [tab, p] of Object.entries(value.reader)) {
      if (
        !tab ||
        !p ||
        typeof p.revisionId !== "string" ||
        !["source", "translation"].includes(p.view) ||
        (p.language !== undefined && (p.view !== "translation" || !["en", "zh"].includes(p.language))) ||
        (p.sourceLanguage !== undefined && !["en", "zh", "other"].includes(p.sourceLanguage)) ||
        !p.anchor ||
        typeof p.anchor.kind !== "string" ||
        (p.parentSectionId !== null && typeof p.parentSectionId !== "string") ||
        typeof p.excerpt !== "string" ||
        p.excerpt.length > 4096 ||
        !Number.isFinite(p.offsetWithinAnchor) ||
        !Number.isFinite(p.scrollTop) ||
        p.scrollTop < 0 ||
        typeof p.capturedAt !== "string"
      )
        throw new Error("Full 阅读位置无效。");
    }
  }
  return value;
}

function validName(name: string) {
  if (
    !name ||
    name !== name.trim() ||
    invalidName.test(name) ||
    Array.from(name).some((character) => character.charCodeAt(0) < 32) ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ||
    name === "." ||
    name === ".."
  ) {
    throw new Error("名称不可为空，也不能包含路径分隔符或 Windows 保留字符。");
  }
}

function relativePath(value: string) {
  if (typeof value !== "string" || !value || value.includes("\\") || path.posix.isAbsolute(value))
    throw new Error("需要工程内相对路径。");
  const parts = value.split("/");
  parts.forEach(validName);
  if (parts[0].toLowerCase() === manifestName || parts[0].startsWith(".paper30min-"))
    throw new Error("不能操作工程清单或内部临时文件。");
  return value;
}

async function atomicJson(file: string, value: unknown, signal?: AbortSignal) {
  const temporary = path.join(path.dirname(file), `.paper30min-${randomUUID()}.tmp`);
  try {
    const handle = await fs.open(temporary, "wx");
    try {
      await handle.writeFile(JSON.stringify(value, null, 2) + "\n");
      await handle.sync();
    } finally {
      await handle.close();
    }
    signal?.throwIfAborted();
    await renameManaged(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function isLegacyLibrary(root: string) {
  try {
    return (
      (await fs.lstat(path.join(root, "database"))).isDirectory() &&
      (await fs.lstat(path.join(root, "database", "library.sqlite"))).isFile() &&
      (await fs.lstat(path.join(root, "attachments"))).isDirectory()
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

function parseManifest(value: unknown): Manifest {
  if (value && typeof value === "object" && "formatVersion" in value && value.formatVersion === 2) {
    const { id, name, paperId } = parseProjectIdentity(value);
    return {
      formatVersion: 1,
      id,
      name,
      paper: { id: paperId, path: "", sha256: "0".repeat(64) },
    };
  }
  const m = value as Manifest;
  const record = (r: DocumentRecord) => {
    if (!r || typeof r.id !== "string" || !r.id || !/^[a-f0-9]{64}$/.test(r.sha256))
      throw new Error("工程文档身份无效。");
    relativePath(r.path);
  };
  if (!m || m.formatVersion !== 1 || typeof m.id !== "string" || !m.id || typeof m.name !== "string")
    throw new Error("工程清单格式不支持或已损坏。");
  record(m.paper);
  return m;
}

function ensureAvailablePath(manifest: Manifest, relative: string, ownId?: string) {
  if (manifest.paper.id !== ownId && manifest.paper.path.toLowerCase() === relative.toLowerCase()) {
    throw new Error("此路径已关联另一份文档，请选择该文档自己的文件。");
  }
}

type WorkspaceCommand = Exclude<
  Extract<Exclude<Command, CoreCommand>, { root: string }>,
  { type: "open" | "closeProject" | "projectHead" }
>;
type Session = OpenedProject["session"] & { projectId: string };
class EditConflict extends Error {
  constructor(readonly file: MarkdownFile | null) {
    super("文件已被修改。");
  }
}

export interface AgentProject {
  root: string;
  sessionId: string;
}

export class ProjectService {
  private creation = new Map<string, AbortController>();
  private queue: Promise<unknown> = Promise.resolve();
  private sessions = new Map<string, Session | "opening" | "closing" | "closed">();
  private closed = false;
  private coreWork = new Map<Promise<void>, string | undefined>();
  private draining = new Map<string, Promise<void>>();

  constructor(private configFile: string) {}

  cancelCreations() {
    for (const controller of this.creation.values()) controller.abort();
  }

  async close() {
    this.closed = true;
    this.cancelCreations();
    await this.queue;
    await Promise.all([...this.coreWork.keys(), ...this.draining.values()]);
    await Promise.all(Array.from(this.sessions.keys(), releaseProjectWriter));
    this.sessions.clear();
  }

  private async activeManifest(root: string, sessionId?: string) {
    const session = this.sessions.get(root);
    if (typeof session === "string") throw new Error("工程已关闭，请重新打开。");
    if (sessionId !== undefined && session?.id !== sessionId) throw new Error("工程会话已更换，请重新发起任务。");
    const current = await this.manifest(root);
    if (session && session.projectId !== current.manifest.id) throw new Error("工程身份已改变，请重新打开。");
    return current;
  }

  agentProject(directory: string, sessionId?: string): Promise<AgentProject> {
    return this.serialize(async () => {
      const root = await canonicalRoot(directory);
      const { manifest } = await this.activeManifest(root, sessionId);
      const session = this.sessions.get(root);
      if (typeof session === "object") return { root, sessionId: session.id };
      const id = randomUUID();
      this.sessions.set(root, { id, projectId: manifest.id, state: "ready" });
      return { root, sessionId: id };
    });
  }

  retainAgentWriter({ root, sessionId }: AgentProject) {
    return this.serialize(async () => {
      await this.activeManifest(root, sessionId);
      return retainProjectWriter(root);
    });
  }

  admitCore<T extends CoreCommand>(command: T): Promise<T> {
    return this.serialize(async () => {
      if (!("root" in command)) return command;
      const root = await canonicalRoot(command.root);
      if (
        command.type !== "coreOpen" &&
        command.type !== "coreTranslationStop" &&
        command.type !== "corePdfStop" &&
        this.sessions.has(root)
      )
        await this.activeManifest(root);
      return { ...command, root };
    });
  }

  async runCore<T extends CoreCommand, R>(command: T, operation: (admitted: T) => Promise<R>): Promise<R> {
    const admitted = await this.admitCore(command);
    const { promise, resolve } = Promise.withResolvers<void>();
    this.coreWork.set(promise, "root" in admitted ? admitted.root : undefined);
    try {
      if (this.closed) throw new Error("工程服务已关闭。");
      return await operation(admitted);
    } finally {
      this.coreWork.delete(promise);
      resolve();
      // 已受理的任务可能在工程关闭后写入恢复记录。若已重新打开，写入权归新会话保留。
      if ("root" in admitted) {
        if (this.closed) await releaseProjectWriter(admitted.root);
        else
          await this.serialize(async () => {
            if (this.sessions.get(admitted.root) === "closed") await releaseProjectWriter(admitted.root);
          });
      }
    }
  }

  private async open(root: string, defaultFolder?: string): Promise<OpenedProject> {
    const previous = this.sessions.get(root);
    this.sessions.set(root, "opening");
    let opened: OpenedProject;
    try {
      const { manifest } = await this.manifest(root).catch(async (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        if (await isLegacyLibrary(root))
          throw new Error("旧书库不支持直接打开或批量导入。可用“从 PDF 新建工程”单独选择原始 PDF。");
        throw new Error("未找到工程清单，请选择包含 paper30min.json 的工程文件夹。");
      });
      const project = await this.snapshot(root, manifest);
      const core = manifest.paper.path === "" ? await openProject(root).catch(() => null) : null;
      if (core && core.manifest.id !== manifest.id) throw new Error("工程身份已改变，请重新打开。");
      const session: OpenedProject["session"] = {
        id: typeof previous === "object" && previous.projectId === manifest.id ? previous.id : randomUUID(),
        state: manifest.paper.path === "" && !core?.currentRevision ? "recovery" : "ready",
      };
      opened = { ...project, session, core };
      if (
        core &&
        (core.importRecord?.pdfSourceSnapshotId || project.files.some((file) => file.path.endsWith("/paper.pdf")))
      ) {
        const pdfSourceSnapshotId = await originalPdfId(core).catch(() => undefined);
        if (pdfSourceSnapshotId) opened.pdfSourceSnapshotId = pdfSourceSnapshotId;
      }
      this.sessions.set(root, { ...session, projectId: manifest.id });
    } catch (error) {
      await this.closeProject(root);
      throw error;
    }
    try {
      await this.remember(opened, defaultFolder);
    } catch (error) {
      opened.recentWarning = "最近工程登记未更新：" + (error as Error).message;
    }
    return opened;
  }

  async drainProject(directory: string, stop: (root: string) => Promise<void>) {
    // 只在工程队列里切换状态。任务落定本身可能还要经过同一队列。
    const { done } = await this.serialize(async () => {
      const root = this.sessions.has(directory) ? directory : await canonicalRoot(directory);
      const current = this.draining.get(root);
      if (current) return { done: current };
      this.sessions.set(root, "closing");
      const pending = [...this.coreWork].filter(([, target]) => target === root).map(([done]) => done);
      const done = Promise.all([stop(root), ...pending])
        .then(() => this.closeProject(root))
        .finally(() => this.draining.delete(root));
      this.draining.set(root, done);
      return { done };
    });
    await done;
  }

  private async closeProject(root: string) {
    if (!this.sessions.has(root)) root = await canonicalRoot(root);
    if (this.sessions.get(root) === "closed") return;
    this.sessions.set(root, "closing");
    await releaseProjectWriter(root);
    this.sessions.set(root, "closed");
  }

  dispatch(command: Exclude<Command, CoreCommand>, signal?: AbortSignal): Promise<unknown> {
    if (command.type === "cancelCreate") {
      this.creation.get(command.operationId)?.abort();
      return Promise.resolve();
    }
    if (command.type === "create") {
      const operationId = command.input.operationId;
      if (this.creation.has(operationId)) return Promise.reject(new Error("创建任务已存在。"));
      const controller = new AbortController();
      this.creation.set(operationId, controller);
      return this.serialize<unknown>(() => this.create(command.input, controller.signal)).finally(() =>
        this.creation.delete(operationId),
      );
    }
    return this.serialize(() => this.execute(command, signal));
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(new Error("工程服务已关闭。"));
    const result = this.queue.then(operation);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private agentPath(root: string, absolute: string) {
    const relative = path.relative(root, absolute).split(path.sep).join("/");
    relativePath(relative);
    if (relative.split("/").some((part) => part.startsWith("."))) throw new Error("Agent 不能访问工程内部文件。");
    return relative;
  }

  private writablePath(manifest: Manifest, relative: string) {
    relativePath(relative);
    if (relative.split("/").some((part) => part.startsWith("."))) throw new Error("不能写入工程内部文件。");
    const lower = relative.toLowerCase();
    if (
      (lower.startsWith("text/") && !/\.(md|markdown)$/.test(lower)) ||
      lower.startsWith("sources/") ||
      lower.startsWith("paper/revisions/") ||
      lower === "paper" ||
      /\.pdf$/i.test(lower) ||
      (manifest.paper.path !== "" && manifest.paper.path.toLowerCase() === lower)
    )
      throw new Error("原始论文、图片和内部文件不能作为自由成果覆盖。");
  }

  readAgentFile(root: string, absolute: string, sessionId?: string): Promise<AgentFile> {
    return this.serialize(async () => {
      if (sessionId !== undefined) await this.activeManifest(await canonicalRoot(root), sessionId);
      const relative = this.agentPath(root, absolute);
      const file = await this.resolve(root, relative);
      const handle = await fs.open(file, "r");
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > 2 * 1024 * 1024 || /\.pdf$/i.test(relative))
          throw new Error("read 支持 2 MiB 内普通文件；PDF 请使用论文读取工具。");
        const bytes = await handle.readFile();
        if (bytes.length > 2 * 1024 * 1024) throw new Error("文件超过读取预算。");
        return {
          bytes,
          version: createHash("sha256").update(bytes).digest("hex"),
        };
      } finally {
        await handle.close();
      }
    });
  }

  writeAgentFile(
    root: string,
    absolute: string,
    text: string,
    version: string | null,
    signal: AbortSignal,
    sessionId?: string,
  ): Promise<MarkdownSave> {
    return this.serialize(async () => {
      signal.throwIfAborted();
      const relative = this.agentPath(root, absolute);
      root = await canonicalRoot(root);
      return this.write(
        root,
        async (manifest) => {
          this.writablePath(manifest, relative);
          return this.saveText(root, relative, text, version, signal);
        },
        sessionId,
      );
    });
  }

  private async preferences(): Promise<Preferences> {
    try {
      const p = JSON.parse(await fs.readFile(this.configFile, "utf8")) as Preferences;
      if (
        (p.defaultFolder !== null && typeof p.defaultFolder !== "string") ||
        !Array.isArray(p.recent) ||
        p.recent.some((r) => typeof r.root !== "string" || typeof r.name !== "string") ||
        (p.resultOpen !== undefined &&
          (!p.resultOpen ||
            typeof p.resultOpen !== "object" ||
            Array.isArray(p.resultOpen) ||
            Object.entries(p.resultOpen).some(
              ([kind, position]) => !["note", "explanation"].includes(kind) || !["current", "side"].includes(position),
            )))
      )
        throw new Error("本机配置已损坏。");
      return p;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { defaultFolder: null, recent: [] };
      throw error;
    }
  }

  private async reading(root: string): Promise<ReadingState> {
    const file = path.join(root, readingName);
    try {
      if ((await fs.lstat(file)).isSymbolicLink()) throw new Error("阅读位置文件不能为符号链接。");
      if ((await fs.stat(file)).size > 1024 * 1024) throw new Error("阅读位置文件过大。");
      return validateReading(JSON.parse(await fs.readFile(file, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { tabs: [], active: "", pdf: {} };
      throw error;
    }
  }

  private async savePreferences(p: Preferences) {
    await fs.mkdir(path.dirname(this.configFile), { recursive: true });
    await atomicJson(this.configFile, p);
  }

  private async writableFolder(folder: string) {
    try {
      if (!path.isAbsolute(folder) || !(await fs.stat(folder)).isDirectory()) throw new Error();
      await fs.access(folder, constants.W_OK);
      const probe = path.join(folder, `.paper30min-${randomUUID()}.tmp`);
      await fs.writeFile(probe, "", { flag: "wx" });
      await fs.unlink(probe);
    } catch {
      throw new Error("工程文件夹不存在或不可写，请重新选择保存位置。");
    }
  }

  private async remember(project: Project, defaultFolder?: string) {
    const p = await this.preferences();
    p.recent = [
      { root: project.root, name: project.manifest.name },
      ...p.recent.filter((r) => r.root !== project.root),
    ].slice(0, 20);
    if (defaultFolder !== undefined) p.defaultFolder = defaultFolder;
    await this.savePreferences(p);
  }

  private async create(input: CreateInput, signal: AbortSignal): Promise<CreatedPdfProject> {
    if (signal.aborted) throw new Error("已取消创建工程。");
    const { root, manifest } = await createProject({ parent: input.parent, name: input.name });
    try {
      signal.throwIfAborted();
      const result = await snapshotLocalPdf({ root, source: input.source, signal });
      signal.throwIfAborted();
      if (!result.ok) {
        const reasons: Record<string, string> = {
          "pdf-budget-exceeded": "PDF 超过 50 MiB，请选择较小的文件。",
          "pdf-page-count-invalid": "请选择 1 至 1000 页的 PDF。",
          "pdf-encrypted": "请先解除 PDF 的密码保护。",
          "pdf-invalid": "所选文件不是有效的 PDF。",
          "pdf-read-failed": "无法读取原始 PDF，请重新选择文件。",
        };
        throw new Error(reasons[result.diagnostic.code] ?? "无法保存原始 PDF，请检查文件和磁盘空间。");
      }
      for (const directory of directories) await fs.mkdir(path.join(root, directory));
      await fs.mkdir(path.join(root, ".pi", "sessions"), { recursive: true });
      signal.throwIfAborted();
      await updateInitialImport(root, { pdfSourceSnapshotId: result.snapshot.sourceSnapshotId });
    } catch (error) {
      try {
        await withProjectWriteLock(root, async () => {
          if ((await this.manifest(root)).manifest.id === manifest.id)
            await fs.rm(root, { recursive: true, force: true });
        });
      } finally {
        await releaseProjectWriter(root);
      }
      if (signal.aborted) throw new Error("已取消创建工程。");
      throw error;
    }
    const opened = await this.open(root, input.makeDefault ? input.parent : undefined);
    if (!opened.core || !opened.pdfSourceSnapshotId) throw new Error("工程已创建，但无法读取首次导入记录。");
    return { ...opened, core: opened.core, pdfSourceSnapshotId: opened.pdfSourceSnapshotId };
  }

  private async manifest(root: string) {
    const { value } = await readManagedJson(root, manifestName, "工程清单");
    return { manifest: parseManifest(value), value };
  }

  private async resolve(root: string, relative: string) {
    relativePath(relative);
    const realRoot = await fs.realpath(root);
    let cursor = realRoot;
    for (const part of relative.split("/")) {
      cursor = path.join(cursor, part);
      const entry = await fs.lstat(cursor);
      if (entry.isSymbolicLink()) throw new Error("工程文件不能通过链接指向其他位置。");
    }
    return cursor;
  }

  private async snapshot(root: string, manifest: Manifest): Promise<Project> {
    const files = await listProjectFiles(root, "workspace");
    // v2 虚拟论文入口没有文件路径；正文可用性由 coreOpen/current 决定。
    const missing = [manifest.paper]
      .filter((r) => r.path !== "" && !files.some((f) => !f.directory && f.path === r.path))
      .map((r) => r.id);
    return {
      root,
      manifest,
      files,
      missing,
      reading: await this.reading(root),
    };
  }

  private async markdown(root: string, relative: string): Promise<MarkdownFile> {
    if (!/\.(md|markdown)$/i.test(relative)) throw new Error("请选择 Markdown 文档。");
    return this.textFile(root, relative);
  }

  private async textFile(root: string, relative: string, budget = 2 * 1024 * 1024): Promise<MarkdownFile> {
    const file = await this.resolve(root, relative);
    const handle = await fs.open(file, "r");
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > budget)
        throw new Error("Markdown 超过 2 MiB 编辑预算或不是文件，请在外部应用中打开。");
      const bytes = await handle.readFile();
      if (bytes.length > budget) throw new Error("Markdown 超过编辑预算。");
      // Keep a UTF-8 BOM in the text so saving does not silently remove it.
      const text = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes);
      return {
        text,
        version: createHash("sha256").update(bytes).digest("hex"),
      };
    } finally {
      await handle.close();
    }
  }

  private async saveText(
    root: string,
    relative: string,
    text: string,
    version: string | null,
    signal?: AbortSignal,
    budget = 2 * 1024 * 1024,
  ): Promise<MarkdownSave> {
    if (
      typeof text !== "string" ||
      Buffer.byteLength(text, "utf8") > budget ||
      (version !== null && !/^[a-f0-9]{64}$/.test(version))
    )
      throw new Error("正文或保存基线无效，正文上限为 2 MiB。");
    const readCurrent = async () => {
      try {
        return await this.textFile(root, relative, budget);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    };
    const current = await readCurrent();
    if ((current?.version ?? null) !== version) return { saved: false, file: current };
    if (current && text === current.text) return { saved: true, file: current };
    let parent = root;
    for (const part of path.posix.dirname(relative).split("/")) {
      if (part === ".") continue;
      parent = path.join(parent, part);
      try {
        await fs.mkdir(parent);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      if ((await fs.lstat(parent)).isSymbolicLink()) throw new Error("不能写入链接目录。");
    }
    const file = current ? await this.resolve(root, relative) : path.join(root, relative);
    if (current) await fs.access(file, constants.W_OK);
    const temporary = path.join(path.dirname(file), ".paper30min-" + randomUUID() + ".tmp");
    try {
      const handle = await fs.open(temporary, "wx", current ? (await fs.stat(file)).mode : undefined);
      try {
        await handle.writeFile(text, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      if (current) {
        try {
          await renameManaged(temporary, file, {
            beforeReplace: async () => {
              const latest = await readCurrent();
              if (latest?.version !== version) throw new EditConflict(latest);
              signal?.throwIfAborted();
            },
          });
        } catch (error) {
          if (error instanceof EditConflict) return { saved: false, file: error.file };
          throw error;
        }
      } else {
        signal?.throwIfAborted();
        try {
          await fs.link(temporary, file);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "EEXIST") return { saved: false, file: await readCurrent() };
          throw error;
        }
      }
      return {
        saved: true,
        file: {
          text,
          version: createHash("sha256").update(text, "utf8").digest("hex"),
        },
      };
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }

  private async write<T>(root: string, operation: (manifest: Manifest) => Promise<T>, sessionId?: string) {
    if (typeof this.sessions.get(root) === "string") throw new Error("工程已关闭，请重新打开。");
    return withProjectWriteLock(root, async () => {
      const { manifest } = await this.activeManifest(root, sessionId);
      if (!this.sessions.has(root))
        this.sessions.set(root, { id: randomUUID(), projectId: manifest.id, state: "ready" });
      return operation(manifest);
    });
  }

  private async execute(
    command: Exclude<Command, CoreCommand | { type: "create" | "cancelCreate" }>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    signal?.throwIfAborted();
    if (command.type === "preferences") return this.preferences();
    if (command.type === "setDefault") {
      if (command.folder !== null) await this.writableFolder(command.folder);
      const p = await this.preferences();
      p.defaultFolder = command.folder;
      await this.savePreferences(p);
      return p;
    }
    if (command.type === "setResultOpen") {
      const { kind, position } = command;
      if (!["note", "explanation"].includes(kind) || !["current", "side"].includes(position))
        throw new Error("成果打开位置无效。");
      const p = await this.preferences();
      p.resultOpen = { ...p.resultOpen, [kind]: position };
      await this.savePreferences(p);
      return p;
    }
    if (command.type === "closeProject") return this.closeProject(command.root);
    const root = await canonicalRoot(command.root);
    if (command.type === "open") {
      if (this.draining.has(root)) throw new Error("工程正在关闭，请稍后重新打开。");
      return this.open(root);
    }
    if (isProjectQuery(command)) {
      const { manifest, value } = await this.activeManifest(root);
      if (command.type === "projectHead") {
        if (command.expectedMarkdown) {
          const expected = command.expectedMarkdown;
          const file = await this.markdown(root, expected.path).catch(() => null);
          if (file?.version !== expected.version) throw new Error("成果内容已变化，无法确认该处引用。");
        }
        return manifest.paper.path === ""
          ? { root, currentRevision: parseProjectManifest(value).paper.currentRevision }
          : { root };
      }
      return this.executeAtRoot(command, root, manifest);
    }
    return this.write(root, (manifest) => this.executeAtRoot(command, root, manifest));
  }

  private async executeAtRoot(command: WorkspaceCommand, root: string, m: Manifest): Promise<unknown> {
    if (
      command.type === "saveWorkspace" ||
      command.type === "savePdfPosition" ||
      command.type === "saveReaderPosition"
    ) {
      const state = await this.reading(root);
      if (command.type === "saveWorkspace") {
        state.tabs = command.tabs;
        state.active = command.active;
        const open = new Set(command.tabs.map((tab) => tab.key));
        if (state.pdfViews) {
          for (const key of Object.keys(state.pdfViews)) if (!open.has(key)) delete state.pdfViews[key];
        }
        if (state.reader) {
          for (const key of Object.keys(state.reader))
            if (key.startsWith("paper:") && !open.has(key)) delete state.reader[key];
        }
      } else if (command.type === "saveReaderPosition") {
        (state.reader ??= {})[command.tab] = command.position;
      } else {
        relativePath(command.path);
        state.pdf[command.path] = command.position;
        if (command.tab) (state.pdfViews ??= {})[command.tab] = command.position;
      }
      await atomicJson(path.join(root, readingName), validateReading(state));
      return;
    }
    if (command.type === "readMarkdown") return this.markdown(root, command.path);
    if (command.type === "saveMarkdown") {
      if (!/\.(md|markdown)$/i.test(command.path)) throw new Error("请选择 Markdown 文档。");
      this.writablePath(m, command.path);
      return this.saveText(root, command.path, command.text, command.version);
    }
    if (command.type === "createNote") {
      validName(command.name);
      const name = /\.(md|markdown)$/i.test(command.name) ? command.name : command.name + ".md";
      await fs.mkdir(path.join(root, "notes"), { recursive: true });
      const directory = await this.resolve(root, "notes");
      await fs.writeFile(path.join(directory, name), "", { flag: "wx" });
      return "notes/" + name;
    }
    if (command.type === "readAsset") {
      const mime = (
        {
          ".png": "image/png",
          ".jpg": "image/jpeg",
          ".jpeg": "image/jpeg",
          ".gif": "image/gif",
          ".webp": "image/webp",
          ".svg": "image/svg+xml",
          ".avif": "image/avif",
        } as Record<string, string>
      )[path.extname(command.path).toLowerCase()];
      if (!mime) throw new Error("不支持的图片格式。");
      // v2 revision 资产走受管读取：登记、摘要与预算由 project-core 校验。
      const revisionAsset = /^paper\/revisions\/([0-9a-f-]{36})\/(assets\/.+)$/.exec(command.path);
      if (revisionAsset) {
        const asset = await readRevisionAsset(root, revisionAsset[1], revisionAsset[2]);
        return { bytes: new Uint8Array(asset.bytes), mime: asset.mime ?? mime };
      }
      // 更新候选资产（冲突预览）：受管内部存储，登记与摘要同 revision 口径。
      const candidateAsset = /^update-candidates\/([0-9a-f-]{36})\/(assets\/.+)$/.exec(command.path);
      if (candidateAsset) {
        const asset = await readUpdateCandidateAsset({
          root,
          revisionId: candidateAsset[1],
          path: candidateAsset[2],
        });
        return { bytes: new Uint8Array(asset.bytes), mime: asset.mime ?? mime };
      }
      const file = await this.resolve(root, command.path);
      const stat = await fs.stat(file);
      if (!stat.isFile() || stat.size > 20 * 1024 * 1024) throw new Error("图片超过 20 MiB 或不是文件。");
      const bytes = await fs.readFile(file);
      if (bytes.length > 20 * 1024 * 1024) throw new Error("图片超过读取预算。");
      return { bytes: new Uint8Array(bytes), mime };
    }
    if (command.type === "readPdf") {
      const file = await this.resolve(root, command.path);
      const handle = await fs.open(file, "r");
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || !/\.pdf$/i.test(file)) throw new Error("请选择 PDF 文件。");
        if (stat.size > 128 * 1024 * 1024) throw new Error("PDF 超过 128 MiB 阅读预算，请在外部应用中打开。");
        const bytes = await handle.readFile();
        if (bytes.length > 128 * 1024 * 1024) throw new Error("PDF 超过阅读预算。");
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        const managed = /^sources\/([0-9a-f-]{36})\/paper\.pdf$/.exec(command.path);
        if (managed && m.paper.path === "") await verifyOriginalPdf(root, managed[1], sha256, bytes.length);
        return {
          bytes: new Uint8Array(bytes),
          sha256,
          document: m.paper.path !== "" && m.paper.path === command.path ? m.paper : undefined,
        };
      } finally {
        await handle.close();
      }
    }
    if (command.type === "refresh") return this.snapshot(root, m);
    if (command.type === "resolveFile" || command.type === "read") {
      const file = await this.resolve(root, command.path);
      if (!(await fs.stat(file)).isFile()) throw new Error("请选择文件。");
      if (command.type === "resolveFile") return file;
      if (!/\.(md|txt|json|csv|tsv|py|js|ts|yaml|yml)$/i.test(file)) return null;
      if ((await fs.stat(file)).size > 2 * 1024 * 1024) throw new Error("文件过大，请在外部应用中打开。");
      return fs.readFile(file, "utf8");
    }
    if (command.type === "move") {
      const source = await this.resolve(root, command.path);
      if (!(await fs.stat(source)).isFile()) throw new Error("请选择需要改名或移动的文件。");
      relativePath(command.destination);
      if (command.path === command.destination) return this.snapshot(root, m);
      // v2 受管正文与来源不可改名移动；revision 身份由 project-core 命令推进。
      if (
        command.path.startsWith("paper/revisions/") ||
        command.path.startsWith("sources/") ||
        command.destination.startsWith("paper/revisions/") ||
        command.destination.startsWith("sources/")
      )
        throw new Error("受管正文与来源快照不能改名或移动。");
      const ownId = m.paper.path !== "" && m.paper.path === command.path ? m.paper.id : undefined;
      ensureAvailablePath(m, command.destination, ownId);
      const parent = path.posix.dirname(command.destination);
      if (parent !== ".") await this.resolve(root, parent);
      const destination = path.join(root, command.destination);
      await fs.link(source, destination);
      try {
        await fs.unlink(source);
      } catch (error) {
        await fs.unlink(destination);
        throw error;
      }
      if (m.paper.path !== "") {
        if (m.paper.path === command.path) m.paper.path = command.destination;
        try {
          await atomicJson(path.join(root, manifestName), m);
        } catch (error) {
          await fs.link(destination, source);
          await fs.unlink(destination);
          throw error;
        }
      }
    }
    return this.snapshot(root, m);
  }
}
