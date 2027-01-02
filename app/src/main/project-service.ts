import * as fs from "node:fs/promises";
import path from "node:path";
import { constants } from "node:fs";
import { atomicJson, openProject } from "./project-core.js";
import type { Command, Preferences } from "../shared/contracts.js";

export class ProjectService {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private configFile: string) {}

  dispatch(command: Command) {
    const result = this.queue.then(() => this.execute(command));
    this.queue = result.catch(() => undefined);
    return result;
  }

  async close() {
    await this.queue;
  }

  private async preferences(): Promise<Preferences> {
    try {
      const p = JSON.parse(await fs.readFile(this.configFile, "utf8")) as Preferences;
      if (
        (p.defaultFolder !== null && typeof p.defaultFolder !== "string") ||
        !Array.isArray(p.recent) ||
        p.recent.some((r) => typeof r.root !== "string" || typeof r.name !== "string") ||
        (p.resultOpen !== undefined &&
          (!p.resultOpen ||
            typeof p.resultOpen !== "object" ||
            Array.isArray(p.resultOpen) ||
            Object.entries(p.resultOpen).some(
              ([kind, position]) => !["note", "explanation"].includes(kind) || !["current", "side"].includes(position),
            )))
      )
        throw new Error("本机配置已损坏。");
      return p;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { defaultFolder: null, recent: [] };
      throw error;
    }
  }

  private async savePreferences(p: Preferences) {
    await fs.mkdir(path.dirname(this.configFile), { recursive: true });
    await atomicJson(this.configFile, p);
  }

  private async execute(command: Command) {
    if (command.type === "preferences") {
      const p = await this.preferences();
      p.recent = await Promise.all(
        p.recent.map(async ({ root, name }) => {
          // 移动或损坏的目录仍保留在列表中，点击时再报告具体原因。
          const result = await openProject(root).catch(() => null);
          return result?.kind === "legacy" ? { root, name, legacyVersion: result.version } : { root, name };
        }),
      );
      return p;
    }
    if (command.type === "open") {
      const result = await openProject(command.root);
      if (result.kind === "legacy") return result;
      const p = await this.preferences();
      p.recent = [
        { root: result.root, name: result.manifest.name },
        ...p.recent.filter((r) => r.root !== result.root),
      ].slice(0, 20);
      await this.savePreferences(p);
      return result;
    }
    if (command.type === "setDefault") {
      if (command.folder !== null) {
        if (!path.isAbsolute(command.folder) || !(await fs.stat(command.folder)).isDirectory())
          throw new Error("请选择论文库文件夹。");
        await fs.access(command.folder, constants.W_OK);
      }
      const p = await this.preferences();
      p.defaultFolder = command.folder;
      await this.savePreferences(p);
      return p;
    }
    if (command.type === "setResultOpen") {
      const { kind, position } = command;
      if (!["note", "explanation"].includes(kind) || !["current", "side"].includes(position))
        throw new Error("成果打开位置无效。");
      const p = await this.preferences();
      p.resultOpen = { ...p.resultOpen, [kind]: position };
      await this.savePreferences(p);
      return p;
    }

    throw new Error("不支持此论文操作。");
  }
}
