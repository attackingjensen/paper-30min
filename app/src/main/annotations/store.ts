import * as fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { parseAnnotationSidecar, type AnnotationSidecar } from "../../shared/annotations/records.js";
import {
  atomicJson,
  ensureManagedDirectory,
  openProject,
  readManagedJson,
  readRevision,
  readCurrentRevisionId,
  type RevisionTransition,
  withProjectWriteLock,
} from "../project-core.js";

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** 缺失侧车表示尚无批注；损坏或不安全的路径必须报错。 */
export async function readAnnotationStore(
  root: string,
  revisionId: string,
): Promise<{ sidecar: AnnotationSidecar; hash: string | null }> {
  root = await fs.realpath(root);
  await readRevision(root, revisionId);
  return readSidecar(root, revisionId);
}

export function readMigrationBase(input: RevisionTransition) {
  return readSidecar(input.root, input.baseRevision);
}

async function readSidecar(root: string, revisionId: string) {
  try {
    const { value, bytes } = await readManagedJson(
      root,
      `.paper30min/revisions/${revisionId}/annotations.json`,
      "批注侧车",
    );
    return { sidecar: parseAnnotationSidecar(value, revisionId), hash: digest(bytes) };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return { sidecar: { formatVersion: 1, revisionId, records: [] } satisfies AnnotationSidecar, hash: null };
  }
}

/** 在工程锁内复核 current 和文件字节，冲突时保留原文件。 */
export async function writeAnnotationStore(
  root: string,
  sidecar: AnnotationSidecar,
  expectedHash: string | null,
  guard?: { beforeCommit: () => Promise<void>; signal?: AbortSignal },
) {
  root = await fs.realpath(root);
  parseAnnotationSidecar(sidecar, sidecar.revisionId);
  return withProjectWriteLock(root, async () => {
    const opened = await openProject(root);
    if (opened.currentRevision?.revisionId !== sidecar.revisionId) throw new Error("批注 revision 已变化。");
    const directory = await ensureManagedDirectory(root, `.paper30min/revisions/${sidecar.revisionId}`);
    const verify = async () => {
      if ((await readAnnotationStore(root, sidecar.revisionId)).hash !== expectedHash)
        throw new Error("批注侧车基线冲突，请重新读取。");
    };
    await verify();
    await atomicJson(path.join(directory, "annotations.json"), sidecar, async () => {
      await guard?.beforeCommit();
      await verify();
      guard?.signal?.throwIfAborted();
    });
    return readAnnotationStore(root, sidecar.revisionId);
  });
}

export async function writeMigratedAnnotationStore(
  input: RevisionTransition,
  sidecar: AnnotationSidecar,
  expectedBaseHash: string,
) {
  const { root, revisionId } = input;
  parseAnnotationSidecar(sidecar, revisionId);
  const verify = async () => {
    if ((await readCurrentRevisionId(root)) !== input.baseRevision) throw new Error("批注迁移基线已变化。");
    if ((await readMigrationBase(input)).hash !== expectedBaseHash) throw new Error("批注侧车在迁移期间发生变化。");
  };
  await verify();
  const relative = `.paper30min/revisions/${sidecar.revisionId}/annotations.json`;
  try {
    const existing = await readManagedJson(root, relative, "批注侧车");
    const parsed = parseAnnotationSidecar(existing.value, sidecar.revisionId);
    if (!isDeepStrictEqual(parsed, sidecar)) throw new Error("目标 revision 已有不同的批注侧车。");
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const directory = await ensureManagedDirectory(root, `.paper30min/revisions/${sidecar.revisionId}`);
  await atomicJson(path.join(directory, "annotations.json"), sidecar, verify);
}
