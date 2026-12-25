import type { ChatSession, ChatUpdate } from "./contracts.js";

export function mergeChatUpdate(previous: ChatSession | undefined, update: ChatUpdate): ChatSession | undefined {
  if (previous && (previous.root !== update.root || previous.id !== update.id || previous.revision >= update.revision))
    return previous;
  if ("messages" in update) return update;
  if (!previous || previous.revision < update.baseRevision) return undefined;
  const messages = previous.messages.slice();
  if (messages.at(-1)?.id === "streaming") messages.pop();
  messages.push(update.message);
  return { ...previous, revision: update.revision, messages };
}
