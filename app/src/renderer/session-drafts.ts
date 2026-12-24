import type { ChatAttachment } from "../shared/chat-input";

interface Composer {
  active: string;
  text: string;
  attachments: ChatAttachment[];
}

export class SessionDrafts {
  private readonly drafts = new Map<string, Composer>();
  private readonly listeners = new Set<() => void>();
  private readonly consumed = new WeakSet<{ text: string }>();
  private current: Composer = { active: "", text: "", attachments: [] };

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
    this.show(this.drafts.get(active) ?? { active, text: "", attachments: [] });
  }

  detached(sessions: readonly { id: string }[]) {
    return Array.from(this.drafts.keys()).filter((id) => !sessions.some((session) => session.id === id));
  }

  edit(change: Partial<Pick<Composer, "text" | "attachments">>) {
    const view = { ...this.current, ...change };
    if (view.text || view.attachments.length) this.drafts.set(view.active, view);
    else this.drafts.delete(view.active);
    this.show(view);
  }

  ask(action: { text: string }) {
    if (this.consumed.has(action)) return;
    this.consumed.add(action);
    const { text } = this.current;
    this.edit({ text: text ? text + "\n" + action.text : action.text });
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
    if (this.drafts.get(submitted.active) !== submitted) return;
    this.drafts.delete(submitted.active);
    if (this.current === submitted) this.select(submitted.active);
  }
}
