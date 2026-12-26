import type { CorrectionPreview, DocumentCorrection } from "../../shared/document/correction.js";

export interface CorrectionAtomEditorDraft {
  atomId: string;
  text: string;
  value: string;
  format: "latex" | "mathml" | "text";
}

export interface CorrectionDraft {
  baseRevision: string;
  text: string;
  operations: DocumentCorrection[];
  atomEditor: CorrectionAtomEditorDraft | null;
  preview: (Omit<CorrectionPreview, "document"> & { edits: DocumentCorrection[]; revisedText: string | null }) | null;
}

export class CorrectionDrafts {
  private readonly drafts = new Map<string, CorrectionDraft>();
  private readonly listeners = new Set<() => void>();
  private active: string | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  selectedUnit = () => this.active;
  get(unit: string) {
    return this.drafts.get(unit);
  }
  get size() {
    return this.drafts.size;
  }
  targets() {
    return this.drafts.keys();
  }
  select(unit: string | null) {
    this.active = unit;
    for (const listener of this.listeners) listener();
  }
  save(unit: string, draft: CorrectionDraft) {
    this.drafts.set(unit, draft);
    for (const listener of this.listeners) listener();
  }
  discard(unit: string) {
    this.drafts.delete(unit);
    if (this.active === unit) this.select(null);
  }
}
