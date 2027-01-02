import type { AgentCommand, Command } from "../shared/contracts.js";
import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell, utilityProcess } from "electron";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AgentSettingsStore } from "./agent-settings.js";
import { ParsingSettingsStore } from "./parsing-settings.js";
import type { ParsingCommand } from "../shared/parsing.js";
const here = path.dirname(fileURLToPath(import.meta.url));
protocol.registerSchemesAsPrivileged([
  {
    scheme: "paper30min",
    privileges: { standard: true, secure: true, supportFetchAPI: true },
  },
]);
const profile = process.env.PAPER30MIN_PROFILE;
if (profile) app.setPath("userData", path.resolve(profile));
// utility process 继承主进程环境；打包状态由主进程覆盖，不能由外部变量伪造。
process.env.PAPER30MIN_APP_IS_PACKAGED = app.isPackaged ? "1" : "0";
let window: BrowserWindow;
let worker: Electron.UtilityProcess;
let workerExited = false;
let nextId = 0;
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
function request(command: Command | { type: "agent"; command: AgentCommand } | null): Promise<unknown> {
  return new Promise((resolve, reject) => {
    if (workerExited || !worker?.pid) {
      reject(new Error("工程进程不可用，请重启应用。"));
      return;
    }
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    worker.postMessage(command ? { id, command } : { id, shutdown: true });
  });
}

async function start() {
  await app.whenReady();
  protocol.handle("paper30min", async (incoming) => {
    const url = new URL(incoming.url);
    const base = path.resolve(here, "../renderer");
    const file = path.resolve(base, "." + decodeURIComponent(url.pathname));
    if (url.hostname !== "app" || !file.startsWith(base + path.sep)) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(file).href);
  });
  Menu.setApplicationMenu(null);
  const agentSettings = new AgentSettingsStore(path.join(app.getPath("userData"), "agent-settings.json"));
  const parsingSettings = new ParsingSettingsStore(path.join(app.getPath("userData"), "parsing-settings.json"));
  let parsingSettingsWrite: Promise<unknown> = Promise.resolve();
  let settingsWrite: Promise<unknown> = Promise.resolve();
  worker = utilityProcess.fork(path.join(here, "worker.js"), [path.join(app.getPath("userData"), "preferences.json")], {
    serviceName: "Paper30Min Project",
  });
  const ready = new Promise<void>((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error("工程进程启动超时。")), 10000);
    worker.once("exit", () => {
      clearTimeout(deadline);
      reject(new Error("工程进程启动失败。"));
    });
    worker.on("message", (message) => {
      if (message.ready) {
        clearTimeout(deadline);
        resolve();
      }
    });
  });
  worker.on("message", (message) => {
    if (message.ready) return;
    const p = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) p?.reject(new Error(message.error));
    else p?.resolve(message.value);
  });
  worker.on("exit", () => {
    workerExited = true;
    for (const p of pending.values()) p.reject(new Error("工程进程已退出，请重启应用。"));
    pending.clear();
  });

  let shuttingDown = false;
  const trusted = (event: Electron.IpcMainInvokeEvent) => {
    if (shuttingDown) throw new Error("应用正在退出。");
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame)
      throw new Error("无效的窗口请求。");
  };
  ipcMain.handle("project:openLink", async (event, url: string) => {
    trusted(event);
    if (!/^https?:\/\//i.test(url)) throw new Error("仅支持打开 HTTP/HTTPS 链接。");
    await shell.openExternal(url);
  });
  ipcMain.handle("project:query", (event, query: Command) => {
    trusted(event);
    if (query.type !== "preferences") throw new Error("查询不能执行工程命令。");
    return request(query);
  });
  async function choose(kind: string) {
    if (kind !== "folder") throw new Error("无效的选择类型。");
    const result = await dialog.showOpenDialog(window, {
      properties: ["openDirectory"],
    });
    return result.canceled ? null : result.filePaths[0];
  }
  ipcMain.handle("project:command", async (event, command: Command) => {
    trusted(event);
    if (command.type === "preferences") throw new Error("请使用工程查询通道。");
    return request(command);
  });
  ipcMain.handle("parsing:command", async (event, command: ParsingCommand) => {
    trusted(event);
    if (command.type === "saveSettings") {
      const result = parsingSettingsWrite.then(() =>
        parsingSettings.save(command.settings, command.apiKey, command.clearKey),
      );
      parsingSettingsWrite = result.catch(() => undefined);
      return result;
    }
    await parsingSettingsWrite;
    if (command.type === "settings") return parsingSettings.publicSettings();
    throw new Error("无效解析命令。");
  });
  ipcMain.handle("agent:command", async (event, command: AgentCommand) => {
    trusted(event);
    if (command.type === "saveSettings") {
      const result = settingsWrite.then(() =>
        agentSettings.save(
          command.settings,
          command.apiKeys ?? (command.apiKey ? { default: command.apiKey } : {}),
          command.clearKeyIds ?? (command.clearKey ? ["default"] : []),
          command.exaApiKey,
          command.clearExaKey,
        ),
      );
      settingsWrite = result.catch(() => undefined);
      return result;
    }
    if (command.type === "selectModel") {
      const result = settingsWrite.then(() => agentSettings.select(command.modelId, command.thinking));
      settingsWrite = result.catch(() => undefined);
      return result;
    }
    if (command.type === "settings") {
      await settingsWrite;
      return agentSettings.publicSettings();
    }
    return request({ type: "agent", command });
  });
  ipcMain.handle("project:choose", (event, kind: string) => {
    trusted(event);
    return choose(kind);
  });
  function createWindow() {
    const hidden = process.env.PAPER30MIN_TEST_WINDOW === "hidden";
    window = new BrowserWindow({
      title: "Paper30Min",
      show: !hidden,
      skipTaskbar: hidden,
      width: 1440,
      height: 960,
      minWidth: 560,
      minHeight: 500,
      backgroundColor: "#f0f0f2",
      webPreferences: {
        backgroundThrottling: !hidden,
        offscreen: hidden,
        preload: path.join(here, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    window.webContents.on("will-prevent-unload", (event) => {
      const choice = dialog.showMessageBoxSync(window, {
        type: "warning",
        message: "有未保存的文档，确定放弃编辑并关闭吗？",
        buttons: ["继续编辑", "放弃并关闭"],
        defaultId: 0,
        cancelId: 0,
      });
      if (choice === 1) event.preventDefault();
    });
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    const appUrl = process.env.PAPER30MIN_DEV_URL ?? "paper30min://app/index.html";
    window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    window.webContents.session.setPermissionCheckHandler(() => false);
    void window.loadURL(appUrl);
  }
  await ready;
  createWindow();
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("will-quit", (event) => {
    event.preventDefault();
    if (shuttingDown) return;
    shuttingDown = true;
    // shutdown 请求落定（worker 回 id 应答）后仍等 worker 真实退出：
    // 应答先于进程结束，立即 app.exit 会抽掉正在收尾的进程。2s 是兜底强杀。
    const deadline = setTimeout(() => {
      if (!workerExited) worker.kill();
      app.exit(0);
    }, 2000);
    const exited = new Promise<void>((resolve) => {
      if (workerExited) resolve();
      else worker.once("exit", () => resolve());
    });
    void Promise.allSettled([request(null), settingsWrite, parsingSettingsWrite, exited]).finally(() => {
      clearTimeout(deadline);
      if (!workerExited) worker.kill();
      app.exit(0);
    });
  });
}

void start().catch((error) => {
  console.error(error);
  app.quit();
});
