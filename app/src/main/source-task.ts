import { isDeepStrictEqual } from "node:util";
import type { PdfSourceEvidenceRecord } from "../shared/verification.js";
import { createHash, randomUUID } from "node:crypto";
import type { AgentToolResult } from "@earendil-works/pi-coding-agent";
import type {
  PdfReadCoverage,
  SourceReadCoverage,
  SourceReadEvidence,
  SourceReadReport,
  SourceTaskIdentity,
} from "../shared/source-evidence.js";
import type { AgentProject, ProjectService } from "./project-service.js";
import { readCurrentRevisionMetadata, readSourceSnapshotMetadata } from "./project-core.js";
import { recordReadPdfEvidence } from "./pdf/verification.js";
import { redact } from "./agent-tools.js";

export class SourceReadTask {
  private readonly reads = new Map<string, { evidence: SourceReadEvidence; receipt?: PdfSourceEvidenceRecord }>();

  constructor(
    readonly project: AgentProject,
    private readonly projects: ProjectService,
    readonly identity: SourceTaskIdentity,
    private readonly active: () => boolean,
  ) {}

  get root() {
    return this.project.root;
  }

  async check(signal?: AbortSignal) {
    this.assertActive(signal);
    await this.projects.agentProject(this.root, this.project.sessionId);
    const revision = await readCurrentRevisionMetadata(this.root, this.identity.revisionId);
    const { projectId, paperId, sourceSnapshotId } = this.identity;
    if (
      revision.projectId !== projectId ||
      revision.paperId !== paperId ||
      revision.sourceSnapshotId !== sourceSnapshotId
    )
      throw new Error("工程或固定来源已变化，请重新发起查证。");
    this.assertActive(signal);
  }

  assertActive(signal?: AbortSignal) {
    if (!this.active() || signal?.aborted) throw new Error("任务已停止。");
  }

  async snapshot(signal?: AbortSignal) {
    await this.check(signal);
    const snapshot = await readSourceSnapshotMetadata(this.root, this.identity.sourceSnapshotId);
    this.assertActive(signal);
    return snapshot;
  }

  async record(coverage: SourceReadCoverage, content: Uint8Array, signal?: AbortSignal): Promise<SourceReadEvidence> {
    await this.check(signal);
    const contentSha256 = createHash("sha256").update(content).digest("hex");
    let receipt: PdfSourceEvidenceRecord | undefined;
    if (coverage.method === "pdf-page") {
      const signed = await recordReadPdfEvidence({
        root: this.root,
        pdfSnapshotId: coverage.pdfSnapshotId,
        pdfSha256: coverage.fileSha256,
        page: coverage.page,
        png: content,
        sessionId: this.identity.sessionId,
        taskId: this.identity.taskId,
        fixedRead: {
          revisionId: this.identity.revisionId,
          sourceSnapshotId: this.identity.sourceSnapshotId,
          coverage,
        },
        check: () => this.check(signal),
      });
      if (!signed) throw new Error("无法登记本轮 PDF 来源读取证据。");
      receipt = signed;
    }
    const evidenceId = receipt?.evidenceId ?? randomUUID();
    this.assertActive(signal);
    const evidence = { ...this.identity, evidenceId, coverage, contentSha256 };
    this.reads.set(evidenceId, structuredClone({ evidence, ...(receipt && { receipt }) }));
    return evidence;
  }

  assertPdfReceipt(record: PdfSourceEvidenceRecord) {
    if (!isDeepStrictEqual(this.reads.get(record.evidenceId)?.receipt, record))
      throw new Error("本轮 PDF 证据已使用或发生变化，请重新查阅原页。");
  }

  consumePdfReceipt(evidenceId: string) {
    const read = this.reads.get(evidenceId);
    if (read) delete read.receipt;
  }

  async evidence(evidenceId: string, signal?: AbortSignal): Promise<SourceReadEvidence | undefined> {
    await this.check(signal);
    const evidence = this.reads.get(evidenceId)?.evidence;
    return evidence && structuredClone(evidence);
  }
}

export type CurrentSourceTask = () => SourceReadTask | undefined;

export type SourceToolResult = AgentToolResult<
  | { failed: true; aborted: boolean; sourceReport: SourceReadReport }
  | { evidence: SourceReadEvidence; sourceReport: SourceReadReport; pdf?: PdfReadCoverage }
>;

export function requireSourceTask(current: CurrentSourceTask, signal?: AbortSignal) {
  const task = current();
  if (!task) throw new Error("本轮没有可查证的已发布正文，请重新发起查证。");
  task.assertActive(signal);
  return task;
}

export function sourceReadFailure(
  error: unknown,
  requested: string,
  secrets: string[],
  signal?: AbortSignal,
): SourceToolResult {
  const reason = signal?.aborted ? "任务已停止。" : error instanceof Error ? error.message : String(error);
  const sourceReport: SourceReadReport = { checked: [], unchecked: [redact(requested, secrets)] };
  return {
    content: [{ type: "text" as const, text: JSON.stringify({ ...sourceReport, reason: redact(reason, secrets) }) }],
    details: { failed: true, aborted: reason === "任务已停止。", sourceReport },
  };
}
