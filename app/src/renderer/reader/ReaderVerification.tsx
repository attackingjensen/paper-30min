import { useEffect, useState } from "react";
import type { DocumentAnchor } from "../../shared/document/anchor";
import type { Tombstone } from "../../shared/document/changeset";
import type { VerificationPreview, VerificationRecord } from "../../shared/verification";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { InlineMessage } from "../ui/Feedback";

type RangeAnchor = Extract<DocumentAnchor, { kind: "range" }>;

type Registration =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready" | "saving" | "saved"; preview: VerificationPreview };

function errorMessage(error: Error) {
  if (error.message.includes("baseRevision 已变化")) return "正文版本已变化。请刷新正文，重新选择核验范围。";
  return error.message.replace(/^Error invoking remote method '[^']+': Error: /, "");
}

function Scope({ record }: { record: VerificationPreview | VerificationRecord }) {
  return (
    <div className="tw:grid tw:gap-1 tw:wrap-anywhere tw:text-control">
      <span>
        正文版本 <code>{record.verifiedRevisionId}</code>
      </span>
      <span>
        PDF 快照 <code>{record.pdfSnapshotId}</code>
      </span>
      <span>
        {record.pages?.length
          ? `第 ${record.pages.join("、")} 页，仅页级定位，无法确认页内区域。`
          : "未记录可靠页码，仅标记所对照的正文内容。"}
      </span>
      {record.anchor.kind === "range" && (
        <blockquote className="reader-annotation-quote">{record.anchor.quote.text}</blockquote>
      )}
    </div>
  );
}

export function ReaderVerification({
  root,
  revisionId,
  anchor,
  fileName,
  onRecorded,
  onClose,
}: {
  root: string;
  revisionId: string;
  anchor: RangeAnchor;
  fileName: string | null;
  onRecorded: () => void;
  onClose: () => void;
}) {
  const [state, setState] = useState<Registration>({ phase: "loading" });
  useEffect(() => {
    if (state.phase !== "loading") return;
    let active = true;
    void window.desktop
      .query({ type: "corePdfPreviewVerification", root, expectedRevisionId: revisionId, anchor })
      .then(
        (preview) => {
          if (active) setState({ phase: "ready", preview });
        },
        (error: Error) => {
          if (active) setState({ phase: "error", message: errorMessage(error) });
        },
      );
    return () => {
      active = false;
    };
  }, [state.phase, root, revisionId, anchor]);

  async function confirm(preview: VerificationPreview) {
    setState({ phase: "saving", preview });
    try {
      await window.desktop.invoke({
        type: "corePdfVerify",
        root,
        expectedRevisionId: preview.verifiedRevisionId,
        anchor: preview.anchor,
        actor: { kind: "user", confirmed: true },
      });
      setState({ phase: "saved", preview });
      onRecorded();
    } catch (error) {
      setState({ phase: "error", message: errorMessage(error as Error) });
    }
  }

  const saving = state.phase === "saving";
  return (
    <Dialog
      open
      title="登记 PDF 核验"
      allowDismiss={!saving}
      onClose={onClose}
      footer={
        <>
          <Button disabled={saving} onClick={onClose}>
            {state.phase === "saved" ? "完成" : "取消"}
          </Button>
          {state.phase === "error" && <Button onClick={() => setState({ phase: "loading" })}>重新核对</Button>}
          {state.phase === "ready" && (
            <Button variant="primary" onClick={() => void confirm(state.preview)}>
              我已对照此范围
            </Button>
          )}
        </>
      }
    >
      <div className="tw:grid tw:gap-3 tw:px-5 tw:pt-3 tw:wrap-anywhere tw:text-control">
        {fileName && <strong>{fileName}</strong>}
        {state.phase === "loading" && <InlineMessage>正在核对原件和正文版本…</InlineMessage>}
        {state.phase === "error" && <InlineMessage variant="error">{state.message}</InlineMessage>}
        {"preview" in state && <Scope record={state.preview} />}
        {state.phase === "ready" && <p>请先逐项对照 PDF 原件。确认后只登记以上选区，未选中的内容不计入核验。</p>}
        {saving && <InlineMessage>正在登记…</InlineMessage>}
        {state.phase === "saved" && <InlineMessage>已登记为读者核验，可在“来源与诊断”中复查。</InlineMessage>}
      </div>
    </Dialog>
  );
}

const removalLabels: Record<Tombstone["reason"], string> = {
  removed: "原内容已删除",
  split: "原内容已拆分",
  merged: "原内容已合并",
  retyped: "原内容类型已变更",
  unresolved: "原内容无法继续定位",
};
const nodeLabels = { section: "章节", unit: "文本单元", sentence: "句子", atom: "行内元素", block: "内容块" };
export const verificationLabels = {
  verified: "已核验（同一 PDF 且内容未变）",
  "historical-source": "历史来源（旧 PDF）",
  "modified-unreviewed": "内容已变化，未重新核验",
  unrecorded: "无核验记录",
};

export function VerificationDetails({
  record,
  removed,
}: {
  record: VerificationRecord;
  removed: ReadonlyMap<string, Tombstone["reason"]>;
}) {
  const [start, setStart] = useState(0);
  const size = 20;
  const count = record.coverage.length;
  return (
    <li>
      <p>
        {record.actor.kind === "user" ? "读者核验" : `Agent 会话 ${record.actor.sessionId}`}
        {" · "}
        {new Date(record.createdAt).toLocaleString()}，涉及 {count} 个节点。
      </p>
      <Scope record={record} />
      {record.pdfSourceChanged && (
        <InlineMessage variant="warning">核验所用的 PDF 已更换，记录只对应历史原件。</InlineMessage>
      )}
      <ul>
        {record.coverage.slice(start, start + size).map((entry) => (
          <li key={entry.nodeId}>
            {nodeLabels[entry.nodeType]} <code>{entry.nodeId.slice(0, 8)}</code>
            {entry.range && `（句内偏移 [${entry.range.start}, ${entry.range.end})）`} ·{" "}
            {entry.validity === "removed"
              ? removalLabels[removed.get(entry.nodeId) ?? "unresolved"]
              : verificationLabels[entry.validity]}
            {entry.quote && (count > 1 || record.anchor.kind !== "range") && <blockquote>{entry.quote}</blockquote>}
          </li>
        ))}
      </ul>
      {count > size && (
        <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          <Button disabled={!start} onClick={() => setStart(start - size)}>
            上一组
          </Button>
          {start + 1} 至 {Math.min(count, start + size)}，共 {count} 项
          <Button disabled={start + size >= count} onClick={() => setStart(start + size)}>
            下一组
          </Button>
        </div>
      )}
    </li>
  );
}
