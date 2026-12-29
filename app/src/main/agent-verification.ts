import { defineTool, type AgentToolResult } from "@earendil-works/pi-coding-agent";
import Type from "typebox";
import Schema from "typebox/schema";
import type { VerificationPreview } from "../shared/verification.js";
import { IdSchema } from "../shared/document/anchor.js";
import { redact } from "./agent-tools.js";
import { requireTurn, type AgentTurn, type CurrentAgentTurn } from "./agent-turn.js";
import { verifyAgentSelection } from "./pdf/verification.js";
import { requireSourceTask } from "./source-task.js";

const parameters = Type.Object(
  {
    evidenceIds: Type.Array(IdSchema, { minItems: 1, maxItems: 1000, uniqueItems: true }),
  },
  { additionalProperties: false },
);
const schema = Schema.Compile(parameters);
const limitation = "仅登记选区与 PDF 整页图的对照，不证明逐字一致、页内坐标或其他内容。";

export function verificationAnchor(turn?: AgentTurn) {
  if (!turn?.source || turn.selections.length !== 1) return;
  const { projectId, paperId, revisionId } = turn.source.identity;
  const item = turn.selections[0];
  const { originalAnchors, view, baseRevision } = item.selection;
  if (
    item.blockTranslation ||
    view.kind !== "source" ||
    originalAnchors.length !== 1 ||
    item.projectId !== projectId ||
    item.paperId !== paperId ||
    baseRevision !== revisionId
  )
    return;
  const anchor = originalAnchors[0];
  if (anchor.kind === "range" || anchor.kind === "block") return anchor;
}

function verificationAction(scope: VerificationPreview, pageFacts: number[][], text: string) {
  const ranges = scope.coverage.map(({ nodeId, range, nodeType }, i) => {
    const position = range ? `句内偏移 [${range.start}, ${range.end})` : nodeType;
    return `第 ${pageFacts[i].join("、")} 页  ${position}  ${nodeId}`;
  });
  return {
    kind: "verify" as const,
    target: `Agent 登记 PDF 第 ${scope.pages.join("、")} 页的原文选区核验`,
    preview: [
      limitation,
      `正文版本  ${scope.verifiedRevisionId}`,
      `PDF 来源  ${scope.pdfSnapshotId}`,
      ...(scope.parseSnapshotId ? [`解析来源  ${scope.parseSnapshotId}`] : []),
      ...ranges,
      scope.anchor.kind === "block" ? "整块原文" : "所选原文",
      text,
    ].join("\n"),
  };
}

export function createVerificationTool(current: CurrentAgentTurn, secrets: string[]) {
  return defineTool({
    name: "verify_source_pdf",
    executionMode: "sequential",
    label: "登记选区 PDF 核验",
    description:
      "仅在读者明确要求登记核验时使用。先用 read_source_pdf 查阅本条消息唯一原文选区对应的所有页并实际对照，再提交这些页的本轮 evidenceId。需要读者确认。" +
      limitation,
    parameters,
    async execute(
      _id,
      input,
      signal,
    ): Promise<AgentToolResult<{ failed: false; verificationId: string } | { failed: true; aborted: boolean }>> {
      try {
        if (!schema.Check(input)) throw new Error("只能提交本轮 PDF 页的证据编号列表。");
        const turn = requireTurn(current);
        const task = requireSourceTask(() => turn.source, signal);
        const anchor = verificationAnchor(turn);
        if (!anchor) throw new Error("请在本条消息中仅附当前版本的一个连续原文选区或单个原文块。");
        const ids = [...input.evidenceIds];
        for (const id of ids) {
          const evidence = await task.evidence(id, signal);
          if (evidence?.coverage.method !== "pdf-page") throw new Error("缺少本轮 PDF 原页视觉证据，请先查阅对应页。");
        }
        const record = await verifyAgentSelection(
          task,
          anchor,
          ids,
          (scope, pageFacts, text) => turn.approve(verificationAction(scope, pageFacts, text), signal),
          signal,
        );
        const { verificationId, verifiedRevisionId, pdfSnapshotId, pages, actor } = record;
        const result = {
          verificationId,
          verifiedRevisionId,
          pdfSnapshotId,
          pages,
          actor,
          ...(anchor.kind === "range" ? { ranges: anchor.ranges } : { blockId: anchor.blockId }),
          limitation,
        };
        return {
          content: [{ type: "text" as const, text: JSON.stringify(result) }],
          details: { failed: false, verificationId },
        };
      } catch (error) {
        const reason = signal?.aborted ? "任务已停止。" : error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text" as const, text: redact("未登记核验。" + reason, secrets) }],
          details: { failed: true, aborted: reason === "任务已停止。" },
        };
      }
    },
  });
}
