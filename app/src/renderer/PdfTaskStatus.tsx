import { useState } from "react";
import type { PdfImportCommandResult } from "../shared/contracts";
import type { PdfParseTaskPhase, PdfParseTaskRecord } from "../shared/parsing";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { InlineMessage } from "./ui/Feedback";
import "./parsing.css";

const stages: Record<PdfParseTaskPhase, string> = {
  preparing: "准备上传",
  submitting: "提交解析",
  unknown: "提交结果不明",
  querying: "查询云端进度",
  downloading: "下载解析结果",
  downloaded: "核对解析结果",
  converting: "生成正文",
  stopped: "本机已停止",
  failed: "导入失败",
  "remote-failed": "云端解析失败",
  "candidate-complete": "核对已发布正文",
};

const reasons = new Map([
  ["baidu-submit-rejected", "服务拒收了文件。请检查解析设置。"],
  ["baidu-submit-unknown", "提交后连接中断。"],
  ["baidu-submit-receipt-invalid", "服务没有返回有效任务号。"],
  ["baidu-query-failed", "未能查询进度。请检查网络。"],
  ["baidu-query-response-invalid", "服务返回的进度信息无效。"],
  ["baidu-query-wait-exceeded", "本轮等待已超过 30 分钟。"],
  ["baidu-result-url-invalid", "服务返回的下载地址无效。"],
  ["baidu-download-failed", "下载中断。请检查网络。"],
  ["baidu-result-digest-mismatch", "下载结果与上次不一致，已保留原记录。"],
  ["baidu-task-stopped", "停止本机等待不会取消云端任务。"],
  ["baidu-remote-failed", "服务未能完成解析。"],
  ["parse-page-count-mismatch", "解析页数与原件不符。"],
  ["parse-page-duplicate", "解析结果中有重复页面。"],
  ["parse-response-invalid", "服务返回的解析结果无效。"],
  ["pdf-convert-body-empty", "解析结果中没有可读正文。"],
  ["pdf-convert-publish-failed", "无法发布正文。请检查工程目录。"],
  ["pdf-convert-failed", "无法将解析结果转为正文。"],
]);

export function pdfRecoveryAction(task: PdfParseTaskRecord) {
  if (task.parseSourceSnapshotId) return "convert";
  if (task.phase === "failed" || task.phase === "remote-failed") return "retry";
  return task.jobId ? "resume" : "link";
}

export function runPdfImport({
  root,
  operationId,
  sourceSnapshotId,
  task,
  jobId,
}: {
  root: string;
  operationId: string;
  sourceSnapshotId: string;
  task: PdfParseTaskRecord | undefined;
  jobId: string | undefined;
}) {
  return window.desktop.invoke<PdfImportCommandResult>(
    task && pdfRecoveryAction(task) !== "retry"
      ? { type: "corePdfResume", root, operationId, parseBatchId: task.parseBatchId, ...(jobId ? { jobId } : {}) }
      : { type: "corePdfImport", root, operationId, sourceSnapshotId },
  );
}

const guidance = {
  convert: "可复用已保存的解析结果，无需重新上传。",
  retry: "重试需再次确认上传和费用。",
  link: "请在百度控制台核对原任务号，恢复时不会重新上传。",
  resume: "可继续原任务，不会重新上传。",
};

export function PdfTaskStatus({
  task,
  busy,
  onResume,
  arxiv = false,
  actionLabel,
}: {
  task: PdfParseTaskRecord;
  busy: boolean;
  onResume: (jobId?: string) => void;
  arxiv?: boolean;
  actionLabel?: string;
}) {
  const [jobId, setJobId] = useState("");
  const action = pdfRecoveryAction(task);
  const issue = task.diagnostic;
  const resume = () => onResume(action === "link" ? jobId.trim() : undefined);
  return (
    <>
      <div className="pdf-recovery-status" role="status">
        <strong>
          {arxiv ? "arXiv PDF" : "本地 PDF"} · {stages[task.phase]}
        </strong>
        {issue && (
          <InlineMessage variant={task.phase === "stopped" ? "warning" : "error"}>
            {reasons.get(issue.code) ?? "解析结果未通过检查。"} <code>{issue.code}</code>
          </InlineMessage>
        )}
        <span>{guidance[action]}</span>
      </div>
      {action === "link" && (
        <Field.Root className="ui-field tw:w-full tw:max-w-56">
          <Field.Label>原任务号</Field.Label>
          <Field.Control
            disabled={busy}
            value={jobId}
            onChange={(event) => setJobId(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (jobId.trim()) resume();
            }}
          />
        </Field.Root>
      )}
      <Button
        variant={arxiv ? "secondary" : "primary"}
        disabled={busy || (action === "link" && !jobId.trim())}
        onClick={resume}
      >
        {actionLabel ??
          (arxiv
            ? action === "retry"
              ? "重试 PDF 解析"
              : "恢复 PDF 任务"
            : action === "retry"
              ? "重试导入"
              : "恢复导入")}
      </Button>
    </>
  );
}
