import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import type { Manifest } from "../src/shared/contracts";

export async function writeLegacyProject(source: string, parent: string, name: string) {
  const root = path.join(parent, name);
  await fs.mkdir(root);
  for (const folder of ["text", "notes", "memories", "tmp", ".pi/sessions"])
    await fs.mkdir(path.join(root, folder), { recursive: true });
  const bytes = await fs.readFile(source);
  const paper = { id: randomUUID(), path: "text/paper.pdf", sha256: createHash("sha256").update(bytes).digest("hex") };
  const manifest: Manifest = { formatVersion: 1, id: randomUUID(), name, paper };
  await fs.writeFile(path.join(root, paper.path), bytes);
  await fs.writeFile(path.join(root, "paper30min.json"), JSON.stringify(manifest));
  return root;
}
