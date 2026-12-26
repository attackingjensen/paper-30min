import * as fs from "node:fs/promises";
import path from "node:path";
import { hash } from "node:crypto";

export const indexBudget = 64 * 1024 * 1024;

export function indexDigest(bytes: Uint8Array) {
  return hash("sha256", bytes);
}

export async function managedDirectory(root: string, relative: string, create: boolean) {
  let target = root;
  for (const part of relative.split("/")) {
    if (!part || part === "." || part === ".." || part.includes("\\")) throw new Error("译文侧车路径无效。");
    target = path.join(target, part);
    let entry;
    try {
      entry = await fs.lstat(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      if (!create) return undefined;
      await fs.mkdir(target);
      entry = await fs.lstat(target);
    }
    if (entry.isSymbolicLink() || !entry.isDirectory())
      throw new Error("译文受管目录不能通过符号链接、目录联接或普通文件访问。");
  }
  return target;
}

export async function readBytes(file: string, budget: number, description: string) {
  const entry = await fs.lstat(file);
  if (entry.isSymbolicLink() || !entry.isFile() || entry.size > budget)
    throw new Error(`${description}无效或超过读取预算。`);
  const bytes = await fs.readFile(file);
  if (bytes.byteLength > budget) throw new Error(`${description}超过读取预算。`);
  return bytes;
}

export async function readJsonFile(file: string, budget: number, description: string): Promise<unknown> {
  const bytes = await readBytes(file, budget, description);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch {
    throw new Error(`${description}损坏；请保留现场检查。`);
  }
}
