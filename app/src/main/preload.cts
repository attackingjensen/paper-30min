import { contextBridge, ipcRenderer } from "electron";
import type { Desktop } from "../shared/contracts.js";
const desktop: Desktop = {
  parsing: (command) => ipcRenderer.invoke("parsing:command", command),
  agent: (command) => ipcRenderer.invoke("agent:command", command),
  query: (query) => ipcRenderer.invoke("project:query", query),
  invoke: (command) => ipcRenderer.invoke("project:command", command),
  choose: (kind) => ipcRenderer.invoke("project:choose", kind),
  openLink: (url) => ipcRenderer.invoke("project:openLink", url),
};
contextBridge.exposeInMainWorld("desktop", desktop);
