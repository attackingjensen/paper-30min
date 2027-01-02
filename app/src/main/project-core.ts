import * as fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { withProjectWriteLock } from "./project-writer.js";
import { renameManaged } from "./managed-rename.js";
import type {
  OpenResult,
  ManagedFileContent,
  ManagedFileRecord,
  ProjectManifest,
  SourceSnapshotRecord,
} from "../shared/contracts.js";
import { parseArxivReference } from "./arxiv/reference.js";

const manifestName = "paper30min.json";
const invalidName = /[<>:"/\\|?*]/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sha256 = /^[a-f0-9]{64}$/;
const jsonBudget = 1024 * 1024;
export { withProjectWriteLock };

interface CreateProjectInput {
  parent: string;
  name: string;
  source: ProjectManifest["source"];
}

interface PublishSourceSnapshotInput {
  root: string;
  files: Readonly<Record<string, ManagedFileContent>>;
  metadata?: Record<string, unknown>;
}

export interface ProjectCommitHooks {
  onCommitPoint?: (point: "source-content", context: { sourceSnapshotId: string }) => void | Promise<void>;
}

interface NormalizedFile extends ManagedFileRecord {
  bytes: Uint8Array;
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

function validRelativePath(value: string) {
  if (
    typeof value !== "string" ||
    !value ||
    value.includes("\\") ||
    path.posix.isAbsolute(value) ||
    path.win32.isAbsolute(value)
  ) {
    throw new Error("需要工程内相对路径，且不能包含父级穿越或反斜杠。");
  }
  value.split("/").forEach(validName);
  return value;
}

function objectValue(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("工程数据必须是 JSON 对象。");
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, expected: string[]) {
  const actual = Object.keys(value).sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index]))
    throw new Error("工程清单包含缺失或不受支持的字段。");
}

function parseProjectManifest(manifest: Record<string, unknown>): ProjectManifest {
  if (manifest.formatVersion !== 3) throw new Error("工程清单格式不支持或已损坏。");
  exactKeys(manifest, ["formatVersion", "id", "name", "source"]);
  const { id, name } = manifest;
  if (typeof id !== "string" || !uuid.test(id)) throw new Error("工程身份无效。");
  if (typeof name !== "string") throw new Error("工程名称无效。");
  validName(name);
  const source = objectValue(manifest.source);
  if (source.kind === "pdf") {
    exactKeys(source, ["kind"]);
    return { formatVersion: 3, id, name, source: { kind: "pdf" } };
  }
  if (source.kind === "arxiv" && typeof source.id === "string") {
    exactKeys(source, ["id", "kind"]);
    const parsed = parseArxivReference(source.id);
    if (parsed.ok && parsed.reference.canonicalId === source.id)
      return { formatVersion: 3, id, name, source: { kind: "arxiv", id: source.id } };
  }
  throw new Error("论文来源无效。");
}

function digest(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

function validateAssetPath(relative: string, expectedHash: string) {
  const match = /^assets\/([a-f0-9]{64})\.[^/]+$/.exec(relative);
  if (!match || match[1] !== expectedHash)
    throw new Error("受管资产必须位于 assets/<sha256>.<ext>，且文件名摘要与实际内容一致。");
}

function validMime(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9!#$&^.*+-]*\/[a-z0-9][a-z0-9!#$&^.*+-]*$/i.test(value);
}

function parseManagedFileRecord(value: unknown): ManagedFileRecord {
  const record = objectValue(value);
  const keys = Object.keys(record);
  if (
    keys.some((key) => !["path", "sha256", "size", "mime"].includes(key)) ||
    ["path", "sha256", "size"].some((key) => !Object.hasOwn(record, key))
  ) {
    throw new Error("受管文件摘要记录包含缺失或不受支持的字段。");
  }
  if (typeof record.path !== "string") throw new Error("受管文件路径无效。");
  validRelativePath(record.path);
  if (record.path.normalize("NFC").toLowerCase() === "snapshot.json")
    throw new Error("snapshot.json 是来源快照保留文件名，不能重复登记或覆盖。");
  if (
    typeof record.sha256 !== "string" ||
    !sha256.test(record.sha256) ||
    typeof record.size !== "number" ||
    !Number.isSafeInteger(record.size) ||
    record.size < 0 ||
    (record.mime !== undefined && !validMime(record.mime))
  ) {
    throw new Error("受管文件摘要、大小或 MIME 无效。");
  }
  if (record.path.startsWith("assets/")) validateAssetPath(record.path, record.sha256);
  return {
    path: record.path,
    sha256: record.sha256,
    size: record.size,
    ...(record.mime === undefined ? {} : { mime: record.mime }),
  };
}

function validateManagedFileList<T extends ManagedFileRecord>(files: T[]) {
  const paths = new Set<string>();
  for (const file of files) {
    const portable = file.path.normalize("NFC").toLowerCase();
    if (paths.has(portable)) throw new Error("受管文件路径重复或在搬迁后会发生冲突。");
    paths.add(portable);
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

function normalizeFiles(input: Readonly<Record<string, ManagedFileContent>>): NormalizedFile[] {
  const entries = Object.entries(objectValue(input));
  if (!entries.length) throw new Error("受管内容至少需要一个文件。");
  const files = entries.map(([relative, content]) => {
    let bytes: unknown = content;
    let mime: unknown;
    if (!(content instanceof Uint8Array)) {
      if (!content || typeof content !== "object" || Array.isArray(content))
        throw new Error("受管文件内容必须是字节数组或带 MIME 的字节输入。");
      const input = content as { bytes?: unknown; mime?: unknown };
      bytes = input.bytes;
      mime = input.mime;
    }
    if (!(bytes instanceof Uint8Array)) throw new Error("受管文件内容必须是字节数组。");
    const record = parseManagedFileRecord({
      path: relative,
      sha256: digest(bytes),
      size: bytes.byteLength,
      ...(mime === undefined ? {} : { mime }),
    });
    return { ...record, bytes };
  });

  return validateManagedFileList(files);
}

function normalizeMetadata(input: Record<string, unknown> | undefined, reserved: string[]): Record<string, unknown> {
  const metadata = objectValue(input ?? {});
  for (const key of reserved) {
    if (Object.hasOwn(metadata, key)) throw new Error(`来源元数据不能覆盖工程核字段：${key}。`);
  }
  const ancestors = new Set<object>();
  const visit = (value: unknown) => {
    if (value === null || typeof value === "string" || typeof value === "boolean") return;
    if (typeof value === "number" && Number.isFinite(value)) return;
    if (!value || typeof value !== "object") throw new Error("来源元数据必须是可无损序列化的 JSON。");
    if (ancestors.has(value)) throw new Error("来源元数据不能包含循环引用。");
    ancestors.add(value);
    if (Array.isArray(value)) {
      value.forEach(visit);
    } else {
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) throw new Error("来源元数据只接受普通 JSON 对象。");
      for (const child of Object.values(value)) visit(child);
    }
    ancestors.delete(value);
  };
  visit(metadata);
  return JSON.parse(JSON.stringify(metadata)) as Record<string, unknown>;
}

function parseFileRecords(value: unknown): ManagedFileRecord[] {
  if (!Array.isArray(value) || !value.length) throw new Error("受管文件摘要清单无效。");
  return validateManagedFileList(value.map((item) => parseManagedFileRecord(item)));
}

function validTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

function parseSourceSnapshot(
  value: unknown,
  manifest: ProjectManifest,
  sourceSnapshotId: string,
): SourceSnapshotRecord {
  const record = objectValue(value);
  if (
    record.formatVersion !== 1 ||
    record.sourceSnapshotId !== sourceSnapshotId ||
    record.projectId !== manifest.id ||
    record.paperId !== manifest.id ||
    record.path !== `source/${sourceSnapshotId}` ||
    !validTimestamp(record.createdAt)
  ) {
    throw new Error("来源快照元数据无效，或与工程及主论文身份不匹配。");
  }
  return {
    ...record,
    formatVersion: 1,
    sourceSnapshotId,
    projectId: manifest.id,
    paperId: manifest.id,
    path: `source/${sourceSnapshotId}`,
    files: parseFileRecords(record.files),
    createdAt: record.createdAt,
  };
}

export async function atomicJson(file: string, value: unknown, beforeReplace?: () => void | Promise<void>) {
  const text = JSON.stringify(value, null, 2) + "\n";
  const bytes = Buffer.from(text);
  if (bytes.length > jsonBudget) throw new Error("工程 JSON 元数据超过 1 MiB 写入预算，受管内容尚未发布。");
  const temporary = path.join(path.dirname(file), `.paper30min-${randomUUID()}.tmp`);
  try {
    const handle = await fs.open(temporary, "wx");
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameManaged(temporary, file, { beforeReplace });
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

async function managedPath(root: string, relative: string) {
  validRelativePath(relative);
  let target = root;
  for (const part of relative.split("/")) {
    target = path.join(target, part);
    if ((await fs.lstat(target)).isSymbolicLink()) throw new Error("受管工程文件不能通过符号链接或目录联接访问。");
  }
  return target;
}

async function ensureManagedDirectory(root: string, relative: string) {
  validRelativePath(relative);
  let target = root;
  for (const part of relative.split("/")) {
    target = path.join(target, part);
    let entry;
    try {
      entry = await fs.lstat(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      await fs.mkdir(target);
      entry = await fs.lstat(target);
    }
    if (entry.isSymbolicLink() || !entry.isDirectory())
      throw new Error("受管工程目录不能通过符号链接、目录联接或普通文件访问。");
  }
  return target;
}

async function readManagedJson(root: string, relative: string, description: string) {
  const file = await managedPath(root, relative);
  const handle = await fs.open(file, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > jsonBudget) throw new Error("工程 JSON 文件超过 1 MiB 读取预算或不是普通文件。");
    const bytes = await handle.readFile();
    if (bytes.length > jsonBudget) throw new Error("工程 JSON 文件超过 1 MiB 读取预算。");
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return JSON.parse(text) as unknown;
    } catch (error) {
      if (error instanceof SyntaxError || error instanceof TypeError)
        throw new Error(`${description}损坏或不是有效 UTF-8，请保留现场并恢复有效版本。`, {
          cause: error,
        });
      throw error;
    }
  } finally {
    await handle.close();
  }
}

export async function openProject(directory: string): Promise<OpenResult> {
  const root = await canonicalRoot(directory);
  try {
    const value = await readManagedJson(root, manifestName, "工程清单");
    const data = objectValue(value);
    const version = data.formatVersion;
    if (version === 1 || version === 2) return { kind: "legacy", version, root };
    return { kind: "current", root, manifest: parseProjectManifest(data) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new Error("工程清单不存在，请确认选择了论文所在的文件夹。", { cause: error });
    throw error;
  }
}

export async function requireCurrentProject(root: string) {
  const opened = await openProject(root);
  if (opened.kind === "legacy") throw new Error("旧版论文处于只读保护，无法写入。");
  return opened;
}

export async function canonicalRoot(root: string) {
  if (!path.isAbsolute(root)) throw new Error("需要完整工程路径。");
  try {
    return await fs.realpath(root);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new Error("找不到工程目录；若工程已搬迁，请选择搬迁后的新位置。", { cause: error });
    throw error;
  }
}

async function listDiskFiles(directory: string, prefix = ""): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error("受管内容不能包含符号链接或目录联接。");
    const relative = prefix + entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listDiskFiles(path.join(directory, entry.name), relative + "/")));
    } else if (entry.isFile()) {
      files.push(relative);
    } else {
      throw new Error("受管内容只能包含普通文件和目录。");
    }
  }
  return files;
}

async function verifyDirectory(directory: string, files: ManagedFileRecord[], additionalFiles: string[] = []) {
  const expected = [...files.map((file) => file.path), ...additionalFiles].sort();
  const actual = (await listDiskFiles(directory)).sort();
  if (actual.length !== expected.length || actual.some((file, index) => file !== expected[index]))
    throw new Error("受管内容文件清单不完整，或包含未登记文件。");
  for (const record of files) {
    const file = path.join(directory, ...record.path.split("/"));
    const stat = await fs.stat(file);
    if (!stat.isFile()) throw new Error("受管内容不是普通文件。");
    const hash = createHash("sha256");
    let size = 0;
    for await (const chunk of createReadStream(file)) {
      size += chunk.length;
      hash.update(chunk);
    }
    if (size !== record.size || hash.digest("hex") !== record.sha256)
      throw new Error(`受管内容摘要不符或完整性校验失败：${record.path}。`);
  }
}

async function writeFiles(directory: string, files: NormalizedFile[]) {
  for (const record of files) {
    const parts = record.path.split("/");
    const file = path.join(directory, ...parts);
    const parent = parts.slice(0, -1).join("/");
    if (parent) await ensureManagedDirectory(directory, parent);
    const handle = await fs.open(file, "wx");
    try {
      await handle.writeFile(record.bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
  }
  await verifyDirectory(directory, files);
}

function fileRecords(files: NormalizedFile[]): ManagedFileRecord[] {
  return files.map(({ path: relative, sha256: hash, size, mime }) => ({
    path: relative,
    sha256: hash,
    size,
    ...(mime === undefined ? {} : { mime }),
  }));
}

async function assertMissing(file: string) {
  const existing = await fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (existing) throw new Error("目标文件或目录已存在，拒绝覆盖不可变内容。");
}

async function sourceMetadata(root: string, manifest: ProjectManifest, sourceSnapshotId: string) {
  if (!uuid.test(sourceSnapshotId)) throw new Error("sourceSnapshotId 无效。");
  const value = await readManagedJson(root, `source/${sourceSnapshotId}/snapshot.json`, "来源快照元数据");
  return parseSourceSnapshot(value, manifest, sourceSnapshotId);
}

async function loadSourceSnapshot(root: string, manifest: ProjectManifest, sourceSnapshotId: string) {
  try {
    const snapshot = await sourceMetadata(root, manifest, sourceSnapshotId);
    await verifyDirectory(await managedPath(root, snapshot.path), snapshot.files, ["snapshot.json"]);
    return snapshot;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new Error(`来源快照不存在或缺少必需文件：${sourceSnapshotId}。`, { cause: error });
    throw error;
  }
}

export async function createProject(input: CreateProjectInput) {
  const manifest = parseProjectManifest({ formatVersion: 3, id: randomUUID(), name: input.name, source: input.source });
  const root = path.join(await canonicalRoot(input.parent), manifest.name);
  try {
    await fs.mkdir(root);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error("同名工程文件夹已存在，请修改名称或位置。");
    throw error;
  }
  return withProjectWriteLock(root, async () => {
    const file = path.join(root, manifestName);
    await atomicJson(file, manifest, () => assertMissing(file));
    return { root, manifest };
  });
}

export async function readSourceSnapshot(directory: string, sourceSnapshotId: string) {
  const { root, manifest } = await requireCurrentProject(directory);
  return loadSourceSnapshot(root, manifest, sourceSnapshotId);
}

/** 列出全部已发布来源快照；每个快照均经清单与摘要校验，不按文件名猜测发布。 */
export async function listSourceSnapshots(directory: string): Promise<SourceSnapshotRecord[]> {
  const { root, manifest } = await requireCurrentProject(directory);
  const sources = path.join(root, "source");
  let entries;
  try {
    entries = await fs.readdir(sources, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const snapshots: SourceSnapshotRecord[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !uuid.test(entry.name)) continue;
    snapshots.push(await loadSourceSnapshot(root, manifest, entry.name));
  }
  return snapshots.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function readManagedAsset(root: string, files: ManagedFileRecord[], directory: string, relative: string) {
  if (!relative.startsWith("assets/")) throw new Error("只能读取受管 assets 内容。");
  const record = files.find((file) => file.path === relative);
  if (!record) throw new Error(`受管资产未登记：${relative}。`);
  const bytes = await fs.readFile(await managedPath(root, `${directory}/${relative}`));
  if (bytes.byteLength !== record.size || digest(bytes) !== record.sha256)
    throw new Error(`受管资产摘要不符：${relative}。`);
  return {
    bytes,
    ...(record.mime === undefined ? {} : { mime: record.mime }),
  };
}

export async function readSourceSnapshotAsset(directory: string, sourceSnapshotId: string, relative: string) {
  const { root, manifest } = await requireCurrentProject(directory);
  const snapshot = await loadSourceSnapshot(root, manifest, sourceSnapshotId);
  return readManagedAsset(root, snapshot.files, snapshot.path, relative);
}

export async function publishSourceSnapshot(
  input: PublishSourceSnapshotInput,
  hooks: ProjectCommitHooks = {},
): Promise<SourceSnapshotRecord> {
  const files = normalizeFiles(input.files);
  const metadata = normalizeMetadata(input.metadata, [
    "formatVersion",
    "sourceSnapshotId",
    "projectId",
    "paperId",
    "path",
    "files",
    "createdAt",
  ]);
  const root = await canonicalRoot(input.root);
  return withProjectWriteLock(root, async () => {
    const { manifest } = await requireCurrentProject(root);
    const sourceSnapshotId = randomUUID();
    await ensureManagedDirectory(root, "source");
    const snapshot: SourceSnapshotRecord = {
      ...metadata,
      formatVersion: 1,
      sourceSnapshotId,
      projectId: manifest.id,
      paperId: manifest.id,
      path: `source/${sourceSnapshotId}`,
      files: fileRecords(files),
      createdAt: new Date().toISOString(),
    };
    const staging = await ensureManagedDirectory(root, ".paper30min/staging");
    const staged = path.join(staging, sourceSnapshotId);
    await fs.mkdir(staged);
    try {
      await writeFiles(staged, files);
      await atomicJson(path.join(staged, "snapshot.json"), snapshot);
      await verifyDirectory(staged, files, ["snapshot.json"]);
      await hooks.onCommitPoint?.("source-content", { sourceSnapshotId });

      const latest = await requireCurrentProject(root);
      if (latest.manifest.id !== manifest.id) throw new Error("工程身份在来源发布期间发生变化，拒绝保存快照。");
      const sources = await managedPath(root, "source");
      const target = path.join(sources, sourceSnapshotId);
      await assertMissing(target);
      await renameManaged(staged, target);
    } catch (error) {
      const owned = await managedPath(root, `.paper30min/staging/${sourceSnapshotId}`);
      await fs.rm(owned, { recursive: true, force: true });
      throw error;
    }
    return loadSourceSnapshot(root, manifest, sourceSnapshotId);
  });
}
