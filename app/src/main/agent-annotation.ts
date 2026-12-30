import { defineTool, type AgentToolResult } from "@earendil-works/pi-coding-agent";
import Type from "typebox";
import Schema from "typebox/schema";
import { mutateAnnotation } from "./annotations/commands.js";
import { readAnnotationStore } from "./annotations/store.js";
import { confirmSelections } from "./agent-results.js";
import { redactData } from "./agent-tools.js";
import { requireTurn, type CurrentAgentTurn } from "./agent-turn.js";
import type { AgentProject, ProjectService } from "./project-service.js";

const parameters = Type.Object(
  { comment: Type.String({ minLength: 1, maxLength: 100_000 }) },
  { additionalProperties: false },
);
export const annotationSchema = Schema.Compile(parameters);

export function createAnnotationTool(
  project: AgentProject,
  service: ProjectService,
  current: CurrentAgentTurn,
  secrets: string[],
) {
  const { root, sessionId } = project;
  return defineTool({
    name: "create_annotation",
    executionMode: "sequential",
    label: "创建批注",
    description: "仅在本轮指定选区创建一条原生批注。仅提交 comment 纯文本，等待读者确认。",
    parameters,
    async execute(_id, input, signal): Promise<AgentToolResult<unknown>> {
      try {
        const turn = requireTurn(current);
        if (
          turn.closed ||
          turn.intent?.kind !== "annotation" ||
          turn.baseline === undefined ||
          turn.selections.length !== 1 ||
          !annotationSchema.Check(input) ||
          !input.comment.trim() ||
          input.comment.length > 100_000 ||
          !input.comment.isWellFormed()
        )
          throw new Error("本轮未授权该批注或批注内容无效。");
        turn.closed = true;
        const { selection, excerpt } = turn.selections[0];
        const revisionId = selection.baseRevision;
        const { comment } = input;
        const beforeCommit = () => confirmSelections(root, turn, current, signal);
        await beforeCommit();
        if ((await readAnnotationStore(root, revisionId)).hash !== turn.baseline)
          throw new Error("批注记录已变化，请重新确认。");
        await turn.approve(
          {
            kind: "annotation",
            target: selection.view.kind === "translation" ? "所选译文" : "所选原文",
            preview: [excerpt, "新增批注", comment].join("\n\n"),
          },
          signal,
        );
        await service.agentProject(root, sessionId);
        signal?.throwIfAborted();
        const { sidecar } = await mutateAnnotation(
          root,
          revisionId,
          { action: "create", kind: "note", selection, comment },
          { expectedHash: turn.baseline, beforeCommit, signal },
        );
        const record = sidecar.records.at(-1)!;
        return redactData(
          {
            terminate: true,
            content: [{ type: "text", text: [`已创建批注  ${record.id}`, excerpt, record.comment].join("\n\n") }],
            details: { annotation: record },
          },
          secrets,
        );
      } catch (error) {
        const reason = signal?.aborted ? "任务已停止。" : (error as Error).message;
        return redactData(
          {
            terminate: true,
            content: [{ type: "text", text: "未创建批注。" + reason }],
            details: { failed: true, aborted: signal?.aborted },
          },
          secrets,
        );
      }
    },
  });
}
