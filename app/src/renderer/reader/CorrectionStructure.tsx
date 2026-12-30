import { Pilcrow } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import type { DocumentTree } from "../../shared/document/tree";
import { Button } from "../ui/Button";
import { ChoiceMenu } from "../ui/Choice";
import type { CorrectionOperation, CorrectionTarget } from "./correction-draft";

type Block = DocumentTree["blocks"][number];
type Figure = Extract<Block, { kind: "figure" }>;

export function CorrectionStructure({
  tree,
  targets,
  targetId,
  text,
  hasAtoms,
  operation,
  onChange,
  onError,
}: {
  tree: DocumentTree;
  targets: CorrectionTarget[];
  targetId: string;
  text: string;
  hasAtoms: boolean;
  operation: CorrectionOperation | null;
  onChange: (operation: CorrectionOperation | null) => void;
  onError: (message: string) => void;
}) {
  const moving = operation?.type === "unit-move" ? operation : null;
  const current = useMemo(() => targets.findIndex((entry) => entry.id === targetId), [targets, targetId]);
  const item = targets[current];
  const independent = tree.blocks[item.blockIndex].kind === "unit";
  const destinations = useMemo(() => {
    if (!independent) return [];
    return targets
      .filter(({ id, blockIndex }) => id !== targetId && tree.blocks[blockIndex].kind === "unit")
      .map((target) => ({
        id: target.id,
        label: target.text,
        detail: target.label,
        keywords: tree.sections[tree.units[target.id].sectionId].title,
        icon: Pilcrow,
        value: target,
        selected: moving?.target.id === target.id,
      }));
  }, [independent, targets, targetId, tree, moving?.target.id]);
  function neighbor(direction: -1 | 1) {
    const other = targets[current + direction];
    if (
      !other ||
      other.kind !== "unit" ||
      other.blockIndex !== item.blockIndex + direction ||
      tree.blocks[other.blockIndex].kind !== "unit"
    )
      return null;
    const first = tree.units[targetId];
    const second = tree.units[other.id];
    if (first.sectionId !== second.sectionId || first.kind !== second.kind) return null;
    return (
      <Button
        title={other.text}
        onClick={() => onChange({ type: "unit-merge", target: other, previous: direction < 0 })}
      >
        {direction < 0 ? "与上段合并" : "与下段合并"}
      </Button>
    );
  }
  function split() {
    const parts = text
      .split(/\n{2,}/)
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length < 2) return onError("请用空行将文字分成至少两段。");
    onChange({ type: "unit-split", parts });
  }
  const adjacent =
    moving && tree.units[moving.target.id]?.sectionId === tree.units[targetId].sectionId
      ? moving.target.blockIndex - item.blockIndex
      : 0;
  return (
    <div role="group" aria-label="结构操作">
      <div className="correction-structure">
        {!operation && independent && (
          <>
            <Button disabled={hasAtoms} title={hasAtoms ? "含行内元素的段落暂不支持拆分" : undefined} onClick={split}>
              按空行拆分
            </Button>
            {neighbor(-1)}
            {neighbor(1)}
          </>
        )}
        {(!operation || moving) && destinations.length > 0 && (
          <ChoiceMenu
            label="选择移动目标"
            text={moving ? `目标 · ${moving.target.label}` : "移动本段"}
            search="搜索段落或章节"
            items={destinations}
            onChoose={(target) => onChange({ type: "unit-move", target, position: null })}
          />
        )}
        {moving && (
          <>
            <Button
              disabled={adjacent === 1}
              aria-pressed={moving.position === "before"}
              onClick={() => onChange({ ...moving, position: "before" })}
            >
              移到目标之前
            </Button>
            <Button
              disabled={adjacent === -1}
              aria-pressed={moving.position === "after"}
              onClick={() => onChange({ ...moving, position: "after" })}
            >
              移到目标之后
            </Button>
          </>
        )}
        {!operation && (
          <Button variant="danger" onClick={() => onChange({ type: "unit-delete" })}>
            删除本段
          </Button>
        )}
        {operation && (
          <Button variant="ghost" onClick={() => onChange(null)}>
            清除结构操作
          </Button>
        )}
      </div>
      {operation && (
        <p className="correction-pending" role="status">
          {operation.type === "unit-delete" && "将删除本段"}
          {operation.type === "unit-split" && `将拆分本段（${operation.parts.length} 段）`}
          {operation.type === "unit-merge" && `将与${operation.target.label}合并 · ${operation.target.text}`}
          {moving &&
            (moving.position
              ? `将移到${moving.target.label}${moving.position === "before" ? "之前" : "之后"} · ${moving.target.text}`
              : `请选择移到${moving.target.label}之前或之后 · ${moving.target.text}`)}
        </p>
      )}
    </div>
  );
}

export function FigureComparison({
  root,
  revisionId,
  figure,
  replacement,
}: {
  root: string;
  revisionId: string;
  figure: Figure;
  replacement?: Blob | NonNullable<Figure["asset"]>;
}) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!image.current || !(replacement instanceof Blob)) return;
    const url = URL.createObjectURL(replacement);
    image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [replacement]);
  const original = figure.asset;
  return (
    <div className="correction-images">
      <figure>
        <figcaption>原图</figcaption>
        {original ? (
          <>
            <img
              alt="原图"
              src={
                "paper30min://project/image?" +
                new URLSearchParams({ root, path: `paper/revisions/${revisionId}/${original.path}` })
              }
            />
            <small>
              {original.mime} · {original.sha256.slice(0, 12)}
            </small>
          </>
        ) : (
          <span>{figure.warning ?? "原图缺失"}</span>
        )}
      </figure>
      {replacement && (
        <figure>
          <figcaption>替换后</figcaption>
          <img
            alt="替换后的图片"
            ref={image}
            src={
              replacement instanceof Blob
                ? undefined
                : "paper30min://project/image?" +
                  new URLSearchParams({ root, path: `paper/revisions/${revisionId}/${replacement.path}` })
            }
          />
          <small>
            {replacement instanceof Blob
              ? `${replacement.type} · ${replacement.size} 字节`
              : `${replacement.mime} · ${replacement.sha256.slice(0, 12)}`}
          </small>
        </figure>
      )}
    </div>
  );
}
