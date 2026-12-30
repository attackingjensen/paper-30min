// 来源候选冲突宿主（SPEC-reader §9，paper-30min-qa3.4）：候选与 current 明确区分；
// 冲突按原文阅读顺序逐项呈现 base/current/candidate，显式选择保留哪一方；
// 未解决计数始终可见，全部解决后才可发布；发布前主进程复核 baseRevision。
// 解决状态经 coreCandidateResolve 落盘；发布成功后 reader 按新 changeset 恢复。
import { useMemo, useState } from "react";
import type { DocumentMergeResult, MergeConflict } from "../../shared/document/merge";
import { createDocumentChangeset, documentNodeExcerpt } from "../../shared/document/changeset";
import type { DocumentTree } from "../../shared/document/tree";
import type { ImportDiagnostic } from "../../shared/arxiv";
import type { ArxivUpdatePublishCommandResult, ProjectRevisionRecord } from "../../shared/contracts";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { EmptyState, InlineMessage } from "../ui/Feedback";

const desktop = window.desktop;

type CandidateSummary = DocumentMergeResult & { root: string; sourceSnapshotId: string };

export type SourcePreview = {
  candidate: CandidateSummary;
  warnings: ImportDiagnostic[];
  baselineError?: string;
  source: { kind: "arxiv"; canonicalId: string } | { kind: "pdf"; parseBatchId: string; label: string };
};

const conflictTypeLabels: Record<MergeConflict["type"], string> = {
  content: "内容冲突",
  deletion: "删除冲突",
  order: "顺序冲突",
  structure: "结构冲突",
  asset: "资产冲突",
};

/** 阅读块坐标：每个 unit/block 映射到其所在阅读块下标（同一坐标系）。
 * 一次预计算，全部冲突共用；缺失锚点排到末尾而不是跳到最前。 */
function readingPositions(tree: DocumentTree): Map<string, number> {
  const positions = new Map<string, number>();
  tree.blocks.forEach((block, index) => {
    positions.set(`block:${block.id}`, index);
    const units =
      block.kind === "unit"
        ? [block.unitId]
        : block.kind === "figure"
          ? block.captionUnitId
            ? [block.captionUnitId]
            : []
          : block.kind === "table"
            ? [...(block.captionUnitId ? [block.captionUnitId] : []), ...block.rows.flat().map((cell) => cell.unitId)]
            : [];
    for (const unitId of units) if (!positions.has(`unit:${unitId}`)) positions.set(`unit:${unitId}`, index);
  });
  return positions;
}

function conflictOrder(positions: Map<string, number>, tree: DocumentTree, conflict: MergeConflict): number {
  let best = Number.MAX_SAFE_INTEGER;
  for (const anchor of conflict.anchors) {
    if (anchor.kind === "unit") best = Math.min(best, positions.get(`unit:${anchor.unitId}`) ?? best);
    if (anchor.kind === "block") best = Math.min(best, positions.get(`block:${anchor.blockId}`) ?? best);
    if (anchor.kind === "section") {
      const section = tree.sections[anchor.sectionId];
      if (section) for (const unitId of section.unitIds) best = Math.min(best, positions.get(`unit:${unitId}`) ?? best);
    }
  }
  return best;
}

/** 单元快照的可读文本：句子按阅读顺序拼接，atom 用显示文本。 */
function snapshotText(value: unknown, tree: DocumentTree | null): string {
  if (value === null || value === undefined) return "（该方不存在此内容）";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((entry) => snapshotText(entry, tree)).join("\n");
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    // unit 快照：sentences 数组含 content。
    if (Array.isArray(record.sentences)) {
      return (record.sentences as Array<Record<string, unknown>>)
        .map((sentence) => {
          const content = sentence.content;
          if (!Array.isArray(content)) return "";
          return (content as Array<Record<string, unknown>>)
            .map((part) =>
              part.kind === "text"
                ? String(part.text ?? "")
                : part.kind === "atom" && part.content && typeof part.content === "object"
                  ? String((part.content as Record<string, unknown>).text ?? "")
                  : "",
            )
            .join("");
        })
        .join(" ");
    }
    // 块快照：figure 资产或 unit 引用。
    if (record.kind === "figure") {
      const asset = record.asset as Record<string, unknown> | null;
      return asset ? `图片资产 ${String(asset.path)}（${String(asset.mime)}）` : "（无资产）";
    }
    if (record.kind === "unit" && typeof record.unitId === "string" && tree) {
      const unit = tree.units[record.unitId];
      if (unit)
        return unit.sentenceIds
          .map((sentenceId) => {
            const sentence = tree.sentences[sentenceId];
            return sentence.content
              .map((part) => (part.kind === "text" ? part.text : tree.atoms[part.atomId].text))
              .join("");
          })
          .join(" ");
    }
    if (typeof record.title === "string") return `章节「${record.title}」`;
    if (typeof record.text === "string") return record.text;
    if (typeof record.path === "string") return String(record.path);
    return JSON.stringify(value, null, 1).slice(0, 600);
  }
  return String(value);
}

function AssetPreview({
  root,
  candidateRevisionId,
  value,
  label,
}: {
  root: string;
  candidateRevisionId: string;
  value: unknown;
  label: string;
}) {
  const record = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
  const asset =
    record?.kind === "figure"
      ? (record.asset as Record<string, unknown> | null)
      : record && typeof record.path === "string"
        ? record
        : null;
  if (!asset || typeof asset.path !== "string") {
    return (
      <EmptyState className="conflict-side-empty">
        {label}：{snapshotText(value, null)}
      </EmptyState>
    );
  }
  const src =
    "paper30min://project/image?" +
    new URLSearchParams({
      root,
      path: `update-candidates/${candidateRevisionId}/${asset.path}`,
    });
  return (
    <figure className="conflict-asset">
      <figcaption>
        {label}：<code>{asset.path}</code>
      </figcaption>
      <img src={src} alt={`${label} 资产预览`} loading="lazy" />
    </figure>
  );
}

function ConflictSide({
  label,
  value,
  tree,
  root,
  candidateRevisionId,
  isAsset,
}: {
  label: string;
  value: unknown;
  tree: DocumentTree | null;
  root: string;
  candidateRevisionId: string;
  isAsset: boolean;
}) {
  return (
    <div className="conflict-side">
      <h4>{label}</h4>
      {isAsset ? (
        <AssetPreview root={root} candidateRevisionId={candidateRevisionId} value={value} label={label} />
      ) : (
        <pre className="conflict-text">{snapshotText(value, tree)}</pre>
      )}
    </div>
  );
}

const changeLabels = { moved: "移动", changed: "修改", removed: "删除", added: "新增", conflicted: "冲突" };
const nodeLabels = { section: "章节", block: "内容块", unit: "单元", sentence: "句子", atom: "行内元素" };

function Differences({ candidate, side }: { candidate: CandidateSummary; side: "current" | "sourceBase" }) {
  const [start, setStart] = useState(0);
  const { base, baseRevision, revisionId } = candidate;
  const current = candidate[side];
  const entries = useMemo(
    () =>
      createDocumentChangeset({ base, baseRevision, revisionId, current }).changes.flatMap(
        ({ nodeId, nodeType, status }) => (status === "retained" ? [] : [{ nodeId, nodeType, status }]),
      ),
    [base, baseRevision, revisionId, current],
  );
  const size = 15;
  return (
    <details className="tw:my-2">
      <summary>
        {side === "current" ? "本地修正" : "来源变化"}（与原来源相比，涉及 {entries.length} 个节点）
      </summary>
      <ol start={start + 1} className="tw:space-y-2 tw:pl-5">
        {entries.slice(start, start + size).map(({ nodeType, nodeId, status }) => (
          <li key={nodeId}>
            {changeLabels[status]}
            {nodeLabels[nodeType]} <code>{nodeId.slice(0, 8)}</code>
            {status !== "added" && <p>原来源　{documentNodeExcerpt(base, nodeType, nodeId)}</p>}
            {status !== "removed" && (
              <p>
                {side === "current" ? "本地正文" : "新来源"}　{documentNodeExcerpt(current, nodeType, nodeId)}
              </p>
            )}
          </li>
        ))}
      </ol>
      {entries.length > size && (
        <div className="tw:flex tw:gap-2">
          <Button disabled={!start} onClick={() => setStart(start - size)}>
            上一组
          </Button>
          <Button disabled={start + size >= entries.length} onClick={() => setStart(start + size)}>
            下一组
          </Button>
        </div>
      )}
    </details>
  );
}

export function ConflictHost({
  root,
  candidate,
  source,
  warnings,
  baselineError,
  currentTree,
  onChange,
  onClose,
  onPublished,
}: SourcePreview & {
  root: string;
  currentTree: DocumentTree;
  /** 解决状态提升到 reader：revision 重读不重置已落盘的解决结果。 */
  onChange: (next: Partial<Pick<SourcePreview, "candidate" | "baselineError">>) => void;
  onClose: () => void;
  onPublished: (revisionId: string) => void;
}) {
  const state = candidate;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [previewOrder, setPreviewOrder] = useState(false);

  const ordered = useMemo(() => {
    const positions = readingPositions(currentTree);
    const list = [...state.conflicts];
    list.sort(
      (a, b) =>
        conflictOrder(positions, currentTree, a) - conflictOrder(positions, currentTree, b) || a.id.localeCompare(b.id),
    );
    return list;
  }, [state.conflicts, currentTree]);
  const unresolved = ordered.filter((conflict) => !state.resolutions[conflict.id]);

  async function resolve(conflictId: string, choice: "current" | "candidate") {
    setBusy(true);
    setError("");
    try {
      const next = await desktop.invoke<CandidateSummary>({
        type: "coreCandidateResolve",
        root,
        revisionId: state.revisionId,
        conflictId,
        choice,
      });
      onChange({ candidate: next });
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    const resolutions = state.conflicts.map(({ id }) => ({ conflictId: id, choice: state.resolutions[id] }));
    setBusy(true);
    setError("");
    try {
      if (source.kind === "pdf") {
        const revision = await desktop.invoke<ProjectRevisionRecord>({
          type: "corePdfPublishCandidate",
          root,
          revisionId: state.revisionId,
          parseBatchId: source.parseBatchId,
          baseRevision: state.baseRevision,
          resolutions,
        });
        onPublished(revision.revisionId);
        return;
      }
      const result = await desktop.invoke<ArxivUpdatePublishCommandResult>({
        type: "coreArxivPublishCandidate",
        root,
        revisionId: state.revisionId,
        sourceSnapshotId: state.sourceSnapshotId,
        resolutions,
        baseRevision: state.baseRevision,
      });
      if (!result.ok) {
        if (/baseMismatch|baseRevision/.test(result.diagnostic.messageKey + result.diagnostic.code))
          onChange({ baselineError: result.diagnostic.messageKey });
        else setError(result.diagnostic.messageKey);
        return;
      }
      onPublished(result.revision.revisionId);
    } catch (e) {
      const message = (e as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, "");
      if (/baseRevision/.test(message)) onChange({ baselineError: message });
      else setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open title="预览来源更新" className="source-candidate-dialog" allowDismiss={!busy} onClose={onClose}>
      <section className="conflict-host" aria-label="来源候选冲突">
        <header className="conflict-header">
          <strong>{source.kind === "pdf" ? source.label : "arXiv " + source.canonicalId}</strong>
          <p className="conflict-baseline">
            本地版本 <code>{state.baseRevision.slice(0, 8)}</code> · 来源快照{" "}
            <code>{state.sourceSnapshotId.slice(0, 8)}</code> · 候选 <code>{state.revisionId.slice(0, 8)}</code>
            。查看和处理冲突不会替换正文。
          </p>
          <Button type="button" disabled={busy} onClick={onClose}>
            返回阅读
          </Button>
        </header>
        {warnings.length > 0 && (
          <InlineMessage variant="warning">
            来源有 {warnings.length} 项警告，请核对候选内容。
            {[...new Set(warnings.map((warning) => warning.code))].join("、")}
          </InlineMessage>
        )}
        <Differences candidate={state} side="current" />
        <Differences candidate={state} side="sourceBase" />
        <InlineMessage className="conflict-count">
          冲突 {ordered.length} 项，未解决 <strong>{unresolved.length}</strong> 项。
          {unresolved.length > 0 ? "全部逐项解决后才能发布。" : "全部已解决，可以预览并发布。"}
        </InlineMessage>
        {baselineError && (
          <InlineMessage variant="error" className="conflict-error">
            当前正文已被另一操作推进。已选解决结果保留，但不能套用到新基线。请基于最新正文重新构建候选。{baselineError}
          </InlineMessage>
        )}
        {error && (
          <InlineMessage variant="error" className="conflict-error">
            {error}
          </InlineMessage>
        )}
        <ol className="conflict-list">
          {ordered.map((conflict) => {
            const choice = state.resolutions[conflict.id];
            const isAsset = conflict.type === "asset";
            return (
              <li key={conflict.id} className="conflict-item" data-conflict-id={conflict.id}>
                <div className="conflict-item-header">
                  <span className={`conflict-type conflict-type-${conflict.type}`}>
                    {conflictTypeLabels[conflict.type]}
                  </span>
                  <code>{conflict.id}</code>
                  <span className="conflict-state">
                    {choice ? `已选择：${choice === "current" ? "保留 current" : "采用 candidate"}` : "未解决"}
                  </span>
                </div>
                <div className="conflict-sides">
                  <ConflictSide
                    label="base（来源基线）"
                    value={conflict.base}
                    tree={state.base}
                    root={root}
                    candidateRevisionId={state.revisionId}
                    isAsset={isAsset}
                  />
                  <ConflictSide
                    label="current（含本地修正）"
                    value={conflict.current}
                    tree={state.current}
                    root={root}
                    candidateRevisionId={state.revisionId}
                    isAsset={isAsset}
                  />
                  <ConflictSide
                    label="candidate（新来源）"
                    value={conflict.candidate}
                    tree={state.sourceBase}
                    root={root}
                    candidateRevisionId={state.revisionId}
                    isAsset={isAsset}
                  />
                </div>
                <div className="conflict-actions" role="group" aria-label={`解决冲突 ${conflict.id}`}>
                  <Button
                    type="button"
                    disabled={busy || !!baselineError || choice === "current"}
                    aria-pressed={choice === "current"}
                    onClick={() => void resolve(conflict.id, "current")}
                  >
                    保留 current
                  </Button>
                  <Button
                    type="button"
                    disabled={busy || !!baselineError || choice === "candidate"}
                    aria-pressed={choice === "candidate"}
                    onClick={() => void resolve(conflict.id, "candidate")}
                  >
                    采用 candidate
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
        {ordered.length === 0 && <EmptyState>候选与 current 无冲突；确认后将按 changeset 发布新 revision。</EmptyState>}
        <div className="conflict-publish">
          <Button
            type="button"
            variant="primary"
            disabled={busy || unresolved.length > 0 || !!baselineError}
            onClick={() => void publish()}
          >
            发布候选为新 current
          </Button>
          <Button type="button" disabled={busy || unresolved.length > 0} onClick={() => setPreviewOrder(!previewOrder)}>
            {previewOrder ? "收起阅读流预览" : "预览发布后阅读流"}
          </Button>
        </div>
        {previewOrder && (
          <div className="conflict-order-preview" aria-label="发布后阅读流预览">
            <h3>发布后阅读流（{state.document.blocks.length} 块）</h3>
            <ol>
              {state.document.blocks.map((block) => (
                <li key={block.id}>
                  <code>{block.kind}</code>
                  <span>{snapshotText(block, state.document).slice(0, 120)}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>
    </Dialog>
  );
}
