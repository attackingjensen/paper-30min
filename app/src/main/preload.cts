import { contextBridge, ipcRenderer } from "electron";
import type {
  AgentCommand,
  ChatSession,
  ProjectCommand,
  Desktop,
  PdfUploadConfirmation,
  PdfUploadConfirmationReply,
} from "../shared/contracts.js";
import type { ParsingCommand } from "../shared/parsing.js";

const desktop: Desktop = {
  parsing: <T,>(command: ParsingCommand) => ipcRenderer.invoke("parsing:command", command) as Promise<T>,
  agent: <T,>(command: AgentCommand) => ipcRenderer.invoke("agent:command", command) as Promise<T>,
  watchAgent: (listener) => {
    const changed = (_event: Electron.IpcRendererEvent, state: ChatSession) => listener(state);
    ipcRenderer.on("agent:changed", changed);
    return () => ipcRenderer.removeListener("agent:changed", changed);
  },
  query: (query) => ipcRenderer.invoke("project:query", query),
  invoke: <T,>(command: ProjectCommand) => ipcRenderer.invoke("project:command", command) as Promise<T>,
  watchProject: (root, listener) => {
    const changed = (_event: Electron.IpcRendererEvent, changedRoot: string, error?: string) => {
      if (changedRoot === root) listener(error);
    };
    ipcRenderer.on("project:changed", changed);
    void ipcRenderer.invoke("project:watch", root).catch((error) => listener(error.message));
    return () => {
      ipcRenderer.removeListener("project:changed", changed);
      void ipcRenderer.invoke("project:watch", null).catch(() => {});
    };
  },
  watchTranslation: (root, listener) => {
    const changed = (_event: Electron.IpcRendererEvent, changedRoot: string, language: "zh" | "en") => {
      if (changedRoot === root) listener(language);
    };
    ipcRenderer.on("translation:changed", changed);
    return () => ipcRenderer.removeListener("translation:changed", changed);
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
