import { useEffect, useState } from "react";
import type { ChatTool } from "../../shared/contracts";
import { reviewItems, type CorrectionReview } from "../../shared/correction-review";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { InlineMessage } from "../ui/Feedback";
import { FigureComparison } from "./CorrectionStructure";

const statusLabels = {
  pending: "待确认",
  published: "已发布",
  rejected: "已拒绝",
  failed: "发布失败",
  stale: "版本失效",
};

export function CorrectionCard({ root, candidateId, tool }: { root: string; candidateId: string; tool: ChatTool }) {
  const [review, setReview] = useState<CorrectionReview>();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checked, setChecked] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let disposed = false;
    setLoading(true);
    setChecked([]);
    setError("");
    void window.desktop
      .query({ type: "coreCorrectionReview", root, candidateId, refresh: open })
      .then((result) => {
        if (!disposed) setReview(result);
      })
      .catch((e: Error) => {
        if (!disposed) setError(e.message);
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [root, candidateId, refresh, open]);
  useEffect(
    () =>
      window.desktop.watchProject(root, (changes) => {
        if (
          changes.some(
            ({ kind }) =>
              kind === "current" ||
              kind === "recover" ||
              (open && ["annotations", "verification", "translation"].includes(kind)),
          )
        )
          setRefresh((value) => value + 1);
      }),
    [root, open],
  );

  const title = review ? statusLabels[review.status] : error ? "读取失败" : "读取中";
  const pending = review && (review.status === "pending" || review.status === "failed");
  const items = review ? reviewItems(review) : [];
  const complete = review && !Object.values(review.impact).includes(null);
  async function decide(action: "publish" | "reject") {
    if (!review || !pending || saving || loading) return;
    setSaving(true);
    setError("");
    try {
      const result = await window.desktop.invoke<CorrectionReview>({
        type: "coreCorrectionDecide",
        root,
        candidateId,
        ...(action === "publish"
          ? { action, confirmed: items.filter((_, i) => checked.includes(i)), expectedImpact: review.impact }
          : { action }),
      });
      setReview(result);
      setChecked([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="process-card tw:p-3" data-tool={tool.name} data-status={review?.status}>
      <div className="tw:flex tw:items-center tw:justify-between tw:gap-2">
        <strong>修正候选 · {title}</strong>
        <Button variant="ghost" onClick={() => setOpen(true)}>
          查看修正
        </Button>
      </div>
      {review && (
        <div>
          {review.change.title} · {review.evidence.length ? "已查固定来源" : "本地建议"}
        </div>
      )}
      {review?.reason && <div>{review.reason}</div>}
      {review?.status === "published" && <div className="tw:wrap-anywhere">发布版本 {review.revisionId}</div>}
      {!open && error && <InlineMessage variant="error">{error}</InlineMessage>}
      <details>
        <summary>提交时的参数和结果</summary>
        <pre className="tool-arguments">{JSON.stringify(tool.arguments, null, 2)}</pre>
        {tool.output}
      </details>
      {open && (
        <Dialog
          open
          className="source-candidate-dialog"
          title={"修正原文 · " + title}
          allowDismiss={!saving}
          onClose={() => setOpen(false)}
          error={error}
          footer={
            <>
              <Button variant="ghost" disabled={saving || loading} onClick={() => setRefresh((value) => value + 1)}>
                重新核对
              </Button>
              {pending && (
                <Button variant="ghost" disabled={saving || loading} onClick={() => void decide("reject")}>
                  拒绝候选
                </Button>
              )}
              <Button variant="ghost" disabled={saving} onClick={() => setOpen(false)}>
                {pending ? "稍后处理" : "关闭"}
              </Button>
              {pending && (
                <Button
                  disabled={!complete || checked.length !== items.length || loading || saving || !!error}
                  onClick={() => void decide("publish")}
                >
                  确认发布
                </Button>
              )}
            </>
          }
        >
          <div className="tw:min-h-0 tw:overflow-auto tw:px-5 tw:pt-4 tw:text-control">
            {loading && <p>正在核对当前版本与关联…</p>}
            {review && (
              <>
                <div className="tw:text-muted">基线版本 {review.baseRevision}</div>
                {review.reason && <p role="status">{review.reason}</p>}
                {review.status === "published" && <p>发布版本 {review.revisionId}</p>}
                <h3>{review.change.title}</h3>
                {review.change.images && (
                  <FigureComparison root={root} revisionId={review.baseRevision} {...review.change.images} />
                )}
                <div className="tw:grid tw:gap-3 tw:sm:grid-cols-2">
                  {(["before", "after"] as const).map((side) => (
                    <section key={side} className="tw:min-w-0 tw:rounded-control tw:bg-surface-subtle tw:p-3">
                      <strong>{side === "before" ? "修改前" : "修改后"}</strong>
                      <div className="tw:mt-2 tw:whitespace-pre-wrap" dir="auto">
                        {review.change[side]}
                      </div>
                    </section>
                  ))}
                </div>
                <h4>{review.evidence.length ? "本轮实际查阅范围（不代表已核验）" : "本地建议，未核对来源"}</h4>
                {review.evidence.map(({ coverage, evidenceId, sourceSnapshotId, contentSha256 }) => (
                  <details key={evidenceId}>
                    <summary>
                      {coverage.method === "pdf-page"
                        ? `PDF 第 ${coverage.page} 页`
                        : coverage.method === "html-text"
                          ? `${coverage.arxivVersion} HTML 字符 [${coverage.range.start}, ${coverage.range.end})`
                          : `${coverage.arxivVersion} 原图 ${coverage.mime}`}
                    </summary>
                    <div>
                      {coverage.path} · 来源 {sourceSnapshotId} · 读取摘要 {contentSha256}
                    </div>
                  </details>
                ))}
                <h4>受影响的关联</h4>
                <ul className="correction-counts">
                  <li>锚点 {review.impact.anchors} 处</li>
                  <li>高亮与批注 {review.impact.annotations ?? "未知"} 条</li>
                  <li>译文 {review.impact.translatedSentences ?? "未知"} 句</li>
                  <li>核验记录 {review.impact.verifications ?? "未知"} 条</li>
                </ul>
                {!complete && <InlineMessage variant="error">部分关联无法核对，请检查工程后重新核对。</InlineMessage>}
                {pending && !loading && (
                  <>
                    <h4>逐项确认 · 还剩 {items.length - checked.length} 项</h4>
                    {items.map((item, i) => (
                      <label key={i} className="checkbox">
                        <input
                          type="checkbox"
                          disabled={saving}
                          checked={checked.includes(i)}
                          onChange={() =>
                            setChecked((previous) =>
                              previous.includes(i) ? previous.filter((n) => n !== i) : [...previous, i],
                            )
                          }
                        />
                        {item}
                      </label>
                    ))}
                  </>
                )}
              </>
            )}
          </div>
        </Dialog>
      )}
    </section>
  );
}
