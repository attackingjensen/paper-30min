import type { DocumentAnchor } from "./document/anchor.js";
import type { ReaderSelection } from "./reader/reader-selection.js";

export interface ResultLocation {
  url: string;
  offset: number;
  line: number;
  column: number;
  block: string;
  evidence: {
    sourceHash: string;
    blockHash: string;
    linkHash: string;
    blockOffset: number;
    matches: number;
  };
}

export interface ResultOccurrence {
  block: string;
  index: number;
  urls: string[];
  sequence: number[];
}

export type ResultOpenKind = "note" | "explanation";
export type ResultOpenPosition = "current" | "side";

export interface ResultCard {
  path: string;
  title: string;
  kind: "note" | "explanation" | "memory" | "markdown";
  excerpt: string;
  status: "active";
  anchor: DocumentAnchor;
  view?: Omit<Extract<ReaderSelection["view"], { kind: "translation" }>, "kind">;
  occurrences: (ResultLocation & { ordinal: number })[];
}

export function resultKind(relativePath: string): ResultCard["kind"] {
  const folder = relativePath.split("/")[0];
  return folder === "notes"
    ? "note"
    : folder === "explanations"
      ? "explanation"
      : folder === "memories"
        ? "memory"
        : "markdown";
}
