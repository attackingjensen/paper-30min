import * as fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { parseAnnotationSidecar, type AnnotationSidecar } from "../../shared/annotations/records.js";
import {
  atomicJson,
  ensureManagedDirectory,
  openProject,
  readManagedJson,
  readRevision,
  withProjectWriteLock,
} from "../project-core.js";

const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** 缺失侧车表示尚无批注；损坏或不安全的路径必须报错。 */
export async function readAnnotationStore(root: string, revisionId: string) {
  root = await fs.realpath(root);
  await readRevision(root, revisionId);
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
export async function writeAnnotationStore(root: string, sidecar: AnnotationSidecar, expectedHash: string | null) {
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
    await atomicJson(path.join(directory, "annotations.json"), sidecar, verify);
    return readAnnotationStore(root, sidecar.revisionId);
  });
}
