import type { AgentIntent } from "../shared/contracts";
import type { ChatAttachment } from "../shared/chat-input";
import type { ChatSelection, SelectionQuestion } from "../shared/chat-selection";

export interface SelectionRange {
  from: number;
  to: number;
  reference: ChatSelection;
}

interface Composer {
  intent?: AgentIntent;
  active: string;
  text: string;
  attachments: ChatAttachment[];
  selections: SelectionRange[];
}

function emptyDraft(active: string): Composer {
  return { active, text: "", attachments: [], selections: [] };
}

export class SessionDrafts {
  private readonly drafts = new Map<string, Composer>();
  private readonly listeners = new Set<() => void>();
  private readonly consumed = new WeakSet<SelectionQuestion>();
  private current = emptyDraft("");

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = () => this.current;

  private show(view: Composer) {
    this.current = view;
    for (const listener of this.listeners) listener();
  }

  select(active: string) {
    this.save({ ...(this.drafts.get(active) ?? emptyDraft(active)), intent: undefined });
  }

  detached(sessions: readonly { id: string }[]) {
    return Array.from(this.drafts.keys()).filter((id) => !sessions.some((session) => session.id === id));
  }

  private save(view: Composer) {
    if (view.text || view.attachments.length) this.drafts.set(view.active, view);
    else this.drafts.delete(view.active);
    this.show(view);
  }

  edit(
    change: Partial<Pick<Composer, "text" | "attachments" | "intent">>,
    replaced?: Pick<SelectionRange, "from" | "to">,
  ) {
    const view = { ...this.current, ...change };
    const { text, selections } = this.current;
    if (selections.length && view.text !== text) {
      const delta = view.text.length - text.length;
      let start = replaced?.from ?? 0;
      let end = replaced?.to ?? text.length;
      if (!replaced) {
        while (start < end && text[start] === view.text[start]) start++;
        while (end > start && end + delta > start && text[end - 1] === view.text[end + delta - 1]) end--;
      }
      view.selections = selections.flatMap((selection) => {
        const { from, to } = selection;
        if (to <= start) return [selection];
        if (from >= end) return [{ ...selection, from: from + delta, to: to + delta }];
        return [];
      });
    }
    if (view.selections.length !== selections.length) view.intent = undefined;
    this.save(view);
  }

  ask(action: SelectionQuestion) {
    if (this.consumed.has(action)) return;
    this.consumed.add(action);
    const { text, selections } = this.current;
    const next = text ? text + "\n" + action.text : action.text;
    this.save({
      ...this.current,
      text: next,
      intent: undefined,
      selections: [...selections, { from: text.length, to: next.length, reference: action.reference }],
    });
  }

  removeSelection(selection: SelectionRange) {
    const { text, selections } = this.current;
    if (!selections.includes(selection)) return;
    const { from, to } = selection;
    this.edit({ text: text.slice(0, from) + text.slice(to) }, selection);
  }

  bind(session: string, submitted: Composer) {
    const pending = this.drafts.get(submitted.active);
    if (!pending) return;
    this.drafts.delete(submitted.active);
    const view = { ...pending, active: session };
    this.drafts.set(session, view);
    if (this.current === pending) this.show(view);
    if (pending === submitted) return view;
  }

  sent(submitted: Composer) {
    const current = this.drafts.get(submitted.active);
    if (current !== submitted) {
      if (current && submitted.intent && current.intent === submitted.intent) {
        const next = { ...current, intent: undefined };
        this.drafts.set(current.active, next);
        if (this.current === current) this.show(next);
      }
      return;
    }
    this.drafts.delete(submitted.active);
    if (this.current === submitted) this.show(emptyDraft(submitted.active));
  }
}
