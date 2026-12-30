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
  // 工程内相对路径使用正斜杠；只按首级目录归类。
  const folder = relativePath.split("/")[0];
  return folder === "notes"
    ? "note"
    : folder === "explanations"
      ? "explanation"
      : folder === "memories"
        ? "memory"
        : "markdown";
}

export const resultIssues = {
  invalid: "链接格式或版本无效",
  "wrong-paper": "链接属于另一篇论文",
  "source-changed": "原文已变化",
  "translation-changed": "译文已变化或不可用",
  removed: "原文已删除",
  skipped: "文件无法读取或超过扫描上限",
};

export interface ResultScan {
  cards: ResultCard[];
  issues: { path: string; reason: keyof typeof resultIssues; line?: number; excerpt?: string }[];
}
