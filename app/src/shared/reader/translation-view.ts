import type { ReaderInlinePart, ReaderUnitContent } from "./projection.js";
import type { TranslationGenerator, TranslationSentenceStatus } from "../translation/contracts.js";
export interface TranslationSentenceView {
  sentenceId: string;
  unitId: string;
  status: TranslationSentenceStatus;
  generator?: TranslationGenerator;
  /** ready/stale 为译文片段（含逻辑偏移）；gap 为当前原文片段（原文锚点）。 */
  parts: ReaderInlinePart[];
  staleReason?: "source-changed";
  /** stale 句的最新原文片段（原文锚点）：旧译文可对照最新原文；ready/gap 不携带。 */
  sourceParts?: ReaderInlinePart[];
}

export interface TranslationUnitView {
  unitId: string;
  unitKind: ReaderUnitContent["unitKind"];
  sentences: TranslationSentenceView[];
}
