import { useRef, useState, type RefObject } from "react";
import { diagnosticMessage } from "./arxivDiagnostic";
import { PdfTaskStatus, runPdfImport } from "./PdfTaskStatus";
import { ProjectLocation } from "./ProjectLocation";
import { TranslationTargetField, type TranslationTarget } from "./TranslationTarget";
import type { ArxivReference, ImportDiagnostic } from "../shared/arxiv";
import type { PdfParseTaskRecord } from "../shared/parsing";
import type {
  ArxivImportProgress,
  ArxivImportCommandResult,
  ArxivPdfFallbackCommandResult,
  ArxivPdfFallbackImportCommandResult,
  PdfImportCommandResult,
} from "../shared/contracts";
import { Button } from "./ui/Button";
import { Dialog as Modal } from "./ui/Dialog";
import { Field } from "./ui/Field";
import { InlineMessage } from "./ui/Feedback";

const desktop = window.desktop;

export interface ArxivRecovery {
  root: string;
  input: string;
  name: string;
  parent: string;
  reference: ArxivReference;
  stage: ArxivImportProgress["stage"];
  diagnostic: ImportDiagnostic | null;
  pdfTask: PdfParseTaskRecord | null;
}

interface ArxivProjectDialogProps {
  recovery?: ArxivRecovery;
  initialParent: string;
  initialMakeDefault: boolean;
  returnFocus: RefObject<HTMLElement | null>;
  confirmAction: (request: {
    title: string;
    description: string;
    confirmLabel: string;
    cancelLabel?: string;
  }) => Promise<boolean>;
  onRecovery: (root: string) => Promise<void>;
  onCreated: (root: string, parent: string, makeDefault: boolean, language: TranslationTarget) => Promise<void>;
  onClose: () => void;
}

function errorMessage(error: unknown): string {
  return (error as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, "");
}

const stages: Record<ImportDiagnostic["stage"], string> = {
  resolve: "确定论文版本",
  fetch: "获取 HTML 与资源",
  snapshot: "保存来源快照",
  convert: "转换正文",
  validate: "检查正文",
  publish: "发布正文",
};

export function ArxivProjectDialog({
  recovery,
  initialParent,
  initialMakeDefault,
  returnFocus,
  confirmAction,
  onRecovery,
  onCreated,
  onClose,
}: ArxivProjectDialogProps) {
  const dialogInput = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState(recovery?.input ?? "");
  const [name, setName] = useState(recovery?.name ?? "");
  const [parent, setParent] = useState(recovery?.parent ?? initialParent);
  const [makeDefault, setMakeDefault] = useState(recovery ? false : initialMakeDefault);
  const [language, setLanguage] = useState<TranslationTarget>(null);
  const [root, setRoot] = useState(recovery?.root ?? "");
  const [reference, setReference] = useState<ArxivReference | null>(recovery?.reference ?? null);
  const [diagnostic, setDiagnostic] = useState<ImportDiagnostic | null>(recovery?.diagnostic ?? null);
  const [pdfTask, setPdfTask] = useState<PdfParseTaskRecord | null>(recovery?.pdfTask ?? null);
  const [published, setPublished] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState<string | null>(null);
  const [fallbackActive, setFallbackActive] = useState(false);
  const stage = diagnostic?.stage ?? recovery?.stage;
  const fallbackEligible =
    Boolean(root) &&
    diagnostic !== null &&
    reference?.version != null &&
    (diagnostic.stage !== "resolve" || diagnostic.code === "arxiv-abs-fetch-failed");

  async function openPublished() {
    if (busy || !published) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await onCreated(root, parent, makeDefault, language);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function importOrResume() {
    if (busy) return;
    const operationId = crypto.randomUUID();
    setCreating(operationId);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = root
        ? await desktop.invoke<ArxivImportCommandResult>({ type: "coreArxivResume", root, operationId })
        : await desktop.invoke<ArxivImportCommandResult>({
            type: "coreArxivImport",
            parent,
            name,
            input,
            operationId,
          });
      setRoot(result.root);
      if (result.ok) {
        setPublished(true);
        await onCreated(result.root, parent, makeDefault, language);
        return;
      }
      if (result.diagnostic.code === "arxiv-import-create-failed") {
        setDiagnostic(null);
        setError(
          result.diagnostic.messageKey.replace(/^arxiv\.import\.createFailed:/, "") || "请检查工程名称和保存位置。",
        );
        return;
      }
      setDiagnostic(result.diagnostic);
      if (result.root) {
        try {
          const core = await desktop.query({ type: "coreOpen", root: result.root });
          setReference(core.importRecord?.arxiv?.reference ?? null);
          await onRecovery(result.root);
        } catch (cause) {
          setError("工程已保留，但恢复信息读取或最近工程登记失败：" + errorMessage(cause));
        }
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
      setCreating(null);
    }
  }

  async function handlePdfResult(result: ArxivPdfFallbackImportCommandResult | PdfImportCommandResult) {
    if ("task" in result) setPdfTask(result.task);
    if (result.outcome === "published") {
      setPdfTask(null);
      setPublished(true);
      await onCreated(root, parent, makeDefault, language);
      return;
    }
    if (result.outcome === "cancelled") {
      setNotice("已取消 PDF 回退。工程和已有快照已保留，可重试或恢复 HTML 导入。");
    } else if (
      result.outcome === "stopped" ||
      (result.outcome === "incomplete" && result.diagnostic.code === "baidu-task-stopped")
    ) {
      setNotice("已停止本机 PDF 回退等待。已受理的远端任务可能继续运行并产生费用。");
    } else if (result.outcome === "snapshot-failed") {
      setNotice(`未能保存 PDF。${diagnosticMessage(result.diagnostic)}（${result.diagnostic.code}）`);
    } else if (result.outcome === "candidate") {
      setPdfTask(null);
      setNotice("已生成 PDF 候选，尚未发布。请打开工程检查候选。");
    }
  }

  async function resumePdfTask(jobId?: string) {
    if (!pdfTask || busy) return;
    const operationId = crypto.randomUUID();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const pending = runPdfImport({
        root,
        operationId,
        sourceSnapshotId: pdfTask.parentSourceSnapshotId,
        task: pdfTask,
        jobId,
      });
      setCreating(operationId);
      setFallbackActive(true);
      const result = await pending;
      await handlePdfResult(result);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
      setCreating(null);
      setFallbackActive(false);
    }
  }

  async function fallbackToPdf() {
    if (!root || !diagnostic || busy || !fallbackEligible || reference?.version == null) return;
    const confirmed = await confirmAction({
      title: "确认 arXiv PDF 回退",
      description: `确认后将下载 ${reference.canonicalId} 的 PDF，已有快照时直接复用。上传解析和可能产生的费用会另行确认。`,
      confirmLabel: "下载 PDF 并继续",
      cancelLabel: "取消",
    });
    if (!confirmed) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const handoff = await desktop.invoke<ArxivPdfFallbackCommandResult>({
        type: "coreArxivPdfFallback",
        root,
        reason: diagnostic,
        baseRevision: null,
      });
      if (!handoff.ok) {
        setNotice(`无法准备 PDF 回退。${diagnosticMessage(handoff.diagnostic)}（${handoff.diagnostic.code}）`);
        return;
      }
      const operationId = crypto.randomUUID();
      const pending = desktop.invoke<ArxivPdfFallbackImportCommandResult>({
        type: "coreArxivPdfFallbackImport",
        root,
        request: handoff.request,
        operationId,
      });
      setCreating(operationId);
      setFallbackActive(true);
      const result = await pending;
      await handlePdfResult(result);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
      setCreating(null);
      setFallbackActive(false);
    }
  }

  async function cancel() {
    if (!creating) {
      onClose();
      return;
    }
    try {
      await desktop.invoke({ type: "coreArxivCancel", operationId: creating });
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  return (
    <Modal
      open
      title="从 arXiv 新建工程"
      description={
        root
          ? "恢复导入会继续处理 HTML。PDF 解析需单独确认。"
          : "优先导入指定版本的 HTML。下载 PDF 和上传解析前会分别确认。"
      }
      allowDismiss={!busy}
      initialFocus={dialogInput}
      error={error}
      finalFocus={returnFocus}
      onClose={onClose}
      onSubmit={(event) => {
        event.preventDefault();
        void (published ? openPublished() : importOrResume());
      }}
      footer={
        <>
          <Button onClick={() => void cancel()} disabled={busy && !creating}>
            {creating ? (fallbackActive ? "停止回退" : "取消创建") : "取消"}
          </Button>
          <Button variant="primary" type="submit" disabled={busy || !input.trim() || !name.trim() || !parent}>
            {busy ? "处理中…" : published ? "打开工程" : root ? "恢复导入" : "创建工程"}
          </Button>
        </>
      }
    >
      {root ? (
        <div className="arxiv-recovery">
          <strong>arXiv · {reference?.canonicalId ?? input}</strong>
          <span className="path source-path">{root}</span>
          <span role="status">
            {published
              ? "正文已发布"
              : busy
                ? fallbackActive
                  ? "正在处理 PDF"
                  : "正在导入 HTML"
                : stage
                  ? `HTML 导入中断 · ${stages[stage]}`
                  : "HTML 导入中断"}
          </span>
        </div>
      ) : (
        <>
          <Field.Root validationMode="onBlur">
            <Field.Label>arXiv URL 或 ID</Field.Label>
            <Field.Control
              ref={dialogInput}
              value={input}
              disabled={busy}
              onChange={(event) => setInput(event.target.value)}
              placeholder="2401.01234v2 或 https://arxiv.org/abs/2401.01234"
              required
            />
            <Field.Description>支持新旧式 ID、arXiv: 前缀和官方 abs/html/pdf URL。</Field.Description>
            <Field.Error match="valueMissing">请输入 arXiv URL 或 ID。</Field.Error>
          </Field.Root>
          <Field.Root validationMode="onBlur">
            <Field.Label>工程名称</Field.Label>
            <Field.Control
              value={name}
              disabled={busy}
              onChange={(event) => {
                setName(event.target.value);
                setError("");
              }}
              required
            />
            <Field.Error match="valueMissing">请输入工程名称。</Field.Error>
          </Field.Root>
          <ProjectLocation
            name={name}
            parent={parent}
            makeDefault={makeDefault}
            busy={busy}
            previewId="arxiv-project-preview"
            onParentChange={setParent}
            onDefaultChange={setMakeDefault}
            onError={setError}
          />
        </>
      )}
      <TranslationTargetField value={language} disabled={busy} onChange={setLanguage} />
      {!published && diagnostic && (
        <InlineMessage variant="error" className="arxiv-diagnostic">
          <strong>{diagnosticMessage(diagnostic)}</strong>
          <code>{diagnostic.code}</code>
          {diagnostic.errorDetail && <small>{diagnostic.errorDetail}</small>}
        </InlineMessage>
      )}
      {notice && <InlineMessage variant="warning">{notice}</InlineMessage>}
      {!published && pdfTask && (
        <div className="arxiv-recovery">
          <PdfTaskStatus
            key={pdfTask.parseBatchId}
            task={pdfTask}
            busy={busy}
            onResume={(jobId) => void resumePdfTask(jobId)}
            arxiv
          />
        </div>
      )}
      {!published && !pdfTask && fallbackEligible && diagnostic && (
        <Button className="arxiv-fallback-action" disabled={busy} onClick={() => void fallbackToPdf()}>
          改用此版本 PDF 解析
        </Button>
      )}
    </Modal>
  );
}
