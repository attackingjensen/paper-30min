import { Pilcrow } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { inspectRasterHeader } from "../../shared/raster-image";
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

async function recoveryImageExtension(file: File) {
  if (!file.size || file.size > 32 * 1024 * 1024) return "bin";
  const header = inspectRasterHeader(new Uint8Array(await file.arrayBuffer()));
  if (header.status !== "ok" || header.mime !== file.type) return "bin";
  const decoded = await createImageBitmap(file);
  decoded.close();
  return header.ext;
}

export function FigureComparison({
  root,
  revisionId,
  figure,
  replacement,
  recoveryFile,
}: {
  root: string;
  revisionId: string;
  figure?: Figure;
  replacement?: Blob | NonNullable<Figure["asset"]>;
  recoveryFile?: File;
}) {
  const image = recoveryFile ?? replacement;
  const [asset, setAsset] = useState<{ image: Blob; url: string; extension?: string }>();
  useEffect(() => {
    if (!(image instanceof Blob)) return;
    let active = true;
    let url: string | undefined;
    const show = (extension?: string) => {
      if (!active) return;
      const data = extension === "bin" ? new Blob([image], { type: "application/octet-stream" }) : image;
      url = URL.createObjectURL(data);
      setAsset({ image, url, extension });
    };
    if (recoveryFile) void recoveryImageExtension(recoveryFile).then(show, () => show("bin"));
    else show();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [image, recoveryFile]);
  const original = figure?.asset;
  function revisionImage(source: NonNullable<Figure["asset"]>, alt: string) {
    const path = `paper/revisions/${revisionId}/${source.path}`;
    return (
      <>
        <img alt={alt} src={"paper30min://project/image?" + new URLSearchParams({ root, path })} />
        <small>
          {source.mime} · {source.sha256.slice(0, 12)}
        </small>
      </>
    );
  }
  return (
    <div className="correction-images">
      {figure && (
        <figure>
          <figcaption>原图</figcaption>
          {original ? revisionImage(original, "原图") : <span>{figure.warning ?? "原图缺失"}</span>}
        </figure>
      )}
      {image && !(image instanceof Blob) && (
        <figure>
          <figcaption>替换后</figcaption>
          {revisionImage(image, "替换后的图片")}
        </figure>
      )}
      {asset && image === asset.image && (
        <figure>
          <figcaption>{recoveryFile ? "换图草稿" : "替换后"}</figcaption>
          {asset.extension === "bin" ? (
            <span>无法预览该图片，可以导出原文件。</span>
          ) : (
            <img alt="替换后的图片" src={asset.url} />
          )}
          <small>
            {image.type} · {image.size} 字节
          </small>
          {asset.extension && (
            <Button
              onClick={() => {
                const link = document.createElement("a");
                link.href = asset.url;
                link.download = `换图草稿.${asset.extension}`;
                link.click();
              }}
            >
              导出换图草稿
            </Button>
          )}
        </figure>
      )}
    </div>
  );
}
