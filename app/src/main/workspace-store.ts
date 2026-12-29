import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { WorkspaceChoice, WorkspaceLayout, WorkspaceRecovery } from "../shared/workspace.js";
import { atomicJson, ensureManagedDirectory, parseProjectIdentity, readManagedJson } from "./project-core.js";
import { fields, validateLayout } from "./workspace-validation.js";

const workspaceDirectory = ".paper30min/workspace";
const sessionsDirectory = workspaceDirectory + "/sessions";
const pointerFile = workspaceDirectory + "/current.json";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sha256 = /^[0-9a-f]{64}$/;
const budget = 1024 * 1024;

interface SessionRef {
  id: string;
  sha256: string;
}

interface SessionRecord {
  formatVersion: 1;
  projectId: string;
  sessionId: string;
  savedAt: string;
  layout: WorkspaceLayout;
}

interface Session {
  ref: SessionRef;
  record: SessionRecord;
}

interface Pointer {
  formatVersion: 1;
  projectId: string;
  generation: string;
  selected: SessionRef | null;
  previous: SessionRef | null;
  branches: SessionRef[];
  retained: SessionRef[];
  diagnostic: "damaged" | null;
}

type PointerRead =
  | { status: "absent"; fingerprint: null }
  | { status: "valid"; fingerprint: string; pointer: Pointer }
  | { status: "invalid"; fingerprint: string; message: string; blocked: boolean };

interface Result {
  base: string | null;
  recovery: WorkspaceRecovery;
}

interface State extends Result {
  disk: PointerRead;
  sessions: Session[];
  options: Session[];
  blocked: boolean;
  damaged: boolean;
}

class BaselineChanged extends Error {}
class SessionDamage extends Error {}

function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function validUuid(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

function validDigest(value: unknown): value is string {
  return typeof value === "string" && sha256.test(value);
}

function timestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function layoutFile(id: string) {
  return sessionsDirectory + "/" + id + "/layout.json";
}

function parseRef(value: unknown): SessionRef {
  const ref = fields(value, ["id", "sha256"]);
  if (!validUuid(ref.id) || !validDigest(ref.sha256)) throw new Error("工作区会话引用无效。");
  return { id: ref.id, sha256: ref.sha256 };
}

function parsePointer(value: unknown, projectId: string): Pointer {
  const pointer = fields(value, [
    "formatVersion",
    "projectId",
    "generation",
    "selected",
    "previous",
    "branches",
    "retained",
    "diagnostic",
  ]);
  if (
    pointer.formatVersion !== 1 ||
    pointer.projectId !== projectId ||
    !validUuid(pointer.generation) ||
    !Array.isArray(pointer.branches) ||
    !Array.isArray(pointer.retained) ||
    (pointer.diagnostic !== null && pointer.diagnostic !== "damaged")
  )
    throw new Error("工作区恢复指针格式或工程身份无效。");
  const selected = pointer.selected === null ? null : parseRef(pointer.selected);
  const previous = pointer.previous === null ? null : parseRef(pointer.previous);
  const branches = pointer.branches.map(parseRef);
  const retained = pointer.retained.map(parseRef);
  const refs = [selected, previous, ...branches, ...retained].filter((ref) => ref !== null);
  if (
    (!selected && previous) ||
    (pointer.diagnostic && !branches.length) ||
    new Set(refs.map((ref) => ref.id)).size !== refs.length
  )
    throw new Error("工作区恢复指针包含重复或不一致的引用。");
  return {
    formatVersion: 1,
    projectId,
    generation: pointer.generation,
    selected,
    previous,
    branches,
    retained,
    diagnostic: pointer.diagnostic,
  };
}

async function assertProject(root: string, projectId: string) {
  const { value } = await readManagedJson(root, "paper30min.json", "工程清单");
  if (parseProjectIdentity(value).id !== projectId) throw new Error("工作区所属工程身份已变化，请重新打开工程。");
}

async function managedEntry(root: string, relative: string, directory: boolean) {
  let file = root;
  const parts = relative.split("/");
  for (const [index, part] of parts.entries()) {
    file = path.join(file, part);
    const stat = await fs.lstat(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!stat) return null;
    const expectsDirectory = index < parts.length - 1 || directory;
    if (stat.isSymbolicLink() || !(expectsDirectory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1))
      throw new Error("工作区受管路径包含链接或不匹配的文件类型。");
    if (index === parts.length - 1) return { file, stat };
  }
  throw new Error("工作区受管路径无效。");
}

async function readPointer(root: string, projectId: string): Promise<PointerRead> {
  let fingerprint = "blocked";
  let blocked = true;
  let message = "工作区恢复指针路径不可安全访问。";
  try {
    const entry = await managedEntry(root, pointerFile, false);
    if (!entry) return { status: "absent", fingerprint: null };
    blocked = false;
    message = "工作区恢复指针已损坏或与工程身份不匹配。";
    const handle = await fs.open(entry.file, "r");
    let bytes: Buffer;
    try {
      const stat = await handle.stat();
      fingerprint = digest(JSON.stringify([stat.size, stat.mtimeMs, stat.ctimeMs, stat.ino]));
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > budget) {
        message = "工作区恢复指针超过 1 MiB 读取预算或不是独立的普通文件。";
        throw new Error(message);
      }
      bytes = await handle.readFile();
      if (bytes.length > budget) {
        message = "工作区恢复指针超过 1 MiB 读取预算。";
        throw new Error(message);
      }
    } finally {
      await handle.close();
    }
    fingerprint = digest(bytes);
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
    return { status: "valid", fingerprint, pointer: parsePointer(value, projectId) };
  } catch {
    return {
      status: "invalid",
      fingerprint: "invalid:" + fingerprint,
      message,
      blocked,
    };
  }
}

async function loadSession(root: string, projectId: string, id: string, expected?: SessionRef): Promise<Session> {
  if (!validUuid(id)) throw new Error("工作区恢复会话标识无效。");
  const relative = layoutFile(id);
  const entry = await managedEntry(root, relative, false).catch(() => {
    throw new SessionDamage("受管路径不可安全访问");
  });
  if (!entry) throw new SessionDamage("会话文件缺失");
  const { value, bytes } = await readManagedJson(root, relative, "工作区恢复会话").catch(() => {
    throw new SessionDamage("会话文件无法读取、格式损坏或超出 1 MiB");
  });
  const ref = { id, sha256: digest(bytes) };
  if (expected && expected.sha256 !== ref.sha256) throw new SessionDamage("会话字节摘要不符");
  const envelope = fields(value, ["formatVersion", "projectId", "sessionId", "savedAt", "layout", "contentSha256"]);
  if (
    envelope.formatVersion !== 1 ||
    envelope.projectId !== projectId ||
    envelope.sessionId !== id ||
    !timestamp(envelope.savedAt) ||
    !validDigest(envelope.contentSha256)
  )
    throw new SessionDamage("会话格式或工程身份无效");
  const record: SessionRecord = {
    formatVersion: 1,
    projectId,
    sessionId: id,
    savedAt: envelope.savedAt,
    layout: validateLayout(envelope.layout),
  };
  if (digest(JSON.stringify(record)) !== envelope.contentSha256) throw new SessionDamage("会话内容摘要不符");
  return { ref, record };
}

function choice({ record, ref }: Session): WorkspaceChoice {
  const tabs = record.layout.panes.flatMap((pane) => pane.tabs);
  return { id: ref.id, savedAt: record.savedAt, titles: tabs.map((tab) => tab.title), tabs: tabs.length };
}

async function scanSessions(root: string, projectId: string, ignore?: string) {
  const sessions: Session[] = [];
  const broken: Array<{ id: string; reason: string }> = [];
  let blocked = false;
  try {
    const entry = await managedEntry(root, sessionsDirectory, true);
    if (entry) {
      for (const id of (await fs.readdir(entry.file)).sort()) {
        if (id === ignore || !validUuid(id)) continue;
        try {
          sessions.push(await loadSession(root, projectId, id));
        } catch (error) {
          broken.push({ id, reason: error instanceof SessionDamage ? error.message : "布局格式或引用无效" });
        }
      }
    }
  } catch {
    blocked = true;
  }
  return { sessions, broken, blocked };
}

function recoveryState(
  disk: PointerRead,
  sessions: Session[],
  options: Session[],
  messages: string[],
  broken: Array<{ id: string; reason: string }>,
  blocked: boolean,
): State {
  const base =
    "recovery:" + digest(JSON.stringify([disk.fingerprint, sessions.map(({ ref }) => ref), broken, blocked]));
  return {
    disk,
    base,
    sessions,
    options,
    blocked,
    damaged: blocked || disk.status !== "valid" || broken.length > 0 || disk.pointer.diagnostic === "damaged",
    recovery: {
      status: "choose",
      message: [
        ...messages,
        ...(broken.length
          ? ["损坏或不完整的工作区会话：" + broken.map(({ id, reason }) => id + "（" + reason + "）").join("；")]
          : []),
      ].join(" "),
      options: options.map(choice),
    },
  };
}

async function inspect(root: string, projectId: string, ignore?: string): Promise<State> {
  const disk = await readPointer(root, projectId);
  if (disk.status !== "valid") {
    const { sessions, broken, blocked } = await scanSessions(root, projectId, ignore);
    if (disk.status === "absent" && !sessions.length && !broken.length && !blocked)
      return {
        base: null,
        disk,
        sessions: [],
        options: [],
        blocked: false,
        damaged: false,
        recovery: { status: "fresh" },
      };
    return recoveryState(
      disk,
      sessions,
      sessions,
      [
        disk.status === "invalid" ? disk.message : "工作区恢复指针缺失，请选择已有完整会话。",
        ...(blocked ? ["工作区会话目录不可安全访问。"] : []),
      ],
      broken,
      blocked || (disk.status === "invalid" && disk.blocked),
    );
  }

  try {
    await managedEntry(root, sessionsDirectory, true);
  } catch {
    return recoveryState(disk, [], [], ["工作区会话目录不可安全访问。"], [], true);
  }
  const { selected, previous, branches, retained } = disk.pointer;
  const sessions: Session[] = [];
  const broken: Array<{ id: string; reason: string }> = [];
  const load = async (ref: SessionRef) => {
    try {
      sessions.push(await loadSession(root, projectId, ref.id, ref));
    } catch (error) {
      broken.push({ id: ref.id, reason: error instanceof SessionDamage ? error.message : "布局格式或引用无效" });
    }
  };
  for (const ref of [selected, previous, ...branches]) if (ref) await load(ref);
  if (broken.length) {
    for (const ref of retained) await load(ref);
    return recoveryState(disk, sessions, sessions, ["工作区恢复记录不完整，请明确选择可用会话。"], broken, false);
  }
  const selectedSession = sessions.find(({ ref }) => ref.id === selected?.id);
  if (branches.length) {
    const options = sessions.filter(({ ref }) => ref.id !== previous?.id);
    return recoveryState(
      disk,
      sessions,
      options,
      [
        disk.pointer.diagnostic === "damaged"
          ? "工作区恢复记录已损坏，已保留可用和新保存的会话，请明确选择。"
          : "检测到其他实例保存了不同的工作区，请选择要恢复的会话。",
      ],
      [],
      false,
    );
  }
  return {
    base: disk.fingerprint,
    disk,
    sessions,
    options: [],
    blocked: false,
    damaged: false,
    recovery: selectedSession ? { status: "ready", layout: selectedSession.record.layout } : { status: "fresh" },
  };
}

function result(state: State): Result {
  return { base: state.base, recovery: state.recovery };
}

export async function openWorkspace(root: string, projectId: string): Promise<Result> {
  await assertProject(root, projectId);
  return result(await inspect(root, projectId));
}

function pointer(
  projectId: string,
  selected: SessionRef | null,
  previous: SessionRef | null,
  branches: SessionRef[],
  retained: SessionRef[],
  diagnostic: Pointer["diagnostic"] = null,
): Pointer {
  return { formatVersion: 1, projectId, generation: randomUUID(), selected, previous, branches, retained, diagnostic };
}

function uniqueRefs(refs: SessionRef[]) {
  return [...new Map(refs.map((ref) => [ref.id, ref])).values()];
}

function archived(state: State): SessionRef[] {
  return state.disk.status === "valid" ? state.disk.pointer.retained : [];
}

async function commitPointer(root: string, projectId: string, state: State, next: Pointer, candidate?: Session) {
  const directory = await ensureManagedDirectory(root, workspaceDirectory);
  await atomicJson(path.join(directory, "current.json"), next, async () => {
    await assertProject(root, projectId);
    const observed = await inspect(root, projectId, candidate?.ref.id);
    if (observed.base !== state.base) throw new BaselineChanged("工作区恢复指针在提交前已变化。");
    if (observed.blocked) throw new Error("工作区恢复指针路径不可安全访问。");
    if (candidate) await loadSession(root, projectId, candidate.ref.id, candidate.ref);
  });
}

async function createSession(root: string, projectId: string, layout: WorkspaceLayout): Promise<Session> {
  const id = randomUUID();
  const record: SessionRecord = {
    formatVersion: 1,
    projectId,
    sessionId: id,
    savedAt: new Date().toISOString(),
    layout,
  };
  const envelope = { ...record, contentSha256: digest(JSON.stringify(record)) };
  if (Buffer.byteLength(JSON.stringify(envelope, null, 2) + "\n") > budget)
    throw new Error("工作区恢复会话超过 1 MiB 写入预算。");
  const parent = await ensureManagedDirectory(root, sessionsDirectory);
  const directory = path.join(parent, id);
  await fs.mkdir(directory);
  await atomicJson(path.join(directory, "layout.json"), envelope);
  return loadSession(root, projectId, id);
}

async function collectPrevious(root: string, projectId: string, next: Pointer, obsolete: SessionRef) {
  try {
    await assertProject(root, projectId);
    const disk = await readPointer(root, projectId);
    if (disk.status !== "valid" || !isDeepStrictEqual(disk.pointer, next)) return;
    const relative = sessionsDirectory + "/" + obsolete.id;
    const directory = await managedEntry(root, relative, true);
    if (!directory) return;
    const names = await fs.readdir(directory.file);
    if (names.length !== 1 || names[0] !== "layout.json") return;
    await loadSession(root, projectId, obsolete.id, obsolete);
    await fs.unlink(path.join(directory.file, "layout.json"));
    await fs.rmdir(directory.file);
  } catch {
    return;
  }
}

export async function saveWorkspace(
  root: string,
  projectId: string,
  base: string | null,
  layout: WorkspaceLayout,
  onSnapshotWritten?: () => void | Promise<void>,
): Promise<Result> {
  await assertProject(root, projectId);
  const normalized = validateLayout(JSON.parse(JSON.stringify(validateLayout(layout))) as unknown);
  const initial = await inspect(root, projectId);
  if (initial.blocked) throw new Error("工作区恢复路径不可安全访问。");
  if (base === initial.base) {
    if (initial.recovery.status === "choose") return result(initial);
    if (initial.recovery.status === "ready" && isDeepStrictEqual(initial.recovery.layout, normalized))
      return result(initial);
  }
  const candidate = await createSession(root, projectId, normalized);
  await onSnapshotWritten?.();

  for (let attempt = 0; attempt < 3; attempt++) {
    const state = attempt === 0 ? initial : await inspect(root, projectId, candidate.ref.id);
    if (state.blocked) throw new Error("工作区恢复路径不可安全访问。");
    const current = state.disk.status === "valid" ? state.disk.pointer : null;
    const selected = state.sessions.find(({ ref }) => ref.id === current?.selected?.id)?.ref ?? null;
    const previous = state.sessions.find(({ ref }) => ref.id === current?.previous?.id)?.ref ?? null;
    const competing = state.base !== base || state.recovery.status === "choose";
    let next: Pointer;
    if (competing) {
      const options = state.recovery.status === "choose" ? state.options : [];
      const branches = uniqueRefs([...options.map(({ ref }) => ref), candidate.ref]).filter(
        (ref) => ref.id !== selected?.id,
      );
      const fallback = previous && selected && !branches.some((ref) => ref.id === previous.id) ? previous : null;
      const retained = archived(state).filter((ref) => !branches.some((branch) => branch.id === ref.id));
      next = pointer(projectId, selected, fallback, branches, retained, state.damaged ? "damaged" : null);
    } else {
      next = pointer(projectId, candidate.ref, selected, [], archived(state));
    }
    try {
      await commitPointer(root, projectId, state, next, candidate);
    } catch (error) {
      if (error instanceof BaselineChanged) continue;
      throw error;
    }
    if (!competing && previous) await collectPrevious(root, projectId, next, previous);
    return result(await inspect(root, projectId));
  }
  throw new Error("工作区恢复指针持续变化，已保留完整待选会话，请重新打开工程。");
}

export async function chooseWorkspace(
  root: string,
  projectId: string,
  base: string | null,
  id: string | null,
): Promise<Result> {
  await assertProject(root, projectId);
  const state = await inspect(root, projectId);
  if (state.base !== base) throw new Error("工作区恢复记录已变化，请重新打开工程后选择。");
  if (state.blocked) throw new Error("工作区恢复路径不可安全访问。");
  if (state.recovery.status !== "choose") throw new Error("当前没有待选择的工作区恢复记录。");
  const selected = id === null ? null : state.options.find(({ ref }) => ref.id === id);
  if ((id !== null && !selected) || (id === null && state.options.length))
    throw new Error("请明确选择一份可用工作区会话。");
  const retained = uniqueRefs([...archived(state), ...state.sessions.map(({ ref }) => ref)]).filter(
    (ref) => ref.id !== selected?.ref.id,
  );
  const next = pointer(projectId, selected?.ref ?? null, null, [], retained);
  await commitPointer(root, projectId, state, next);
  return result(await inspect(root, projectId));
}
