import type { AgentAction, AgentIntent } from "../shared/contracts.js";
import type { ChatSelection } from "../shared/chat-selection.js";
import type { SourceReadTask } from "./source-task.js";

export interface AgentTurn {
  intent?: AgentIntent;
  source?: SourceReadTask;
  selections: readonly ChatSelection[];
  approve(action: AgentAction, signal?: AbortSignal): Promise<void>;
}

export type CurrentAgentTurn = () => AgentTurn | undefined;

export function requireTurn(current: CurrentAgentTurn) {
  const turn = current();
  if (!turn) throw new Error("本轮没有可用的用户请求，请重新发送。");
  return turn;
}
