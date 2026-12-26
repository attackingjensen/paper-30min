import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { listProjectFiles } from "../project-files.js";
import { parseResultMarkdown, resultFileByteLimit } from "./markdown.js";

type SkipReason = "file-budget" | "scan-budget" | "file-changed" | "invalid-utf8" | "read-failed" | "parse-failed";
type ScanResult =
  | { path: string; status: "parsed"; document: ReturnType<typeof parseResultMarkdown> }
  | { path: string; status: "skipped"; reason: SkipReason };

async function readSource(
  file: string,
  budget: { remaining: number },
  signal?: AbortSignal,
): Promise<{ source: string } | { reason: SkipReason }> {
  const entry = await fs.lstat(file, { bigint: true });
  if (!entry.isFile() || path.relative(file, await fs.realpath(file)) !== "") return { reason: "file-changed" };
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await fs.open(file, flags);
  try {
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile() || entry.dev !== stat.dev || entry.ino !== stat.ino) return { reason: "file-changed" };
    if (stat.size > BigInt(resultFileByteLimit)) return { reason: "file-budget" };
    const size = Number(stat.size);
    if (size > budget.remaining) return { reason: "scan-budget" };
    // 在分配与读取前预留预算；失败或文件增长都不能导致重复消费额度。
    budget.remaining -= size;
    const bytes = Buffer.allocUnsafe(size);
    for (let offset = 0; offset < size;) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(bytes, offset, size - offset, offset);
      if (!bytesRead) return { reason: "file-changed" };
      offset += bytesRead;
    }
    const after = await fs.lstat(file, { bigint: true });
    if (
      stat.dev !== after.dev ||
      stat.ino !== after.ino ||
      stat.size !== after.size ||
      stat.mtimeNs !== after.mtimeNs ||
      stat.ctimeNs !== after.ctimeNs ||
      path.relative(file, await fs.realpath(file)) !== ""
    ) {
      return { reason: "file-changed" };
    }
    try {
      return { source: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) };
    } catch (error) {
      if (error instanceof TypeError) return { reason: "invalid-utf8" };
      throw error;
    }
  } finally {
    await handle.close();
  }
}

function readDraft(source: string, budget: { remaining: number }) {
  const bytes = Buffer.byteLength(source);
  if (bytes > resultFileByteLimit) return { reason: "file-budget" } as const;
  if (bytes > budget.remaining) return { reason: "scan-budget" } as const;
  budget.remaining -= bytes;
  return { source };
}

export async function* scanResultMarkdown(
  root: string,
  signal?: AbortSignal,
  drafts?: ReadonlyMap<string, string>,
): AsyncGenerator<ScanResult> {
  signal?.throwIfAborted();
  const canonicalRoot = await fs.realpath(root);
  const files = await listProjectFiles(canonicalRoot, "result-markdown", signal);
  const budget = { remaining: 128 * 1024 * 1024 };
  for (const entry of files) {
    signal?.throwIfAborted();
    const relative = entry.path;
    const draft = drafts?.get(relative);
    const read =
      draft !== undefined
        ? readDraft(draft, budget)
        : await readSource(path.join(canonicalRoot, relative), budget, signal).catch(() => ({
            reason: "read-failed" as const,
          }));
    signal?.throwIfAborted();
    if ("reason" in read) {
      yield { path: relative, status: "skipped", reason: read.reason };
      continue;
    }
    let document: ReturnType<typeof parseResultMarkdown>;
    try {
      document = parseResultMarkdown(relative, read.source);
    } catch {
      yield { path: relative, status: "skipped", reason: "parse-failed" };
      continue;
    }
    yield { path: relative, status: "parsed", document };
  }
  signal?.throwIfAborted();
}
