import * as fs from "node:fs/promises";
import path from "node:path";
import type { Project } from "../shared/contracts.js";

export const manifestName = "paper30min.json";
const excludedResultRoots = new Set(["tmp", "paper", "sources"]);

/** 两种视图共用隐藏项与链接边界，成果扫描在进入受管目录之前剪枝。 */
export async function listProjectFiles(root: string, scope: "workspace" | "result-markdown", signal?: AbortSignal) {
  const files: Project["files"] = [];
  const resultsOnly = scope === "result-markdown";
  async function walk(directory: string, prefix: string) {
    signal?.throwIfAborted();
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      signal?.throwIfAborted();
      const name = entry.name;
      const comparedName = resultsOnly ? name.toLowerCase() : name;
      if (
        entry.isSymbolicLink() ||
        name.startsWith(".") ||
        comparedName === manifestName ||
        comparedName === "node_modules"
      )
        continue;
      if (resultsOnly && !prefix && excludedResultRoots.has(comparedName)) continue;
      const relative = prefix + name;
      if (!resultsOnly || (entry.isFile() && /\.(md|markdown)$/i.test(name))) {
        files.push({ path: relative, directory: entry.isDirectory() });
      }
      if (entry.isDirectory()) await walk(path.join(directory, name), relative + "/");
    }
  }
  await walk(root, "");
  signal?.throwIfAborted();
  return files.sort((a, b) => a.path.localeCompare(b.path));
}
