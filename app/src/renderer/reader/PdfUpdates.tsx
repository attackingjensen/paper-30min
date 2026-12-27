import { Menu } from "@base-ui/react/menu";
import { ArchiveRestore, FileUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PdfReparseCommandResult } from "../../shared/contracts";
import type { PdfParseTaskRecord } from "../../shared/parsing";
import { PdfTaskStatus, pdfRecoveryAction } from "../PdfTaskStatus";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { InlineMessage } from "../ui/Feedback";
import type { SourcePreview } from "./ConflictHost";
import type { SourcePanelFacts } from "./SourcePanel";

const desktop = window.desktop;

interface Source {
  root: string;
  revisionId: string;
  facts: SourcePanelFacts;
  snapshot: Record<string, unknown>;
}

type Request =
  | { kind: "upload" }
  | { kind: "resume"; task: PdfParseTaskRecord; jobId?: string }
  | { kind: "convert"; task: PdfParseTaskRecord };

function pending(task: PdfParseTaskRecord) {
  return task.baseRevision && !["failed", "remote-failed", "candidate-complete"].includes(task.phase);
}

function reason(error: unknown) {
  return (error as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, "");
}

export function usePdfUpdate(source: Source | null, onPreview: (preview: SourcePreview) => void) {
  const historyRoot = source?.root;
  const sourceSnapshotId =
    source?.snapshot.kind === "pdf-parse" && typeof source.snapshot.parentSourceSnapshotId === "string"
      ? source.snapshot.parentSourceSnapshotId
      : null;
  const [records, setRecords] = useState<PdfParseTaskRecord[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [show, setShow] = useState(false);
  const [running, setRunning] = useState<"upload" | "resume" | "convert" | "stopping" | null>(null);
  const current = useRef<{ id: string; stopping: boolean } | null>(null);
  const query = useRef<symbol | null>(null);
  const load = useCallback(async () => {
    if (!historyRoot || !sourceSnapshotId) return;
    const ticket = Symbol();
    query.current = ticket;
    try {
      const tasks = await desktop.query({ type: "corePdfTasks", root: historyRoot });
      if (ticket === query.current)
        setRecords(tasks.filter((task) => task.parentSourceSnapshotId === sourceSnapshotId));
    } catch (failure) {
      if (ticket === query.current) setError("无法读取 PDF 解析记录。" + reason(failure));
    }
  }, [historyRoot, sourceSnapshotId]);

  useEffect(() => {
    setRecords([]);
    setShow(false);
    setRunning(null);
    setError("");
    setMessage("");
    void load();
    return () => {
      query.current = null;
      const operation = current.current;
      current.current = null;
      if (operation && !operation.stopping)
        void desktop.invoke({ type: "coreTaskCancel", operationId: operation.id }).catch(console.error);
    };
  }, [load, source?.revisionId]);

  if (!source || !sourceSnapshotId) return { menu: null, dialog: null, feedback: null };
  const { root, revisionId: baseRevision, facts } = source;
  const file = facts.pdfFileName ?? "原始 PDF";
  const blocked = records.some(pending);
  const unavailable = facts.pdfMissing || !!running;

  function history() {
    setError("");
    setShow(true);
    void load();
  }

  async function run(request: Request) {
    if (current.current || !sourceSnapshotId || facts.pdfMissing) return;
    const operation = { id: crypto.randomUUID(), stopping: false };
    query.current = null;
    current.current = operation;
    setRunning(request.kind);
    setShow(false);
    setError("");
    setMessage(
      request.kind === "convert"
        ? "正在用本地解析结果生成候选，不会联网。"
        : request.kind === "resume"
          ? "正在恢复原解析任务，不会重新上传。"
          : "正在准备或等待 PDF 解析，确认前不会上传。",
    );
    const common = { root, operationId: operation.id };
    try {
      const result = await desktop.invoke<PdfReparseCommandResult>(
        request.kind === "upload"
          ? { ...common, type: "corePdfReparse", sourceSnapshotId, baseRevision }
          : request.kind === "resume"
            ? { ...common, type: "corePdfResumeReparse", parseBatchId: request.task.parseBatchId, jobId: request.jobId }
            : { ...common, type: "corePdfReconvert", parseBatchId: request.task.parseBatchId, baseRevision },
      );
      if (current.current !== operation) return;
      if (result.outcome === "cancelled") {
        setMessage("已取消上传，当前正文和原始 PDF 不变。");
      } else if (result.outcome === "candidate") {
        setMessage("");
        onPreview({
          candidate: result.candidate,
          warnings: result.warnings,
          source: {
            kind: "pdf",
            label: file + " · " + (request.kind === "convert" ? "离线重转" : "重新解析"),
            parseBatchId: result.task.parseBatchId,
          },
        });
      } else {
        setMessage("");
        setShow(true);
      }
    } catch (failure) {
      if (current.current === operation) {
        setMessage("");
        setError(reason(failure) + " 当前正文已保留。");
      }
    } finally {
      if (current.current === operation) {
        current.current = null;
        setRunning(null);
        void load();
      }
    }
  }

  async function reopen(task: PdfParseTaskRecord) {
    if (!task.candidateRevisionId) return;
    const ticket = Symbol();
    query.current = ticket;
    try {
      const { warnings, ...candidate } = await desktop.query({
        type: "coreCandidateLoad",
        root,
        revisionId: task.candidateRevisionId,
      });
      if (ticket !== query.current) return;
      if (candidate.baseRevision !== baseRevision || candidate.sourceSnapshotId !== task.parseSourceSnapshotId)
        throw new Error("候选的正文版本或来源已变化，请离线重转。");
      setShow(false);
      setMessage("");
      onPreview({
        candidate,
        warnings,
        source: { kind: "pdf", label: file + " · 已保存的候选", parseBatchId: task.parseBatchId },
      });
    } catch (failure) {
      if (ticket === query.current) setError("无法打开候选。" + reason(failure));
    }
  }

  async function stop() {
    const operation = current.current;
    if (!operation || operation.stopping) return;
    const stopping = { id: operation.id, stopping: true };
    current.current = stopping;
    const offline = running === "convert";
    setRunning("stopping");
    setMessage("正在停止本机处理…");
    try {
      const { cancelled } = await desktop.invoke<{ cancelled: boolean }>({
        type: "coreTaskCancel",
        operationId: operation.id,
      });
      if (current.current !== stopping) return;
      setMessage(
        !cancelled
          ? "本轮处理已结束。请查看解析记录，当前正文不变。"
          : offline
            ? "已停止离线重转，当前正文不变。"
            : "本机已停止等待。云端可能仍在处理，停止等待不代表取消或退款。",
      );
    } catch (failure) {
      if (current.current === stopping) {
        setMessage("");
        setError("未能确认任务已停止。请核对原任务的受理状态。" + reason(failure));
      }
    } finally {
      if (current.current === stopping) {
        current.current = null;
        setRunning(null);
        void load();
      }
    }
  }

  const menu = (
    <>
      <Menu.Item className="choice-row" disabled={!!running} onClick={history}>
        <ArchiveRestore /> PDF 解析记录与离线重转
      </Menu.Item>
      <Menu.Item className="choice-row" disabled={unavailable || blocked} onClick={() => void run({ kind: "upload" })}>
        <FileUp /> 重新上传 PDF 解析
      </Menu.Item>
    </>
  );

  const dialog = show && (
    <Dialog
      open
      title="PDF 解析记录"
      description={file + " · 离线重转使用已保存的解析结果，不联网、不上传。重新上传需单独确认费用。"}
      onClose={() => {
        query.current = null;
        setShow(false);
      }}
    >
      <div className="pdf-parse-records">
        {facts.pdfMissing && (
          <InlineMessage variant="warning">当前只能查看解析记录。请恢复原始 PDF 并刷新工程后再继续。</InlineMessage>
        )}
        {error && <InlineMessage variant="error">{error}</InlineMessage>}
        {records.length === 0 && !error && <p>未找到这份 PDF 的解析记录。</p>}
        {records.map((task) => {
          const action = pdfRecoveryAction(task);
          const open =
            task.phase === "candidate-complete" && task.candidateRevisionId && task.baseRevision === baseRevision;
          return (
            <section key={task.parseBatchId} aria-label={"解析批次 " + task.parseBatchId.slice(0, 8)}>
              <strong>
                {new Date(task.createdAt).toLocaleString()} · {task.model}
              </strong>
              <p>{task.endpoint}</p>
              <p>
                批次 {task.parseBatchId.slice(0, 8)}
                {facts.parseBatchId === task.parseBatchId && " · 当前来源"}
                {task.jobId && " · 任务号 " + task.jobId}
              </p>
              {task.baseRevision && task.phase !== "candidate-complete" && (
                <PdfTaskStatus
                  task={task}
                  arxiv={!!facts.canonicalId}
                  busy={unavailable || (action === "retry" && blocked)}
                  actionLabel={
                    action === "retry" ? "再次确认上传" : action === "convert" ? "继续本地转换" : "继续查询原任务"
                  }
                  onResume={(jobId) =>
                    void run(
                      action === "retry"
                        ? { kind: "upload" }
                        : action === "convert"
                          ? { kind: "convert", task }
                          : { kind: "resume", task, jobId },
                    )
                  }
                />
              )}
              {pending(task) && <p>停止本机等待不会取消云端任务或退款。请先核对原服务的受理状态，避免重复付费。</p>}
              <div className="tw:flex tw:flex-wrap tw:gap-2">
                {open && (
                  <Button variant="primary" disabled={unavailable} onClick={() => void reopen(task)}>
                    继续处理候选
                  </Button>
                )}
                {task.parseSourceSnapshotId && (!task.baseRevision || task.phase === "candidate-complete") && (
                  <Button disabled={unavailable} onClick={() => void run({ kind: "convert", task })}>
                    离线重转此批次
                  </Button>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </Dialog>
  );

  const feedback = !show && (error || message || blocked) && (
    <InlineMessage className="reader-update-status" variant={error ? "error" : "info"}>
      <span>{error || message || "这份 PDF 有待核对的解析任务，重开不会重新上传。"}</span>
      {running ? (
        <Button disabled={running === "stopping"} onClick={() => void stop()}>
          停止本机等待
        </Button>
      ) : (
        <>
          <Button onClick={history}>查看解析记录</Button>
          {(error || message) && (
            <Button
              onClick={() => {
                setMessage("");
                setError("");
              }}
            >
              知道了
            </Button>
          )}
        </>
      )}
    </InlineMessage>
  );
  return { menu, dialog, feedback };
}
