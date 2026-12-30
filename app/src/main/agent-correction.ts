import { defineTool, type AgentToolResult } from "@earendil-works/pi-coding-agent";
import Schema from "typebox/schema";
import { isDeepStrictEqual } from "node:util";
import { requireTurn, type CurrentAgentTurn } from "./agent-turn.js";
import { requireSourceTask } from "./source-task.js";
import { redact, redactData } from "./agent-tools.js";
import { readCurrentContent } from "./project-core.js";
import { previewDocumentCorrections } from "./correction-preview.js";
import { proposalParameters, correctionScope, scopedEdit } from "./correction-scope.js";
import { correctionEvidence } from "./correction-evidence.js";
import { commandFor, correctionDigest, describeChange, saveCandidate } from "./correction-candidate.js";

export const proposalSchema = Schema.Compile(proposalParameters);
export function createCorrectionTool(current: CurrentAgentTurn, secrets: string[]) {
  return defineTool({
    name: "propose_correction",
    label: "提交修正候选",
    executionMode: "sequential",
    description:
      "仅按本轮 correction 与读者要求，单独发起一项候选，不能直接发布。unit-text 原样复制 units 中的 unitId、start、expected，仅把该选区替换为 text，保留公式占位。unit-merge 按阅读顺序传 unitIds；unit-move 指明 unitId、参照 anchorId 和 position，所有段落须 whole。figure-asset 用所选 blockId 和原图 original 或另一个所选 current 的 sha256。local 仅本地建议，不能声称对照来源。source 必须先读取覆盖对应单元的完整 HTML 元素、所有相关 PDF 原页。恢复原图须查看相应 PDF 原页或原始图片资产，传入本轮 evidenceIds。证据不足时说明限制。",
    parameters: proposalParameters,
    async execute(
      _id,
      input,
      signal,
    ): Promise<AgentToolResult<{ failed: false; candidateId: string } | { failed: true; aborted: boolean }>> {
      try {
        const turn = requireTurn(current);
        if (turn.intent?.kind !== "correction" || !proposalSchema.Check(input))
          throw new Error("本轮没有授权这项修正。");
        const task = requireSourceTask(() => turn.source, signal);
        await task.check(signal);
        const { root, identity } = task;
        const baseRevision = identity.revisionId;
        if (
          turn.selections.some(
            ({ selection, blockTranslation, projectId, paperId }) =>
              selection.baseRevision !== baseRevision ||
              selection.view.kind !== "source" ||
              !!blockTranslation ||
              projectId !== identity.projectId ||
              paperId !== identity.paperId,
          )
        )
          throw new Error("修正选区与本轮工程或原文版本不符。");
        const { documents, revision } = await readCurrentContent(root, baseRevision);
        const edit = scopedEdit(documents.document, correctionScope(documents, turn.selections), input.edit);
        if (turn.intent.basis === "local" && input.evidenceIds) throw new Error("本地建议不能提交来源结论。");
        const evidence =
          turn.intent.basis === "source"
            ? await correctionEvidence(task, edit, documents.sourceBase, input.evidenceIds ?? [], signal)
            : [];
        const corrections = [await commandFor(root, baseRevision, edit)];
        const preview = await previewDocumentCorrections({ root, baseRevision, corrections });
        const { revisionId, impact } = preview;
        const change = describeChange(documents.document, preview, edit);
        const candidate = {
          identity,
          baseline: correctionDigest(revision),
          snapshot: correctionDigest(await task.snapshot(signal)),
          edit,
          baseRevision,
          revisionId,
          impact,
          change,
          evidence,
        };
        if (!isDeepStrictEqual(redactData(candidate, secrets), candidate))
          throw new Error("候选包含需隐藏的内容，无法提交。");
        const basis = evidence.length ? "已查固定来源，仍需读者复核" : "本地建议，未核对来源";
        await turn.approve(
          {
            kind: "correction",
            target: change.title,
            preview: [
              basis,
              "正文版本 " + baseRevision,
              "原文",
              change.before,
              "候选",
              change.after,
              ...evidence.map(({ coverage }) => JSON.stringify(coverage)),
              `锚点 ${impact.anchors} 处 · 批注 ${impact.annotations ?? "未知"} 条 · 译文 ${impact.translatedSentences ?? "未知"} 句 · 核验 ${impact.verifications ?? "未知"} 条`,
            ].join("\n"),
          },
          signal,
        );
        await task.check(signal);
        const candidateId = await saveCandidate(root, candidate, () => task.assertActive(signal));
        return {
          terminate: true,
          content: [{ type: "text" as const, text: "已提交候选，尚未发布。" + basis }],
          details: { failed: false, candidateId },
        };
      } catch (error) {
        const reason =
          error instanceof Error && error.name !== "AbortError"
            ? error.message
            : signal?.aborted
              ? "任务已停止。"
              : String(error);
        return {
          terminate: true,
          content: [{ type: "text" as const, text: redact("未提交修正候选。" + reason, secrets) }],
          details: { failed: true, aborted: reason === "任务已停止。" },
        };
      }
    },
  });
}
