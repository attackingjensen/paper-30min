import path from "node:path";
import { randomUUID } from "node:crypto";
import type { CoreCommand, TaskCommand, TaskPhase, TaskStatus } from "../shared/contracts.js";
import { canonicalRoot } from "./project-core.js";

const taskTypes: Record<TaskCommand["type"], true> = {
  coreTranslationStart: true,
  coreTranslationFillGaps: true,
  coreTranslationUpdateStale: true,
  coreTranslationRetranslate: true,
  corePdfReference: true,
  corePdfImport: true,
  corePdfResume: true,
  corePdfReparse: true,
  corePdfResumeReparse: true,
  corePdfPublishCandidate: true,
  corePdfReconvert: true,
  coreArxivPdfFallbackImport: true,
  coreArxivImport: true,
  coreArxivResume: true,
  coreArxivCheckUpdate: true,
  coreArxivUpdateCandidate: true,
  coreArxivRefetch: true,
  coreArxivReconvert: true,
  coreArxivPublishCandidate: true,
};

export function isTask(command: CoreCommand): command is TaskCommand {
  return Object.hasOwn(taskTypes, command.type);
}

export interface TaskContext {
  bindRoot: (canonical: string) => void;
  signal: AbortSignal;
  phase: (phase: TaskPhase) => void;
}

interface Active {
  status: TaskStatus;
  controller: AbortController;
  done: Promise<void>;
}

function outcome(value: unknown, cancelled: boolean): TaskStatus["phase"] {
  if (!value || typeof value !== "object") return cancelled ? "cancelled" : "completed";
  if ("outcome" in value) {
    if (value.outcome === "published" || value.outcome === "candidate") return "completed";
    if (value.outcome === "stopped" || value.outcome === "cancelled") return "cancelled";
    if (
      value.outcome === "incomplete" &&
      "task" in value &&
      value.task &&
      typeof value.task === "object" &&
      "phase" in value.task
    ) {
      switch (value.task.phase) {
        case "stopped":
          return "cancelled";
        case "failed":
        case "remote-failed":
          return "failed";
        default:
          return "recovery-required";
      }
    }
    if (value.outcome === "snapshot-failed") return cancelled ? "cancelled" : "failed";
  }
  if ("revisionId" in value || ("ok" in value && value.ok === true)) return "completed";
  if (cancelled) return "cancelled";
  if ("ok" in value && value.ok === false) return "failed";
  if ("status" in value && value.status === "skipped") return "skipped";
  return "completed";
}

export class TaskRegistry {
  private active = new Map<string, Active>();
  private history = new Map<string, TaskStatus>();

  status(id: string) {
    const status = this.active.get(id)?.status ?? this.history.get(id);
    return status ? { ...status } : null;
  }

  list(root: string) {
    return [...Array.from(this.active.values(), (entry) => entry.status), ...this.history.values()]
      .filter((status) => status.root === root)
      .map((status) => ({ ...status }));
  }

  async run<T>(command: TaskCommand, execute: (task: TaskContext) => Promise<T>) {
    const operationId = command.operationId ?? randomUUID();
    if (typeof operationId !== "string" || !operationId.trim()) throw new Error("无效的操作身份。");
    if (this.active.has(operationId)) throw new Error("操作正在进行中。");
    const previous = this.history.get(operationId);
    if (previous) {
      const asksForUpload =
        command.type === "corePdfImport" ||
        command.type === "corePdfReparse" ||
        command.type === "coreArxivPdfFallbackImport";
      if (
        !asksForUpload ||
        previous.command !== command.type ||
        previous.root !== command.root ||
        previous.phase === "recovery-required"
      )
        throw new Error("操作身份已使用。");
      this.history.delete(operationId);
    }
    const status: TaskStatus = {
      operationId,
      command: command.type,
      phase: "preparing",
      root: "root" in command ? command.root : path.join(command.parent, command.name),
      ...("language" in command ? { language: command.language } : {}),
    };
    const controller = new AbortController();
    const { signal } = controller;
    const settled = Promise.withResolvers<void>();
    const entry = { status, controller, done: settled.promise };
    this.active.set(operationId, entry);
    try {
      const value = await execute({
        signal,
        bindRoot: (canonical) => {
          if (this.active.get(operationId) === entry) status.root = canonical;
        },
        phase: (phase) => {
          if (!signal.aborted && this.active.get(operationId) === entry) status.phase = phase;
        },
      });
      status.phase = outcome(value, signal.aborted);
      return value;
    } catch (error) {
      status.phase = signal.aborted ? "cancelled" : "failed";
      throw error;
    } finally {
      this.active.delete(operationId);
      this.history.set(operationId, status);
      if (this.history.size > 256) this.history.delete(this.history.keys().next().value!);
      settled.resolve();
    }
  }

  async cancel(id: string, importsOnly = false) {
    const entry = this.active.get(id);
    if (!entry || (importsOnly && entry.status.language)) return { cancelled: false };
    await this.stop([entry]);
    return { cancelled: entry.status.phase === "cancelled" };
  }

  async stopProject(root: string, language?: string) {
    const candidates = [...this.active.values()].filter(
      ({ status }) => language === undefined || status.language === language,
    );
    const exact = candidates.filter(({ status }) => status.root === root);
    const stopping = this.stop(exact);
    const aliases = candidates.filter(({ status }) => status.root !== root);
    if (aliases.length) {
      const canonical = await canonicalRoot(root).catch(() => root);
      await Promise.all(
        aliases.map(async (entry) => {
          if (
            entry.status.root === canonical ||
            (await canonicalRoot(entry.status.root!).catch(() => null)) === canonical
          )
            await this.stop([entry]);
        }),
      );
    }
    await stopping;
  }

  settleTranslations() {
    return this.stop([...this.active.values()].filter((entry) => entry.status.language));
  }

  shutdown() {
    return this.stop([...this.active.values()]);
  }

  private async stop(entries: Active[]) {
    for (const entry of entries) {
      if (this.active.get(entry.status.operationId) !== entry) continue;
      entry.status.phase = "cancelling";
      entry.controller.abort(entry.status.language ? "user-stop" : undefined);
    }
    await Promise.all(entries.map((entry) => entry.done));
  }
}

export const tasks = new TaskRegistry();
