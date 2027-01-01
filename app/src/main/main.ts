import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell, utilityProcess } from "electron";
import path from "node:path";
import { watchProject } from "./project-watcher.js";
import { fileURLToPath, pathToFileURL } from "node:url";
import type {
  AgentCommand,
  ChatSession,
  ChatUpdate,
  Command,
  PdfImportMachineConfig,
  PdfUploadConfirmationReply,
  ProjectChangeBatch,
  ProjectHead,
  ProjectAsset,
} from "../shared/contracts.js";
import { isProjectQuery } from "../shared/contracts.js";
import { mergeChatUpdate } from "../shared/chat-updates.js";
import { AgentSettingsStore } from "./agent-settings.js";
import { ParsingSettingsStore } from "./parsing-settings.js";
import type { ParsingCommand } from "../shared/parsing.js";
import { withArxivFixtureEndpoint } from "./arxiv/fixture-command.js";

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
    if (url.hostname === "project") {
      try {
        const asset = (await request({
          type: "readAsset",
          root: url.searchParams.get("root") ?? "",
          path: url.searchParams.get("path") ?? "",
        })) as ProjectAsset;
        return new Response(new Uint8Array(asset.bytes).buffer, {
          headers: {
            "Content-Type": asset.mime,
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
            "Cache-Control": "no-store",
          },
        });
      } catch {
        return new Response("Image unavailable", { status: 404 });
      }
    }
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
  const running = new Map<string, ChatSession>();
  const subscriptions = new Map<string, ReturnType<typeof watchProject>>();
  worker = utilityProcess.fork(path.join(here, "worker.js"), [path.join(app.getPath("userData"), "preferences.json")], {
    serviceName: "Paper30Min Project",
  });
  /** 未决上传确认：confirmationId → 请求。renderer 重载／窗口关闭时按拒绝应答
   * 全部未决项，避免 worker 等待确认永久挂起。 */
  const pendingUploadConfirms = new Map<string, { operationId: string }>();
  const dismissUploadConfirm = (confirmationId: string) => {
    if (pendingUploadConfirms.delete(confirmationId) && window && !window.isDestroyed())
      window.webContents.send("pdf:dismissUploadConfirm", confirmationId);
  };
  const rejectUploadConfirm = (confirmationId: string) => {
    const entry = pendingUploadConfirms.get(confirmationId);
    if (!entry) return;
    pendingUploadConfirms.delete(confirmationId);
    worker.postMessage({
      pdfUploadConfirmReply: {
        operationId: entry.operationId,
        confirmationId,
        confirmed: false,
      },
    });
  };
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
  worker.on("message", async (message) => {
    if (message.ready) return;
    if (message.taskConfig) {
      const { id, taskConfig } = message;
      try {
        if (taskConfig === "model") {
          await settingsWrite;
          const model = await agentSettings.read();
          if (!workerExited) worker.postMessage({ id, settings: { model } });
        } else {
          await parsingSettingsWrite;
          const config = await parsingSettings.read();
          const { proxy, proxyUrl } = await agentSettings.read();
          const pdf: PdfImportMachineConfig = {
            endpoint: config.endpoint,
            model: "PaddleOCR-VL-1.6",
            apiKey: config.apiKey,
            ...(proxy === "custom" ? { proxy, proxyUrl } : { proxy }),
          };
          if (!workerExited) worker.postMessage({ id, settings: { pdf } });
        }
      } catch (error) {
        if (!workerExited) worker.postMessage({ id, settings: { error: (error as Error).message } });
      }
      return;
    }
    if (message.agentState) {
      const update: ChatUpdate = message.agentState;
      const key = update.root + "\0" + update.id;
      const state = mergeChatUpdate(running.get(key), update);
      if (state?.busy) running.set(key, state);
      else if (state) running.delete(key);
      if (window && !window.isDestroyed()) window.webContents.send("agent:changed", update);
      return;
    }
    if (message.translationChanged) {
      const { root, revisionId, language, indexDigest } = message.translationChanged;
      for (const subscription of subscriptions.values())
        subscription.committed(root, { kind: "translation", revisionId, language }, indexDigest);
      return;
    }
    if (message.dismissUploadConfirm) {
      dismissUploadConfirm(message.dismissUploadConfirm);
      return;
    }
    if (message.pdfUploadConfirm) {
      const confirmation = message.pdfUploadConfirm as {
        operationId: string;
        confirmationId: string;
      };
      pendingUploadConfirms.set(confirmation.confirmationId, {
        operationId: confirmation.operationId,
      });
      if (window && !window.isDestroyed()) window.webContents.send("pdf:uploadConfirm", message.pdfUploadConfirm);
      else rejectUploadConfirm(confirmation.confirmationId);
      return;
    }
    const p = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) p?.reject(new Error(message.error));
    else p?.resolve(message.value);
  });
  worker.on("exit", () => {
    workerExited = true;
    for (const id of pendingUploadConfirms.keys()) dismissUploadConfirm(id);
    for (const state of running.values()) {
      if (window && !window.isDestroyed())
        window.webContents.send("agent:changed", {
          ...state,
          busy: false,
          stopping: false,
          queued: [],
          revision: state.revision + 1,
          error: "工程进程已退出，请重启应用后继续会话。",
        });
    }
    running.clear();
    for (const p of pending.values()) p.reject(new Error("工程进程已退出，请重启应用。"));
    pending.clear();
  });

  let shuttingDown = false;
  const trusted = (event: Electron.IpcMainInvokeEvent) => {
    if (shuttingDown) throw new Error("应用正在退出。");
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame)
      throw new Error("无效的窗口请求。");
  };
  const stopWatching = () => {
    for (const subscription of subscriptions.values()) subscription.close();
    subscriptions.clear();
  };
  ipcMain.handle("project:watch", (event, root: string | null, subscription: string) => {
    trusted(event);
    if (typeof subscription !== "string" || !subscription) throw new Error("缺少工程订阅标识。");
    subscriptions.get(subscription)?.close();
    subscriptions.delete(subscription);
    if (root === null) return;
    if (typeof root !== "string" || !path.isAbsolute(root)) throw new Error("需要完整工程路径。");
    let sequence = 0;
    const watcher = watchProject(
      () => request({ type: "projectHead", root }) as Promise<ProjectHead>,
      (changes) => {
        const batch: ProjectChangeBatch = { root, subscription, sequence: ++sequence, changes };
        if (!window.isDestroyed()) window.webContents.send("project:changed", batch);
      },
    );
    subscriptions.set(subscription, watcher);
  });
  ipcMain.handle("project:openLink", async (event, url: string) => {
    trusted(event);
    if (!/^https?:\/\//i.test(url)) throw new Error("仅支持打开 HTTP/HTTPS 链接。");
    await shell.openExternal(url);
  });
  ipcMain.handle("project:query", (event, query: Command) => {
    trusted(event);
    if (!isProjectQuery(query)) throw new Error("查询不能执行工程命令。");
    return request(query);
  });
  async function choose(kind: string) {
    if (!["folder", "pdf"].includes(kind)) throw new Error("无效的选择类型。");
    const result = await dialog.showOpenDialog(window, {
      properties: kind === "folder" ? ["openDirectory"] : ["openFile"],
      filters: kind === "pdf" ? [{ name: "PDF", extensions: ["pdf"] }] : undefined,
    });
    return result.canceled ? null : result.filePaths[0];
  }
  ipcMain.handle("project:command", async (event, command: Command) => {
    trusted(event);
    if (isProjectQuery(command)) throw new Error("请使用工程查询通道。");
    if (command.type === "corePdfReference" && command.choice?.kind === "local") {
      const source = await choose("pdf");
      if (!source) return null;
      command = { ...command, choice: { kind: "local", source } };
    }
    command = withArxivFixtureEndpoint(command, {
      baseUrl: process.env.PAPER30MIN_ARXIV_BASE_URL,
      testWindow: process.env.PAPER30MIN_TEST_WINDOW,
      isPackaged: app.isPackaged,
    });
    return request(command);
  });
  ipcMain.handle("pdf:uploadConfirmReply", (event, reply: PdfUploadConfirmationReply) => {
    trusted(event);
    // 应答须同时匹配未决确认的 confirmationId 与 operationId；错配不得
    // 消费表项（否则正确应答随后被当迟到丢弃，操作挂到超时）。
    const entry = pendingUploadConfirms.get(reply.confirmationId);
    if (!entry) return;
    if (entry.operationId !== reply.operationId) {
      worker.postMessage({
        pdfUploadConfirmReply: { ...reply, confirmed: false },
      });
      return;
    }
    pendingUploadConfirms.delete(reply.confirmationId);
    worker.postMessage({ pdfUploadConfirmReply: reply });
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
  ipcMain.handle("project:openFile", async (event, root: string, relative: string) => {
    trusted(event);
    const file = (await request({
      type: "resolveFile",
      root,
      path: relative,
    })) as string;
    if (/\.(exe|com|bat|cmd|ps1|msi|vbs|js|lnk|url|scr)$/i.test(file)) {
      const choice = await dialog.showMessageBox(window, {
        type: "warning",
        message: "此文件可能执行程序，是否继续打开？",
        detail: file,
        buttons: ["取消", "打开"],
        defaultId: 0,
        cancelId: 0,
      });
      if (choice.response !== 1) return;
    }
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
  });

  let watchClose = false;
  let closing = false;
  ipcMain.on("workspace:watchClose", (event, enabled) => {
    if (event.senderFrame !== window.webContents.mainFrame) return;
    watchClose = enabled === true;
  });
  ipcMain.on("workspace:closeReply", (event, saved) => {
    if (!closing || event.senderFrame !== window.webContents.mainFrame) return;
    closing = false;
    if (saved !== true) return;
    watchClose = false;
    window.close();
    watchClose = true;
  });
  function createWindow() {
    watchClose = closing = false;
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
    window.on("close", (event) => {
      if (!watchClose || window.webContents.isCrashed()) return;
      event.preventDefault();
      if (closing) return;
      closing = true;
      window.webContents.send("workspace:close");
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
    // renderer 重载或窗口关闭都会丢失未应答的确认对话框：按拒绝应答，操作不挂起。
    window.webContents.on("did-start-navigation", (_event, _url, inPlace, isMainFrame) => {
      if (!isMainFrame) return;
      if (!inPlace) {
        watchClose = closing = false;
        stopWatching();
      }
      for (const confirmationId of Array.from(pendingUploadConfirms.keys())) rejectUploadConfirm(confirmationId);
    });
    window.on("closed", () => {
      stopWatching();
      for (const confirmationId of Array.from(pendingUploadConfirms.keys())) rejectUploadConfirm(confirmationId);
    });
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    const devUrl = process.env.PAPER30MIN_DEV_URL;
    const appUrl = devUrl ?? "paper30min://app/index.html";
    // The native Viewer copies selections through the browser clipboard API.
    const canWriteClipboard = (contents: Electron.WebContents | null, permission: string, url: string) =>
      contents === window.webContents && permission === "clipboard-sanitized-write" && url === appUrl;
    window.webContents.session.setPermissionRequestHandler((contents, permission, callback, details) =>
      callback(canWriteClipboard(contents, permission, details.requestingUrl)),
    );
    window.webContents.session.setPermissionCheckHandler((contents, permission, _origin, details) =>
      canWriteClipboard(contents, permission, details.requestingUrl ?? ""),
    );
    if (devUrl) void window.loadURL(devUrl);
    else void window.loadURL("paper30min://app/index.html");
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
