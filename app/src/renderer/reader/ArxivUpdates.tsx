import { Menu } from "@base-ui/react/menu";
import { ArchiveRestore, RefreshCw, RotateCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ArxivReference, ImportDiagnostic } from "../../shared/arxiv";
import type {
  ArxivSnapshotChoice,
  ArxivUpdateCandidateCommandResult,
  ArxivUpdateCheckCommandResult,
} from "../../shared/contracts";
import { diagnosticMessage } from "../arxivDiagnostic";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { InlineMessage } from "../ui/Feedback";

const desktop = window.desktop;

type Action =
  | { kind: "check" | "refresh" | "choose" }
  | { kind: "get"; target: ArxivReference }
  | { kind: "convert"; snapshot: ArxivSnapshotChoice };

type Status =
  | { phase: "running"; message: string; cancellable: boolean }
  | { phase: "stopping" | "done"; message: string }
  | { phase: "available"; message: string; target: ArxivReference }
  | { phase: "choose"; snapshots: ArxivSnapshotChoice[] }
  | { phase: "error"; message: string; retry: Action };

interface Source {
  root: string;
  revisionId: string;
  facts: { canonicalId: string | null };
  snapshot: Record<string, unknown>;
}

export type ArxivPreview = Extract<ArxivUpdateCandidateCommandResult, { outcome: "candidate" }> & {
  canonicalId: string;
};

function updateFailure(diagnostic: ImportDiagnostic) {
  switch (diagnostic.code) {
    case "arxiv-update-current-missing":
    case "arxiv-update-base-mismatch":
    case "arxiv-update-version-not-newer":
      return "当前正文版本已变化，请重新打开工程后再检查。";
    case "arxiv-update-source-invalid":
    case "arxiv-update-snapshot-missing":
      return "无法读取当前正文对应的 arXiv 来源，请检查工程文件。";
    case "arxiv-identity-mismatch":
    case "arxiv-update-identity-mismatch":
      return "返回的 arXiv 编号与当前论文不同。";
    case "arxiv-version-mixed":
      return "返回的正文或资产与指定版本不符，已停止获取。";
    case "arxiv-update-merge-failed":
      return "无法合并新版本与本地修正，请检查工程文件。";
    default:
      return diagnosticMessage(diagnostic, "更新");
  }
}

function endpoint(absUrl: unknown) {
  if (typeof absUrl !== "string") return {};
  try {
    return { baseUrl: new URL(absUrl).origin };
  } catch {
    return {};
  }
}

function describe(action: Action, current: string) {
  switch (action.kind) {
    case "check":
      return "检查 arXiv " + current + " 的新版本";
    case "refresh":
      return "联网刷新 arXiv " + current;
    case "get":
      return "获取 arXiv " + action.target.canonicalId;
    case "choose":
      return "读取本地快照";
    case "convert":
      return "离线重转 arXiv " + action.snapshot.canonicalId;
  }
}

export function useArxivUpdate(source: Source | null, onPreview: (preview: ArxivPreview) => void) {
  const [status, setStatus] = useState<Status | null>(null);
  const pending = useRef<{ id: string; cancellable: boolean } | null>(null);
  const busy = status?.phase === "running" || status?.phase === "stopping";
  const current = source?.facts.canonicalId;
  useEffect(() => {
    setStatus(null);
    return () => {
      const operation = pending.current;
      pending.current = null;
      if (operation?.cancellable)
        void desktop.invoke({ type: "coreArxivCancel", operationId: operation.id }).catch(console.error);
    };
  }, [source]);

  async function stop() {
    const operation = pending.current;
    if (!operation?.cancellable) return;
    const stopping = { id: operation.id, cancellable: false };
    pending.current = stopping;
    setStatus({ phase: "stopping", message: "正在停止来源更新…" });
    try {
      const { cancelled } = await desktop.invoke<{ cancelled: boolean }>({
        type: "coreArxivCancel",
        operationId: operation.id,
      });
      if (pending.current === stopping)
        setStatus({
          phase: "done",
          message: cancelled ? "已停止来源更新，保留当前正文。" : "本轮请求已结束，未替换当前正文。",
        });
    } catch (error) {
      if (pending.current === stopping)
        setStatus({ phase: "done", message: "无法确认更新已停止。当前正文未替换。" + (error as Error).message });
    } finally {
      if (pending.current === stopping) pending.current = null;
    }
  }

  async function run(action: Action) {
    if (!source || !current || pending.current) return;
    const { root, revisionId: baseRevision } = source;
    const operation = { id: crypto.randomUUID(), cancellable: action.kind !== "choose" };
    pending.current = operation;
    const stage = describe(action, current);
    setStatus({ phase: "running", message: "正在" + stage + "…", cancellable: operation.cancellable });
    const network = { root, operationId: operation.id, ...endpoint(source.snapshot.absUrl) };
    try {
      if (action.kind === "choose") {
        const snapshots = await desktop.query({ type: "coreArxivSnapshots", root, baseRevision });
        if (pending.current === operation) setStatus({ phase: "choose", snapshots });
        return;
      }
      if (action.kind === "check") {
        const check = await desktop.invoke<ArxivUpdateCheckCommandResult>({ type: "coreArxivCheckUpdate", ...network });
        if (pending.current !== operation) return;
        if (!check.ok) throw new Error(updateFailure(check.diagnostic));
        const pinned = "当前 arXiv " + check.current.canonicalId;
        if (check.status === "update-available") {
          setStatus({
            phase: "available",
            message: pinned + "，发现新版 " + check.latest.canonicalId + "。尚未下载新版正文。",
            target: check.latest,
          });
        } else {
          setStatus({
            phase: "done",
            message:
              check.status === "withdrawn"
                ? pinned + "。最新版本 " + check.latest.canonicalId + " 已撤稿，保留当前正文。"
                : pinned + " 已是最新版本。",
          });
        }
        return;
      }
      const result = await desktop.invoke<ArxivUpdateCandidateCommandResult>(
        action.kind === "get"
          ? { type: "coreArxivUpdateCandidate", ...network, baseRevision, reference: action.target }
          : action.kind === "convert"
            ? {
                type: "coreArxivReconvert",
                root,
                baseRevision,
                sourceSnapshotId: action.snapshot.sourceSnapshotId,
                operationId: operation.id,
              }
            : { type: "coreArxivRefetch", ...network, baseRevision },
      );
      if (pending.current !== operation) return;
      if (!result.ok) throw new Error(updateFailure(result.diagnostic));
      if (result.outcome === "reused") {
        setStatus({ phase: "done", message: "来源内容未变化，已复用当前快照。" });
        return;
      }
      const canonicalId =
        action.kind === "get"
          ? action.target.canonicalId
          : action.kind === "convert"
            ? action.snapshot.canonicalId
            : current;
      setStatus(null);
      onPreview({ ...result, canonicalId });
    } catch (error) {
      if (pending.current === operation) {
        const reason = (error as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, "");
        setStatus({ phase: "error", message: stage + "失败。" + reason + "仍可阅读当前正文。", retry: action });
      }
    } finally {
      if (pending.current === operation) pending.current = null;
    }
  }

  const menu = (
    <>
      <Menu.Item className="choice-row" disabled={!current || busy} onClick={() => void run({ kind: "check" })}>
        <RefreshCw /> 检查来源更新
      </Menu.Item>
      {current && (
        <>
          <Menu.Item className="choice-row" disabled={busy} onClick={() => void run({ kind: "refresh" })}>
            <RotateCw /> 联网刷新当前版本
          </Menu.Item>
          <Menu.Item className="choice-row" disabled={busy} onClick={() => void run({ kind: "choose" })}>
            <ArchiveRestore /> 离线重转快照
          </Menu.Item>
        </>
      )}
    </>
  );
  const picker = status?.phase === "choose" && (
    <Dialog
      open
      title="离线重转快照"
      description={
        "当前版本为 " + current + "。选择同一论文的本地 HTML 快照生成候选，全程不联网。确认发布前保留当前正文。"
      }
      onClose={() => setStatus(null)}
    >
      <div className="tw:grid tw:gap-2 tw:p-4">
        {status.snapshots.length === 0 && <InlineMessage>没有可重转的本地 HTML 快照。</InlineMessage>}
        {status.snapshots.map((snapshot) => (
          <Button
            key={snapshot.sourceSnapshotId}
            className="tw:h-auto! tw:whitespace-normal! tw:text-left!"
            onClick={() => void run({ kind: "convert", snapshot })}
          >
            {snapshot.canonicalId} · {new Date(snapshot.createdAt).toLocaleString()} ·{" "}
            {snapshot.sourceSnapshotId.slice(0, 8)}
            {snapshot.sourceSnapshotId === source?.snapshot.sourceSnapshotId && "（当前来源）"}
          </Button>
        ))}
      </div>
    </Dialog>
  );
  const feedback = status && status.phase !== "choose" && (
    <InlineMessage className="reader-update-status" variant={status.phase === "error" ? "error" : "info"}>
      <span>{status.message}</span>
      {status.phase === "available" && (
        <Button variant="primary" onClick={() => void run({ kind: "get", target: status.target })}>
          获取 {status.target.canonicalId}
        </Button>
      )}
      {status.phase === "running" && status.cancellable && <Button onClick={() => void stop()}>停止更新</Button>}
      {status.phase === "error" && <Button onClick={() => void run(status.retry)}>重试更新</Button>}
      {!busy && <Button onClick={() => setStatus(null)}>知道了</Button>}
    </InlineMessage>
  );
  return { menu, picker, feedback };
}
