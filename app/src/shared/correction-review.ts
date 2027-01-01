import type { CorrectionPreview } from "./document/correction.js";
import type { DocumentTree } from "./document/tree.js";
import type { SourceReadEvidence } from "./source-evidence.js";

type Figure = Extract<DocumentTree["blocks"][number], { kind: "figure" }>;

export interface CorrectionChange {
  title: string;
  before: string;
  after: string;
  images?: { figure: Figure; replacement: NonNullable<Figure["asset"]> };
}

export interface CorrectionReview {
  baseRevision: string;
  revisionId: string;
  evidence: SourceReadEvidence[];
  change: CorrectionChange;
  impact: CorrectionPreview["impact"];
  status: "pending" | "published" | "rejected" | "stale" | "failed";
  reason?: string;
}

export function reviewItems({ change, impact }: Pick<CorrectionReview, "change" | "impact">) {
  const items = [change.title];
  if (impact.annotations) items.push(`${impact.annotations} 条高亮与批注可能失去定位`);
  if (impact.translatedSentences) items.push(`${impact.translatedSentences} 句译文需要重新检查`);
  if (impact.verifications) items.push(`${impact.verifications} 条核验记录受影响`);
  for (const { language, title } of impact.removedTitleTranslations ?? [])
    items.push(`移除章节标题译文（${language}）「${title}」`);
  for (const { text, targetUnitId } of impact.redirectedReferences ?? [])
    items.push(`重定向「${text}」到 ${targetUnitId}`);
  return items;
}
