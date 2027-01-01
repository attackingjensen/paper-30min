import { contextBridge, ipcRenderer } from "electron";
import type {
  AgentCommand,
  ChatUpdate,
  ProjectCommand,
  ProjectChange,
  ProjectChangeBatch,
  Desktop,
  PdfUploadConfirmation,
  PdfUploadConfirmationReply,
} from "../shared/contracts.js";
import type { ParsingCommand } from "../shared/parsing.js";

interface Subscription {
  id: string;
  sequence: number;
  listeners: Set<(changes: ProjectChange[]) => void>;
}

const subscriptions = new Map<string, Subscription>();

function subscribe(root: string) {
  const entry: Subscription = { id: crypto.randomUUID(), sequence: 0, listeners: new Set() };
  subscriptions.set(root, entry);
  void ipcRenderer.invoke("project:watch", root, entry.id).catch((error: Error) => {
    for (const listener of entry.listeners) listener([{ kind: "error", message: error.message }]);
  });
  return entry;
}

ipcRenderer.on("project:changed", (_event, batch: ProjectChangeBatch) => {
  const entry = subscriptions.get(batch.root);
  if (!entry || entry.id !== batch.subscription || batch.sequence <= entry.sequence) return;
  const changes: ProjectChange[] = batch.sequence === entry.sequence + 1 ? batch.changes : [{ kind: "recover" }];
  entry.sequence = batch.sequence;
  for (const listener of entry.listeners) listener(changes);
});

let guard: Parameters<Desktop["guardResultWrite"]>[0] | undefined;

const desktop: Desktop = {
  watchWindowClose(flush) {
    const close = async () => {
      const saved = await flush().catch(() => false);
      ipcRenderer.send("workspace:closeReply", saved);
    };
    ipcRenderer.on("workspace:close", close);
    ipcRenderer.send("workspace:watchClose", true);
    return () => {
      ipcRenderer.removeListener("workspace:close", close);
      ipcRenderer.send("workspace:watchClose", false);
    };
  },
  parsing: <T,>(command: ParsingCommand) => ipcRenderer.invoke("parsing:command", command) as Promise<T>,
  guardResultWrite(check) {
    guard = check;
    return () => {
      if (guard === check) guard = undefined;
    };
  },
  agent: async <T,>(command: AgentCommand): Promise<T> => {
    if (command.type !== "decide" || !command.allow || !command.reservedPath)
      return ipcRenderer.invoke("agent:command", command);
    const check = guard;
    const { root, reservedPath } = command;
    if (!check?.(root, reservedPath, true))
      return ipcRenderer.invoke("agent:command", { ...command, reservedPath: undefined });
    try {
      return await ipcRenderer.invoke("agent:command", command);
    } finally {
      check(root, reservedPath, false);
    }
  },
  watchAgent: (listener) => {
    const changed = (_event: Electron.IpcRendererEvent, update: ChatUpdate) => listener(update);
    ipcRenderer.on("agent:changed", changed);
    return () => ipcRenderer.removeListener("agent:changed", changed);
  },
  query: (query) => ipcRenderer.invoke("project:query", query),
  invoke: <T,>(command: ProjectCommand) => ipcRenderer.invoke("project:command", command) as Promise<T>,
  watchProject(root, listener) {
    const entry = subscriptions.get(root) ?? subscribe(root);
    const notify = (changes: ProjectChange[]) => listener(changes);
    entry.listeners.add(notify);
    return () => {
      if (!entry.listeners.delete(notify) || entry.listeners.size) return;
      subscriptions.delete(root);
      void ipcRenderer.invoke("project:watch", null, entry.id).catch(() => {});
    };
  },
  openLink: (url) => ipcRenderer.invoke("project:openLink", url),
  choose: (kind) => ipcRenderer.invoke("project:choose", kind),
  openFile: (root, path) => ipcRenderer.invoke("project:openFile", root, path),
  watchPdfUploadConfirm: (listener, dismiss) => {
    const changed = (_event: Electron.IpcRendererEvent, confirmation: PdfUploadConfirmation) => listener(confirmation);
    ipcRenderer.on("pdf:uploadConfirm", changed);
    const dismissed = (_event: Electron.IpcRendererEvent, id: string) => dismiss(id);
    ipcRenderer.on("pdf:dismissUploadConfirm", dismissed);
    return () => {
      ipcRenderer.removeListener("pdf:uploadConfirm", changed);
      ipcRenderer.removeListener("pdf:dismissUploadConfirm", dismissed);
    };
  },
  replyPdfUploadConfirm: (reply: PdfUploadConfirmationReply) =>
    ipcRenderer.invoke("pdf:uploadConfirmReply", reply) as Promise<void>,
};
contextBridge.exposeInMainWorld("desktop", desktop);
