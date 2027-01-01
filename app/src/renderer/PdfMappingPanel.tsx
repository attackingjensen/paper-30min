import { useEffect, useMemo, useState } from "react";
import { followPermission, type PdfLocation, type PdfMapping } from "../shared/pdf-mapping";
import type { PdfReference } from "../shared/pdf-reference";
import { Button } from "./ui/Button";

const cacheStatus = {
  created: "已建立定位缓存",
  reused: "已复用定位缓存",
  rebuilt: "定位缓存失效，已重建",
  unsaved: "未保存定位缓存，下次打开将重新核对",
};

function describe(location: PdfLocation) {
  switch (location.kind) {
    case "parsed":
    case "text": {
      const pages = [...new Set(location.regions.map((region) => region.page))];
      return `${location.kind === "parsed" ? "原解析区域" : "文本区域"} · 第 ${pages.join("、")} 页`;
    }
    case "page":
      return `仅页级定位 · 第 ${location.page} 页`;
    case "ambiguous":
      return `多个候选 · 第 ${location.pages.join("、")} 页，共 ${location.count} 处`;
    case "missing":
      return "无法定位";
  }
}

const batch = 25;
function EvidenceList({ entries }: Pick<PdfMapping, "entries">) {
  const ids = useMemo(() => Object.keys(entries), [entries]);
  const [start, setStart] = useState(0);
  return (
    <>
      {ids.length > batch && (
        <div>
          <Button variant="ghost" disabled={!start} onClick={() => setStart(start - batch)}>
            上一组
          </Button>
          {start + 1}–{Math.min(start + batch, ids.length)} / {ids.length}
          <Button variant="ghost" disabled={start + batch >= ids.length} onClick={() => setStart(start + batch)}>
            下一组
          </Button>
        </div>
      )}
      <ol start={start + 1}>
        {ids.slice(start, start + batch).map((id) => {
          const { location, excerpt } = entries[id];
          return (
            <li key={id}>
              <strong>{excerpt}</strong>
              <div>
                {describe(location)}。{location.reason}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

function Coverage({
  mapping,
  local,
  confirmed,
  confirm,
}: {
  mapping: PdfMapping;
  local: boolean;
  confirmed: boolean;
  confirm: (key: string) => void;
}) {
  const { matched, total, cache, entries, limitation } = mapping;
  const [expanded, setExpanded] = useState(false);
  const permission = followPermission(local, mapping);
  const percentage = total ? Math.floor((matched * 10_000) / total) / 100 : 0;
  const parsed = useMemo(() => {
    let count = 0;
    for (const id in entries) if (entries[id].location.kind === "parsed") count++;
    return count;
  }, [entries]);
  return (
    <>
      <div>
        文本区域匹配 {matched} / {total}（{matched && !percentage ? "<0.01" : percentage}%）
        {parsed > 0 && ` · 原解析区域 ${parsed} 项`} ·{" "}
        {permission === "manual" ? (
          <span>仅手动浏览</span>
        ) : permission === "confirm" && !confirmed ? (
          <span className="pdf-mapping-warning">
            匹配不足 30%，可能错版。
            <Button variant="ghost" onClick={() => confirm(mapping.key)}>
              确认允许跟随
            </Button>
          </span>
        ) : (
          <span>允许跟随</span>
        )}
      </div>
      {limitation && <div role="status">{limitation}仍可手动浏览。</div>}
      <div>覆盖比例不能证明同源或文字正确。{cacheStatus[cache]}。</div>
      <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>查看定位依据</summary>
        {expanded && <EvidenceList entries={entries} />}
      </details>
    </>
  );
}

export function PdfMappingPanel({
  root,
  path,
  reference,
  revision,
}: {
  root: string;
  path: string;
  reference: PdfReference;
  revision: unknown;
}) {
  const [result, setResult] = useState<{ revision: unknown; mapping: PdfMapping | null }>();
  const [retry, setRetry] = useState(0);
  const [confirmedKey, setConfirmedKey] = useState<string>();
  useEffect(() => {
    let disposed = false;
    async function load() {
      const { currentRevision } = await window.desktop.query({ type: "projectHead", root });
      if (disposed || !currentRevision) return null;
      return window.desktop.query({ type: "corePdfMapping", root, path, reference, baseRevision: currentRevision });
    }
    void load()
      .catch(() => null)
      .then((mapping) => {
        if (!disposed) setResult({ revision, mapping });
      });
    return () => {
      disposed = true;
    };
  }, [root, path, reference, revision, retry]);
  return (
    <section className="pdf-mapping" aria-label="PDF 定位范围">
      {!result || result.revision !== revision ? (
        <span role="status">正在核对定位范围，可先手动浏览。</span>
      ) : result.mapping ? (
        <Coverage
          key={result.mapping.key}
          mapping={result.mapping}
          local={reference.kind === "local"}
          confirmed={confirmedKey === result.mapping.key}
          confirm={setConfirmedKey}
        />
      ) : (
        <div role="status">
          暂时无法核对定位范围，仍可手动浏览。
          <Button
            variant="ghost"
            onClick={() => {
              setResult(undefined);
              setRetry(retry + 1);
            }}
          >
            重新核对
          </Button>
        </div>
      )}
    </section>
  );
}
