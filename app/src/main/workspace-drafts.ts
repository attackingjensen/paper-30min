import { createHash } from "node:crypto";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import type { DraftCopy, WorkspaceDraft } from "../shared/workspace.js";
import { atomicJson, readManagedJson } from "./project-core.js";
import {
  draftBudget,
  fields,
  sessionDraftBudget,
  validUuid,
  validateDraftMetadata,
  validateDraftPayload,
} from "./workspace-validation.js";

export interface DraftRef {
  id: string;
  sha256: string;
  payloadSha256?: string;
}

interface DraftRecord {
  formatVersion: 1;
  projectId: string;
  sessionId: string;
  draft: Omit<WorkspaceDraft, "payload">;
  payloadSize: number;
  payloadSha256: string;
}

export interface DraftEntry {
  ref: DraftRef;
  record: DraftRecord;
  size: number;
}

export function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function validDigest(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export async function managedEntry(root: string, relative: string, directory: boolean) {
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

function draftPath(sessionId: string, id?: string) {
  const directory = `.paper30min/workspace/sessions/${sessionId}/drafts`;
  return id === undefined ? directory : `${directory}/${id}`;
}

export function parseDraftRefs(value: unknown): DraftRef[] {
  if (!Array.isArray(value)) throw new Error("工作区草稿索引无效。");
  const seen = new Set<string>();
  return value.map((entry: unknown) => {
    const ref = fields(entry, ["id", "sha256"], ["payloadSha256"]);
    if (!validUuid(ref.id) || !validDigest(ref.sha256) || seen.has(ref.id))
      throw new Error("工作区草稿索引标识无效或重复。");
    if (ref.payloadSha256 !== undefined && !validDigest(ref.payloadSha256)) throw new Error("工作区草稿载荷索引无效。");
    seen.add(ref.id);
    return { id: ref.id, sha256: ref.sha256, payloadSha256: ref.payloadSha256 };
  });
}

async function readDraftRecord(root: string, projectId: string, sessionId: string, id: string): Promise<DraftEntry> {
  const relative = draftPath(sessionId, id) + "/record.json";
  if (!(await managedEntry(root, relative, false))) throw new Error("工作区草稿记录缺失。");
  const { value, bytes } = await readManagedJson(root, relative, "工作区草稿记录");
  const envelope = fields(value, [
    "formatVersion",
    "projectId",
    "sessionId",
    "draft",
    "payloadSize",
    "payloadSha256",
    "contentSha256",
  ]);
  const draft = validateDraftMetadata(envelope.draft);
  if (
    envelope.formatVersion !== 1 ||
    envelope.projectId !== projectId ||
    envelope.sessionId !== sessionId ||
    draft.id !== id ||
    typeof envelope.payloadSize !== "number" ||
    !Number.isSafeInteger(envelope.payloadSize) ||
    envelope.payloadSize < 1 ||
    envelope.payloadSize > draftBudget ||
    !validDigest(envelope.payloadSha256) ||
    !validDigest(envelope.contentSha256)
  )
    throw new Error("工作区草稿记录格式、工程身份或读取预算无效。");
  const record: DraftRecord = {
    formatVersion: 1,
    projectId,
    sessionId,
    draft,
    payloadSize: envelope.payloadSize,
    payloadSha256: envelope.payloadSha256,
  };
  if (digest(JSON.stringify(record)) !== envelope.contentSha256) throw new Error("工作区草稿记录内容摘要不符。");
  return { ref: { id, sha256: digest(bytes) }, record, size: bytes.length };
}

async function readPayload(
  root: string,
  sessionId: string,
  id: string,
  { payloadSize, payloadSha256 }: Pick<DraftRecord, "payloadSize" | "payloadSha256">,
): Promise<string> {
  const entry = await managedEntry(root, draftPath(sessionId, id) + "/payload.json", false);
  if (!entry || entry.stat.size !== payloadSize) throw new Error("工作区草稿载荷缺失或大小不符。");
  const handle = await fs.open(entry.file, "r");
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.size !== payloadSize ||
      stat.dev !== entry.stat.dev ||
      stat.ino !== entry.stat.ino
    )
      throw new Error("工作区草稿载荷路径或大小无效。");
    const bytes = Buffer.alloc(payloadSize);
    let offset = 0;
    while (offset < payloadSize) {
      const read = await handle.read(bytes, offset, payloadSize - offset, offset);
      if (!read.bytesRead) throw new Error("工作区草稿载荷不完整。");
      offset += read.bytesRead;
    }
    if ((await handle.stat()).size !== payloadSize || digest(bytes) !== payloadSha256)
      throw new Error("工作区草稿载荷摘要不符。");
    return validateDraftPayload(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
  } finally {
    await handle.close();
  }
}

export async function loadDrafts(
  root: string,
  projectId: string,
  sessionId: string,
  refs: DraftRef[],
  tabs: ReadonlySet<string>,
  materialize: boolean,
) {
  const entries: DraftEntry[] = [];
  const drafts: WorkspaceDraft[] = [];
  let bytes = 0;
  for (const ref of refs) {
    const entry = await readDraftRecord(root, projectId, sessionId, ref.id);
    if (entry.ref.sha256 !== ref.sha256 || (ref.payloadSha256 && ref.payloadSha256 !== entry.record.payloadSha256))
      throw new Error("工作区草稿记录字节摘要不符。");
    const { draft, payloadSize } = entry.record;
    if (draft.tab !== undefined && !tabs.has(draft.tab)) throw new Error("工作区草稿引用了不存在的页签。");
    bytes += payloadSize + entry.size;
    if (bytes > sessionDraftBudget) throw new Error("工作区草稿总量超过 128 MiB 读取预算。");
    const payload = await readPayload(root, sessionId, ref.id, entry.record);
    entries.push(entry);
    if (materialize) drafts.push({ ...draft, payload });
  }
  return { entries, drafts };
}

export function planDrafts(projectId: string, sessionId: string, drafts: WorkspaceDraft[]) {
  let total = 0;
  return drafts.map(({ payload, ...draft }) => {
    const record: DraftRecord = {
      formatVersion: 1,
      projectId,
      sessionId,
      draft,
      payloadSize: Buffer.byteLength(payload),
      payloadSha256: digest(payload),
    };
    const envelope = { ...record, contentSha256: digest(JSON.stringify(record)) };
    const serialized = JSON.stringify(envelope, null, 2) + "\n";
    const size = Buffer.byteLength(serialized);
    if (size > 1024 * 1024) throw new Error("工作区草稿元数据超过 1 MiB 写入预算。");
    total += size + record.payloadSize;
    if (total > sessionDraftBudget) throw new Error("工作区草稿总量超过 128 MiB 写入预算。");
    const ref = { id: draft.id, sha256: digest(serialized), payloadSha256: record.payloadSha256 };
    return { record, envelope, payload, ref };
  });
}

export async function writeDrafts(
  root: string,
  sessionId: string,
  planned: ReturnType<typeof planDrafts>,
  previous: DraftEntry[],
) {
  if (!planned.length) return;
  await fs.mkdir(path.join(root, draftPath(sessionId)));
  const prior = new Map(previous.map((entry) => [entry.ref.id, entry.record]));
  for (const { record, envelope, payload } of planned) {
    const { draft } = record;
    const directory = path.join(root, draftPath(sessionId, draft.id));
    await fs.mkdir(directory);
    const file = path.join(directory, "payload.json");
    const source = prior.get(draft.id);
    if (source?.payloadSha256 === record.payloadSha256 && source.payloadSize === record.payloadSize) {
      const entry = await managedEntry(root, draftPath(source.sessionId, draft.id) + "/payload.json", false);
      if (!entry) throw new Error("工作区草稿上次载荷缺失。");
      await fs.copyFile(entry.file, file, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
      const handle = await fs.open(file, "r+");
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    } else {
      const handle = await fs.open(file, "wx");
      try {
        await handle.writeFile(payload, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
    await atomicJson(path.join(directory, "record.json"), envelope);
  }
}

export async function recoverDrafts(root: string, projectId: string, sessions: { id: string; refs?: DraftRef[] }[]) {
  const drafts: DraftCopy[] = [];
  const seen = new Set<string>();
  let bytes = 0;
  let limited = false;
  for (const { id: sessionId, refs } of sessions) {
    const index = new Map(refs?.map((ref) => [ref.id, ref]));
    const ids = await managedEntry(root, draftPath(sessionId), true)
      .then((directory) => (directory ? fs.readdir(directory.file) : []))
      .catch(() => [] as string[]);
    for (const id of ids.sort()) {
      if (!validUuid(id)) continue;
      try {
        const ref = index.get(id);
        const entry = await readDraftRecord(root, projectId, sessionId, id).catch(() => null);
        if (!entry || (ref && ref.sha256 !== entry.ref.sha256)) {
          if (!ref?.payloadSha256 || seen.has(ref.payloadSha256)) continue;
          const file = await managedEntry(root, draftPath(sessionId, id) + "/payload.json", false);
          if (!file || file.stat.size > draftBudget) continue;
          if (bytes + file.stat.size > sessionDraftBudget) {
            limited = true;
            continue;
          }
          const payload = await readPayload(root, sessionId, id, {
            payloadSize: file.stat.size,
            payloadSha256: ref.payloadSha256,
          });
          seen.add(ref.payloadSha256);
          bytes += file.stat.size;
          drafts.push({ id, kind: "raw", title: "草稿索引损坏，以下原始内容仅供复制", payload });
          continue;
        }
        const { record, size } = entry;
        const key = digest(JSON.stringify([record.draft, record.payloadSha256]));
        if (seen.has(key)) continue;
        if (bytes + record.payloadSize + size > sessionDraftBudget) {
          limited = true;
          continue;
        }
        const payload = await readPayload(root, sessionId, id, record);
        seen.add(key);
        bytes += record.payloadSize + size;
        drafts.push({ ...record.draft, payload });
      } catch {
        continue;
      }
    }
  }
  return { drafts, limited };
}

export async function knownDraftFiles(root: string, sessionId: string, entries: DraftEntry[]) {
  const directory = await managedEntry(root, draftPath(sessionId), true);
  if (!directory) return entries.length ? null : [];
  const expected = entries.map(({ ref }) => ref.id).sort();
  const actual = (await fs.readdir(directory.file)).sort();
  if (actual.length !== expected.length || actual.some((id, index) => id !== expected[index])) return null;
  const directories: string[] = [];
  for (const id of actual) {
    const entry = await managedEntry(root, draftPath(sessionId, id), true);
    if (!entry) return null;
    const names = (await fs.readdir(entry.file)).sort();
    if (names.length !== 2 || names[0] !== "payload.json" || names[1] !== "record.json") return null;
    for (const file of names)
      if (!(await managedEntry(root, draftPath(sessionId, id) + "/" + file, false))) return null;
    directories.push(entry.file);
  }
  return directories;
}
