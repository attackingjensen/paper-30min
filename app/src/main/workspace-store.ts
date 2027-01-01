import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { WorkspaceChoice, WorkspaceLayout, WorkspaceRecovery } from "../shared/workspace.js";
import { atomicJson, ensureManagedDirectory, parseProjectIdentity, readManagedJson } from "./project-core.js";
import { fields, validUuid, validateLayout } from "./workspace-validation.js";
import {
  digest,
  knownDraftFiles,
  loadDrafts,
  managedEntry,
  parseDraftRefs,
  planDrafts,
  recoverDrafts,
  validDigest,
  writeDrafts,
  type DraftEntry,
  type DraftRef,
} from "./workspace-drafts.js";

const workspaceDirectory = ".paper30min/workspace";
const sessionsDirectory = workspaceDirectory + "/sessions";
const pointerFile = workspaceDirectory + "/current.json";
const budget = 1024 * 1024;

interface SessionRef {
  id: string;
  sha256: string;
}

export interface WorkspaceWriter {
  workspaceBranch?: { current: string; previous?: string };
}

interface SessionRecord {
  formatVersion: 1 | 2;
  projectId: string;
  sessionId: string;
  savedAt: string;
  layout: WorkspaceLayout;
  drafts?: DraftRef[];
}

interface Session {
  ref: SessionRef;
  record: SessionRecord;
  entries: DraftEntry[];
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
  damagedSessions?: string[];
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
  broken: BrokenSession[];
}

interface BrokenSession {
  id: string;
  reason: string;
  layoutRef?: SessionRef;
  refs?: DraftRef[];
}

class BaselineChanged extends Error {}
class SessionDamage extends Error {
  constructor(
    message: string,
    readonly index?: { layoutRef: SessionRef; refs: DraftRef[] },
  ) {
    super(message);
  }
}

function damagedSession(id: string, error: unknown): BrokenSession {
  return error instanceof SessionDamage
    ? { id, reason: error.message, ...error.index }
    : { id, reason: "布局格式或引用无效" };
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
  const pointer = fields(
    value,
    ["formatVersion", "projectId", "generation", "selected", "previous", "branches", "retained", "diagnostic"],
    ["damagedSessions"],
  );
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
  const damagedSessions = pointer.damagedSessions;
  const refs = [selected, previous, ...branches, ...retained].filter((ref) => ref !== null);
  if (
    (!selected && previous) ||
    (pointer.diagnostic && !branches.length) ||
    new Set(refs.map((ref) => ref.id)).size !== refs.length ||
    (damagedSessions !== undefined &&
      (!pointer.diagnostic ||
        !Array.isArray(damagedSessions) ||
        !damagedSessions.every(validUuid) ||
        new Set(damagedSessions).size !== damagedSessions.length))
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
    ...(damagedSessions === undefined ? {} : { damagedSessions: damagedSessions as string[] }),
  };
}

async function assertProject(root: string, projectId: string) {
  const { value } = await readManagedJson(root, "paper30min.json", "工程清单");
  if (parseProjectIdentity(value).id !== projectId) throw new Error("工作区所属工程身份已变化，请重新打开工程。");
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

async function loadSession(
  root: string,
  projectId: string,
  id: string,
  expected?: SessionRef,
  materialize = false,
): Promise<Session> {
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
  const envelope = fields(
    value,
    ["formatVersion", "projectId", "sessionId", "savedAt", "layout", "contentSha256"],
    ["drafts"],
  );
  if (
    (envelope.formatVersion !== 1 && envelope.formatVersion !== 2) ||
    envelope.projectId !== projectId ||
    envelope.sessionId !== id ||
    !timestamp(envelope.savedAt) ||
    !validDigest(envelope.contentSha256)
  )
    throw new SessionDamage("会话格式或工程身份无效");
  const layout = validateLayout(envelope.layout);
  if (layout.drafts !== undefined || (envelope.formatVersion === 1 && envelope.drafts !== undefined))
    throw new SessionDamage("工作区草稿索引格式无效");
  const drafts = envelope.formatVersion === 2 ? parseDraftRefs(envelope.drafts) : undefined;
  const record: SessionRecord = {
    formatVersion: envelope.formatVersion,
    projectId,
    sessionId: id,
    savedAt: envelope.savedAt,
    layout,
    ...(drafts === undefined ? {} : { drafts }),
  };
  if (digest(JSON.stringify(record)) !== envelope.contentSha256) throw new SessionDamage("会话内容摘要不符");
  if (!drafts) return { ref, record, entries: [] };
  const tabs = new Set(layout.panes.flatMap((pane) => pane.tabs.map((tab) => tab.key)));
  const loaded = await loadDrafts(root, projectId, id, drafts, tabs, materialize).catch((error: unknown) => {
    throw new SessionDamage(`草稿损坏或不完整：${error instanceof Error ? error.message : "读取失败"}`, {
      layoutRef: ref,
      refs: drafts,
    });
  });
  if (materialize) record.layout = { ...layout, drafts: loaded.drafts };
  return { ref, record, entries: loaded.entries };
}

function choice({ record, ref, entries }: Session): WorkspaceChoice {
  const tabs = record.layout.panes.flatMap((pane) => pane.tabs);
  return {
    id: ref.id,
    savedAt: record.savedAt,
    titles: tabs.map((tab) => tab.title),
    tabs: tabs.length,
    ...(entries.length && { drafts: entries.length }),
  };
}

async function scanSessions(root: string, projectId: string, ignore?: string) {
  const sessions: Session[] = [];
  const broken: BrokenSession[] = [];
  let blocked = false;
  try {
    const entry = await managedEntry(root, sessionsDirectory, true);
    if (entry) {
      for (const id of (await fs.readdir(entry.file)).sort()) {
        if (id === ignore || !validUuid(id)) continue;
        try {
          sessions.push(await loadSession(root, projectId, id));
        } catch (error) {
          broken.push(damagedSession(id, error));
        }
      }
    }
  } catch {
    blocked = true;
  }
  return { sessions, broken, blocked };
}

async function recoveryState(
  root: string,
  projectId: string,
  disk: PointerRead,
  sessions: Session[],
  options: Session[],
  messages: string[],
  broken: BrokenSession[],
  blocked: boolean,
): Promise<State> {
  const { drafts, limited } = await recoverDrafts(root, projectId, broken);
  const base =
    "recovery:" +
    digest(
      JSON.stringify([
        disk.fingerprint,
        sessions.map(({ ref }) => ref),
        broken,
        blocked,
        drafts.map(({ payload, ...draft }) => [draft, digest(payload)]),
        limited,
      ]),
    );
  return {
    disk,
    base,
    sessions,
    options,
    blocked,
    broken,
    damaged: blocked || disk.status !== "valid" || broken.length > 0 || disk.pointer.diagnostic === "damaged",
    recovery: {
      status: "choose",
      message: [
        ...messages,
        ...(broken.length
          ? ["损坏或不完整的工作区会话：" + broken.map(({ id, reason }) => id + "（" + reason + "）").join("；")]
          : []),
        ...(limited
          ? [
              "部分草稿超过恢复总量预算，原始会话文件仍保留，可在工程的 .paper30min/workspace/sessions/<会话标识>/drafts/ 中复制各草稿的 payload.json。",
            ]
          : []),
      ].join(" "),
      options: options.map(choice),
      ...(drafts.length ? { recoverable: drafts } : {}),
    },
  };
}

async function inspect(root: string, projectId: string, ignore?: string, materialize = true): Promise<State> {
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
        broken: [],
        recovery: { status: "fresh" },
      };
    return recoveryState(
      root,
      projectId,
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
    return recoveryState(root, projectId, disk, [], [], ["工作区会话目录不可安全访问。"], [], true);
  }
  const { selected, previous, branches, retained } = disk.pointer;
  const sessions: Session[] = [];
  const broken: BrokenSession[] = [];
  const load = async (ref: SessionRef) => {
    try {
      sessions.push(
        await loadSession(root, projectId, ref.id, ref, materialize && ref.id === selected?.id && !branches.length),
      );
    } catch (error) {
      broken.push(damagedSession(ref.id, error));
    }
  };
  for (const ref of [selected, previous, ...branches]) if (ref) await load(ref);
  const damaged = disk.pointer.damagedSessions ?? [];
  if (broken.length || damaged.length) {
    for (const ref of retained) await load(ref);
    for (const id of damaged)
      if (!broken.some((entry) => entry.id === id) && !sessions.some(({ ref }) => ref.id === id))
        broken.push({ id, reason: "先前记录已损坏" });
    return recoveryState(
      root,
      projectId,
      disk,
      sessions,
      sessions,
      ["工作区恢复记录不完整，请明确选择可用会话。"],
      broken,
      false,
    );
  }
  const selectedSession = sessions.find(({ ref }) => ref.id === selected?.id);
  if (branches.length) {
    const options = sessions.filter(({ ref }) => ref.id !== previous?.id);
    return recoveryState(
      root,
      projectId,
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
    broken: [],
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
  damagedSessions: string[] = [],
): Pointer {
  return {
    formatVersion: 1,
    projectId,
    generation: randomUUID(),
    selected,
    previous,
    branches,
    retained,
    diagnostic,
    ...(damagedSessions.length ? { damagedSessions } : {}),
  };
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
    const observed = await inspect(root, projectId, candidate?.ref.id, false);
    if (observed.base !== state.base) throw new BaselineChanged("工作区恢复指针在提交前已变化。");
    if (observed.blocked) throw new Error("工作区恢复指针路径不可安全访问。");
    if (candidate) await loadSession(root, projectId, candidate.ref.id, candidate.ref);
  });
}

async function createSession(
  root: string,
  projectId: string,
  { drafts, ...layout }: WorkspaceLayout,
  previous: DraftEntry[],
): Promise<Session> {
  const id = randomUUID();
  const planned = drafts === undefined ? undefined : planDrafts(projectId, id, drafts);
  const record: SessionRecord = {
    formatVersion: drafts === undefined ? 1 : 2,
    projectId,
    sessionId: id,
    savedAt: new Date().toISOString(),
    layout,
    ...(planned === undefined ? {} : { drafts: planned.map(({ ref }) => ref) }),
  };
  const envelope = { ...record, contentSha256: digest(JSON.stringify(record)) };
  if (Buffer.byteLength(JSON.stringify(envelope, null, 2) + "\n") > budget)
    throw new Error("工作区恢复会话超过 1 MiB 写入预算。");
  const parent = await ensureManagedDirectory(root, sessionsDirectory);
  const directory = path.join(parent, id);
  await fs.mkdir(directory);
  if (planned !== undefined) await writeDrafts(root, id, planned, previous);
  await atomicJson(path.join(directory, "layout.json"), envelope);
  return loadSession(root, projectId, id);
}

async function collectPrevious(root: string, projectId: string, next: Pointer, obsolete: SessionRef) {
  if (
    [next.selected, next.previous, ...next.branches, ...next.retained].some((ref) => ref?.id === obsolete.id) ||
    next.damagedSessions?.includes(obsolete.id)
  )
    return;
  try {
    await assertProject(root, projectId);
    const disk = await readPointer(root, projectId);
    if (disk.status !== "valid" || !isDeepStrictEqual(disk.pointer, next)) return;
    const relative = sessionsDirectory + "/" + obsolete.id;
    const directory = await managedEntry(root, relative, true);
    if (!directory) return;
    const session = await loadSession(root, projectId, obsolete.id, obsolete);
    const names = (await fs.readdir(directory.file)).sort();
    if (!isDeepStrictEqual(names, session.entries.length ? ["drafts", "layout.json"] : ["layout.json"])) return;
    if (session.entries.length) {
      const drafts = await knownDraftFiles(root, obsolete.id, session.entries);
      if (!drafts) return;
      for (const draft of drafts) {
        await fs.unlink(path.join(draft, "payload.json"));
        await fs.unlink(path.join(draft, "record.json"));
        await fs.rmdir(draft);
      }
      await fs.rmdir(path.join(directory.file, "drafts"));
    }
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
  onSnapshotWritten?: (id: string) => void | Promise<void>,
  writer?: WorkspaceWriter,
): Promise<Result> {
  const ownBranch = writer?.workspaceBranch;
  await assertProject(root, projectId);
  const { drafts, ...rest } = validateLayout(layout);
  const normalized = {
    ...validateLayout(JSON.parse(JSON.stringify(rest)) as unknown),
    ...(drafts === undefined ? {} : { drafts }),
  };
  const initial = await inspect(root, projectId);
  if (initial.blocked) throw new Error("工作区恢复路径不可安全访问。");
  if (base === initial.base) {
    if (initial.recovery.status === "choose" && !ownBranch) return result(initial);
    if (initial.recovery.status === "ready" && isDeepStrictEqual(initial.recovery.layout, normalized))
      return result(initial);
  }
  const selectedId = initial.disk.status === "valid" ? initial.disk.pointer.selected?.id : undefined;
  const selectedSession = initial.sessions.find(({ ref }) => ref.id === (ownBranch?.current ?? selectedId));
  const candidate = await createSession(root, projectId, normalized, selectedSession?.entries ?? []);
  await onSnapshotWritten?.(candidate.ref.id);

  for (let attempt = 0; attempt < 3; attempt++) {
    const state = attempt === 0 ? initial : await inspect(root, projectId, candidate.ref.id);
    if (state.blocked) throw new Error("工作区恢复路径不可安全访问。");
    const current = state.disk.status === "valid" ? state.disk.pointer : null;
    const selected = state.sessions.find(({ ref }) => ref.id === current?.selected?.id)?.ref ?? null;
    const previous = state.sessions.find(({ ref }) => ref.id === current?.previous?.id)?.ref ?? null;
    const competing = state.base !== base || state.recovery.status === "choose";
    const replaced = state.base === base ? current?.branches.find((ref) => ref.id === ownBranch?.current) : undefined;
    const obsolete = replaced
      ? current?.retained.find((ref) => ref.id === ownBranch?.previous && !state.broken.some(({ id }) => id === ref.id))
      : undefined;
    let next: Pointer;
    if (competing) {
      const options = state.options.filter(({ ref }) => ref.id !== replaced?.id && ref.id !== obsolete?.id);
      const branches = uniqueRefs([...options.map(({ ref }) => ref), candidate.ref]).filter(
        (ref) => ref.id !== selected?.id,
      );
      const fallback = previous && selected && !branches.some((ref) => ref.id === previous.id) ? previous : null;
      const damagedLayouts = state.broken.flatMap(({ layoutRef }) => (layoutRef ? [layoutRef] : []));
      const retained = uniqueRefs([...archived(state), ...damagedLayouts]).filter(
        (ref) => ref.id !== obsolete?.id && !branches.some((branch) => branch.id === ref.id),
      );
      if (replaced) retained.push(replaced);
      next = pointer(projectId, selected, fallback, branches, retained, state.damaged ? "damaged" : null, [
        ...new Set(state.broken.map(({ id }) => id)),
      ]);
    } else {
      next = pointer(projectId, candidate.ref, selected, [], archived(state));
    }
    try {
      await commitPointer(root, projectId, state, next, candidate);
    } catch (error) {
      if (error instanceof BaselineChanged) continue;
      throw error;
    }
    const saved = await inspect(root, projectId);
    if (
      saved.disk.status !== "valid" ||
      !isDeepStrictEqual(saved.disk.pointer, next) ||
      !saved.sessions.some(({ ref }) => ref.id === candidate.ref.id)
    )
      throw new Error("没有找到刚保存的工作区，请保留当前输入并重试。");
    if (writer) writer.workspaceBranch = competing ? { current: candidate.ref.id, previous: replaced?.id } : undefined;
    if (!competing && previous) await collectPrevious(root, projectId, next, previous);
    if (obsolete) await collectPrevious(root, projectId, next, obsolete);
    return result(saved);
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
