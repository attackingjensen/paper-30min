import { randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import Type from "typebox";
import Schema from "typebox/schema";
import type { CoreCommand } from "../../shared/contracts.js";
import { MappingEntriesSchema, type PdfMapping } from "../../shared/pdf-mapping.js";
import { validateFacts } from "../parsing/parse-convert.js";
import { FACTS_BUDGET } from "../parsing/parse-snapshot.js";
import { renameManaged } from "../managed-rename.js";
import {
  ensureManagedDirectory,
  readCurrentContent,
  readCurrentRevisionMetadata,
  readManagedJson,
  readSourceSnapshotFile,
  readSourceSnapshotMetadata,
  withProjectWriteLock,
} from "../project-core.js";
import { digest, managedEntry } from "../workspace-drafts.js";
import { mappingTargets, resolveEvidence } from "./mapping-evidence.js";
import { withPdfPages } from "./page-crop.js";
import { readPdfReference } from "./reference.js";

const algorithm = 1;
const directory = ".paper30min/cache/pdf-mapping";
const budget = 256 * 1024 * 1024;
const cacheSchema = Schema.Compile(
  Type.Object(
    {
      key: Type.String(),
      checksum: Type.String(),
      entries: MappingEntriesSchema,
    },
    { additionalProperties: false },
  ),
);

async function cachedEntries(root: string, file: string, key: string) {
  try {
    if (!(await managedEntry(root, file, false))) return;
    const { value } = await readManagedJson(root, file, "PDF 定位缓存", budget);
    if (cacheSchema.Check(value) && value.key === key && digest(key + JSON.stringify(value.entries)) === value.checksum)
      return value.entries;
    return null;
  } catch {
    return null;
  }
}

async function saveEntries(root: string, file: string, key: string, entries: PdfMapping["entries"]) {
  const body = JSON.stringify(entries);
  const checksum = digest(key + body);
  const data = `{"key":"${key}","checksum":"${checksum}","entries":${body}}`;
  if (Buffer.byteLength(data) > budget) return false;
  return withProjectWriteLock(
    root,
    async () => {
      const folder = await ensureManagedDirectory(root, directory);
      await managedEntry(root, file, false);
      const temporary = path.join(folder, `${randomUUID()}.tmp`);
      try {
        await fs.writeFile(temporary, data, { flag: "wx", flush: true });
        await renameManaged(temporary, path.join(root, file));
        return true;
      } finally {
        await fs.rm(temporary, { force: true });
      }
    },
    "operation",
  );
}

async function parseEvidence(root: string, sourceSnapshotId: string) {
  const snapshot = await readSourceSnapshotMetadata(root, sourceSnapshotId);
  if (snapshot.kind !== "pdf-parse" || !snapshot.files.some((file) => file.path === "facts.json")) return;
  const { record, bytes } = await readSourceSnapshotFile(root, snapshot, "facts.json", FACTS_BUDGET);
  const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  return { sha256: record.sha256, facts: validateFacts(value) };
}

export async function readPdfMapping(command: Extract<CoreCommand, { type: "corePdfMapping" }>): Promise<PdfMapping> {
  const { baseRevision: revisionId, reference } = command;
  const { root, revision, documents } = await readCurrentContent(command.root, revisionId);
  const pdf = await readPdfReference(root, command.path, reference);
  if (reference.sourceSnapshotId !== revision.sourceSnapshotId) throw new Error("对照 PDF 来源已变化。");
  const original = reference.kind === "original";
  const evidence = original ? await parseEvidence(root, revision.sourceSnapshotId).catch(() => undefined) : undefined;
  const key = digest(
    JSON.stringify([
      algorithm,
      revision.projectId,
      revision.paperId,
      revisionId,
      revision.sourceSnapshotId,
      revision.files.filter((file) => file.path === "document.json" || file.path === "source-base.json"),
      reference,
      pdf.sha256,
      evidence?.sha256,
    ]),
  );
  const file = `${directory}/${key}.json`;
  const cached = await cachedEntries(root, file, key);
  let entries = cached;
  let cache: PdfMapping["cache"] = "reused";
  let limitation: string | undefined;
  if (!entries) {
    entries = await withPdfPages(pdf.bytes, async (engine, doc) => {
      const { targets, index } = mappingTargets(
        doc,
        documents.document,
        original ? documents.sourceBase : undefined,
        evidence?.facts,
      );
      limitation = await index.scan(engine, doc);
      return resolveEvidence(doc, targets, limitation);
    });
    if (!entries) throw new Error("无法读取 PDF 页面几何信息。");
    const saved = !limitation && (await saveEntries(root, file, key, entries).catch(() => false));
    cache = saved ? (cached === null ? "rebuilt" : "created") : "unsaved";
  }
  await readCurrentRevisionMetadata(root, revisionId);
  let matched = 0;
  let total = 0;
  for (const id in entries) {
    if (entries[id].subject !== "unit") continue;
    total++;
    const { location } = entries[id];
    if (location.kind === "text" || (location.kind === "parsed" && location.textRegions)) matched++;
  }
  return { key, revisionId, entries, matched, total, cache, limitation };
}
