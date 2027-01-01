import type { AgentAction, AgentIntent } from "../shared/contracts.js";
import type { ChatSelection } from "../shared/chat-selection.js";
import type { SourceReadTask } from "./source-task.js";

export interface AgentTurn {
  intent?: AgentIntent;
  source?: SourceReadTask;
  baseline?: string | null;
  closed?: boolean;
  reads?: Map<string, import("./project-service.js").AgentFile>;
  selections: readonly ChatSelection[];
  approve(action: AgentAction, signal?: AbortSignal): Promise<void>;
}

export type CurrentAgentTurn = () => AgentTurn | undefined;

export class ActionRejected extends Error {
  constructor() {
    super("读者已拒绝本次操作。");
  }
}

export function actionFailure(error: unknown, signal?: AbortSignal) {
  const aborted =
    !(error instanceof ActionRejected) &&
    (signal?.aborted === true || (error instanceof Error && error.name === "AbortError"));
  const reason = aborted ? "任务已停止。" : error instanceof Error ? error.message : String(error);
  return { aborted, reason };
}

export function requireTurn(current: CurrentAgentTurn) {
  const turn = current();
  if (!turn) throw new Error("本轮没有可用的用户请求，请重新发送。");
  return turn;
}
