import type { ReaderSelection } from "./reader/reader-selection.js";

export interface ChatSelection {
  projectId: string;
  paperId: string;
  selection: ReaderSelection;
  excerpt: string;
  blockTranslation?: { language: "en" | "zh"; translationRevision: string };
}

export interface SelectionQuestion {
  text: string;
  reference: ChatSelection;
}
