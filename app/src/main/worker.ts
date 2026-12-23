import { ProjectService } from "./project-service.js";
import { dispatchCoreCommand, isCoreCommand } from "./core-commands.js";
import { AgentService } from "./agent-service.js";
import type { ModelConfig } from "./agent-settings.js";
import type {
  AgentCommand,
  Command,
  CoreCommand,
  PdfImportMachineConfig,
  TaskCommand,
  PdfUploadConfirmationReply,
} from "../shared/contracts.js";
import { defaultAgentSettings } from "../shared/contracts.js";
import type { BaiduUploadConfirmationRequest } from "../shared/parsing.js";
import { Agent, EnvHttpProxyAgent, ProxyAgent, type Dispatcher } from "undici";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { ProductSkills } from "./product-skills.js";
import { tasks, isTask, type TaskContext } from "./task-registry.js";

const port = process.parentPort!;
type Settings = { model: ModelConfig } | { pdf: PdfImportMachineConfig } | { error: string };
const settingsRequests = new Map<number, (settings: Settings) => void>();

async function settingsFor(id: number, taskConfig: "model" | "pdf") {
  const { promise, resolve } = Promise.withResolvers<Settings>();
  settingsRequests.set(id, resolve);
  port.postMessage({ id, taskConfig });
  const settings = await promise.finally(() => settingsRequests.delete(id));
  if ("error" in settings) throw new Error(settings.error);
  return settings;
}

async function modelFor(id: number) {
  const settings = await settingsFor(id, "model");
  if (!("model" in settings)) throw new Error("缺少模型配置。");
  return settings.model;
}

/** 上传确认往返：confirmationId → resolver；应答须同时匹配 operationId 与 confirmationId，
 * 只有 confirmed === true 才发起上传；未应答前不发起 POST。 */
const pdfConfirmations = new Map<string, { operationId: string; resolve: (confirmed: boolean) => void }>();

function requestUploadConfirmation(
  operationId: string,
  request: BaiduUploadConfirmationRequest,
  signal: AbortSignal,
): Promise<boolean> {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  // 等待确认期间取消／退出立即按拒绝落定，不让操作永久挂起。
  if (signal.aborted) {
    resolve(false);
    return promise;
  }
  const confirmationId = randomUUID();
  const settle = (confirmed: boolean) => {
    signal.removeEventListener("abort", abort);
    pdfConfirmations.delete(confirmationId);
    resolve(confirmed);
  };
  const abort = () => {
    port.postMessage({ dismissUploadConfirm: confirmationId });
    settle(false);
  };
  signal.addEventListener("abort", abort, { once: true });
  pdfConfirmations.set(confirmationId, { operationId, resolve: settle });
  port.postMessage({ pdfUploadConfirm: { operationId, confirmationId, request } });
  return promise;
}

function pdfDispatcher(config: PdfImportMachineConfig): Dispatcher {
  if (config.proxy === "custom") return new ProxyAgent(config.proxyUrl);
  if (config.proxy === "environment") return new EnvHttpProxyAgent();
  return new Agent();
}

async function executeTask(id: number, command: TaskCommand, task: TaskContext) {
  const { signal, phase } = task;
  if ("root" in command) task.bindRoot(command.root);
  switch (command.type) {
    case "coreTranslationStart":
    case "coreTranslationFillGaps":
    case "coreTranslationUpdateStale":
    case "coreTranslationRetranslate": {
      const config = await modelFor(id);
      return dispatchCoreCommand(
        command,
        undefined,
        {
          config,
          onCommitted: () =>
            port.postMessage({ translationCommitted: { root: command.root, language: command.language } }),
        },
        task,
      );
    }
    case "corePdfImport":
    case "corePdfResume":
    case "corePdfReparse":
    case "corePdfResumeReparse":
    case "coreArxivPdfFallbackImport": {
      const settings = await settingsFor(id, "pdf");
      if (!("pdf" in settings)) throw new Error("缺少解析配置。");
      if (signal.aborted) return { outcome: "cancelled" };
      const config = settings.pdf;
      const network = pdfDispatcher(config);
      try {
        phase(command.type === "corePdfResume" || command.type === "corePdfResumeReparse" ? "recovering" : "running");
        return await dispatchCoreCommand(
          command,
          {
            config: { endpoint: config.endpoint, model: config.model, apiKey: config.apiKey, dispatcher: network },
            confirmUpload: async (request) => {
              phase("confirming");
              const confirmed = await requestUploadConfirmation(command.operationId, request, signal);
              if (confirmed) phase("running");
              return confirmed;
            },
            signal,
          },
          undefined,
          task,
        );
      } finally {
        await network.destroy();
      }
    }
    default:
      signal.throwIfAborted();
      phase(
        command.type === "corePdfPublishCandidate" || command.type === "coreArxivPublishCandidate"
          ? "committing"
          : command.type === "coreArxivResume"
            ? "recovering"
            : "running",
      );
      return dispatchCoreCommand(command, undefined, undefined, task);
  }
}

const service = new ProjectService(process.argv[2]);
let shuttingDown = false;
const agent = new AgentService(
  (state) => port.postMessage({ agentState: state }),
  service,
  new ProductSkills(path.join(path.dirname(process.argv[2]), "product-skills")),
);

function runCore<T extends CoreCommand>(command: T, operation: (admitted: T) => Promise<unknown>) {
  return service.runCore(command, async (admitted) => {
    if (shuttingDown) throw new Error("工程服务正在关闭。");
    return operation(admitted);
  });
}

port.on(
  "message",
  async ({
    data,
  }: {
    data: {
      id: number;
      command?: Command | { type: "agent"; command: AgentCommand };
      settings?: Settings;
      shutdown?: boolean;
      pdfUploadConfirmReply?: PdfUploadConfirmationReply;
      error?: string;
    };
  }) => {
    if (data.settings) {
      settingsRequests.get(data.id)?.(data.settings);
      return;
    }
    if (data.pdfUploadConfirmReply !== undefined) {
      const reply = data.pdfUploadConfirmReply;
      const entry = pdfConfirmations.get(reply.confirmationId);
      // 只有 operationId + confirmationId 双匹配的显式 true 才确认；
      // 其余（truthy 非布尔、错误 id、重复／迟到应答）一律按拒绝或忽略。
      if (entry && entry.operationId === reply.operationId) entry.resolve(reply.confirmed === true);
      return;
    }
    try {
      const command = data.command;
      let value: unknown;
      if (data.shutdown) {
        shuttingDown = true;
        service.cancelCreations();
        // 先以拒绝解决全部未决确认并中止全部操作，等待落定后再关服务，
        // 保证退出时任务现场完整、无新增 POST。
        for (const entry of Array.from(pdfConfirmations.values())) entry.resolve(false);
        await Promise.all([tasks.shutdown(), agent.close()]);
        await service.close();
        // 落定应答发出后主动退出：主进程等 exit 事件再 app.exit，
        // 不再依赖恒等 2s 强杀收尾中的进程。
        port.postMessage({ id: data.id, value: null });
        process.exit(0);
      }
      if (shuttingDown) throw new Error("工程服务正在关闭。");
      if (command?.type === "agent") {
        if (
          command.command.type === "settings" ||
          command.command.type === "saveSettings" ||
          command.command.type === "selectModel"
        )
          throw new Error("无效的模型命令。");
        value = await agent.dispatch(
          command.command,
          command.command.type === "send"
            ? () => modelFor(data.id)
            : { ...defaultAgentSettings, keys: {}, unreadableKeys: [] },
        );
      } else if (command?.type === "closeProject") {
        value = await service.drainProject(command.root, (root) => tasks.stopProject(root));
      } else if (command?.type === "move") {
        value = await agent.withFileMove(command.root, () => service.dispatch(command));
      } else if (command && isCoreCommand(command)) {
        if (isTask(command))
          value = await tasks.run(command, (task) => runCore(command, (inner) => executeTask(data.id, inner, task)));
        else if (
          command.type === "coreTasks" ||
          command.type === "coreTranslationStop" ||
          command.type === "coreTaskStatus" ||
          command.type === "coreTaskCancel" ||
          command.type === "coreArxivCancel"
        )
          value = await dispatchCoreCommand(command);
        else value = await runCore(command, (inner) => dispatchCoreCommand(inner));
      } else value = await service.dispatch(command!);
      port.postMessage({
        id: data.id,
        value,
      });
    } catch (error) {
      port.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) });
    }
  },
);
port.postMessage({ ready: true });
