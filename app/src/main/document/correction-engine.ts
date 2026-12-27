// document-core 结构化修正引擎（SPEC-document-core §6，SPEC-reader §8，
// paper-30min-qa3.4）。修正在 staging 副本上应用：已发布树永不原地修改；
// 普通文字修正保留节点 ID，拆分/合并/删除按保守规则退役旧 ID 并建立 tombstone。
// 预览与发布共用同一引擎，发布前按真实 current 重放并复核 baseRevision。
// 本模块只在工程进程运行：不读磁盘、不发请求；资产字节由调用方提供。
import { createHash } from "node:crypto";
import { inspectRasterImage } from "../raster-image.js";
import {
  appendRemovedTombstones,
  createDocumentChangeset,
  parseDocumentTombstones,
  type Tombstone,
} from "../../shared/document/changeset.js";
import {
  atomPlaceholderToken,
  parseDocumentCorrection,
  projectUnitSentences,
  unitEditText,
  type DocumentCorrection,
} from "../../shared/document/correction.js";
import { parseDocumentTree, type DocumentTree } from "../../shared/document/tree.js";

type InlinePart = DocumentTree["sentences"][string]["content"][number];
type Block = DocumentTree["blocks"][number];

export interface CorrectionResult {
  document: DocumentTree;
  changeset: ReturnType<typeof createDocumentChangeset>;
  tombstones: Tombstone[];
  /** 本次修正新增的资产（内容寻址）；既有引用资产由发布路径按登记读取。 */
  assets: Record<string, { bytes: Uint8Array; mime: string }>;
}

function invalid(message: string): never {
  throw new Error(`修正无效：${message}`);
}

/** 新节点身份按修正会话（revisionId）＋目标＋序号确定性派生：
 * 同一 revisionId 重放同一命令序列产生逐字节一致的树（预览即发布内容）。
 * 派生 ID 只属于本次修正会话，不复用任何退役 ID。 */
function correctionIdentity(seed: string): string {
  const identity = createHash("sha256").update(seed).digest("hex");
  return `${identity.slice(0, 8)}-${identity.slice(8, 12)}-4${identity.slice(12, 15)}-8${identity.slice(15, 18)}-${identity.slice(18, 30)}`;
}

/** 确定句切分（与导入分段同一规则形状）：英文终止符后随空白或结尾，
 * 中文终止符直接断句；atom 受保护不参与断句。修正时计算并持久化，重开不重跑。 */
function splitSentences(parts: InlinePart[]): InlinePart[][] {
  const sentences: InlinePart[][] = [];
  let current: InlinePart[] = [];
  const flush = () => {
    const merged: InlinePart[] = [];
    for (const part of current) {
      const last = merged.at(-1);
      if (part.kind === "text" && last?.kind === "text") last.text += part.text;
      else merged.push(part.kind === "text" ? { ...part } : part);
    }
    if (merged.some((part) => part.kind === "atom" || part.text.trim())) sentences.push(merged);
    current = [];
  };
  for (const part of parts) {
    if (part.kind === "atom") {
      current.push(part);
      continue;
    }
    let rest = part.text;
    for (;;) {
      const match = /(?:[.!?](?=\s|$)|[。！？])\s*/.exec(rest);
      if (!match) {
        if (rest) current.push({ kind: "text", text: rest });
        break;
      }
      const end = match.index + match[0].length;
      current.push({ kind: "text", text: rest.slice(0, end) });
      flush();
      rest = rest.slice(end);
    }
  }
  flush();
  return sentences;
}

/** 单元内 atom 按阅读顺序展开；文字修正必须原样保留全部 atom 及顺序。 */
function unitAtoms(tree: DocumentTree, unitId: string): string[] {
  const unit = tree.units[unitId];
  return unit.sentenceIds.flatMap((sentenceId) =>
    tree.sentences[sentenceId].content.flatMap((part) => (part.kind === "atom" ? [part.atomId] : [])),
  );
}

/** 把新文本与受保护 atom 序列重建为句子内容：按占位令牌定位 atom，
 * 令牌之间的文字原样保留；不猜测插入位置，不接受裸显示文本冒充占位。 */
function rebuildParts(atomIds: string[], text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let cursor = 0;
  for (const atomId of atomIds) {
    const token = atomPlaceholderToken(atomId);
    const index = text.indexOf(token, cursor);
    if (index < 0) invalid(`修正文本必须按原顺序保留原子占位 ${token}。`);
    if (text.indexOf(token, index + token.length) >= 0) invalid(`原子占位 ${token} 重复出现，无法确定唯一位置。`);
    if (index > cursor) parts.push({ kind: "text", text: text.slice(cursor, index) });
    parts.push({ kind: "atom", atomId });
    cursor = index + token.length;
  }
  if (cursor < text.length) parts.push({ kind: "text", text: text.slice(cursor) });
  if (!parts.length) invalid("修正后的单元不能为空。");
  return parts;
}

function sentenceSeparator(left: InlinePart, right: InlinePart) {
  if (
    left.kind === "text" &&
    /[\s。！？、，：；\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]$/u.test(left.text)
  )
    return "";
  if (
    right.kind === "text" &&
    /^[\s。！？、，：；\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(right.text)
  )
    return "";
  return " ";
}

function trySentencePreservingEdit(
  tree: DocumentTree,
  { unitId, expected, text }: Extract<DocumentCorrection, { type: "unit-text" }>,
): boolean {
  const changes = new Map<string, InlinePart[]>();
  const terminators = /[.!?](?=\s|$)|[。！？]/g;
  let oldEnd = 0;
  let end = 0;
  for (const { sentenceId, text: original } of projectUnitSentences(tree, unitId, atomPlaceholderToken)) {
    const start = end;
    oldEnd += original.length;
    if (oldEnd < expected.length && text.startsWith(original, start)) {
      end = start + original.length;
      continue;
    }
    const count = original.match(terminators)?.length ?? 0;
    const suffix = expected.slice(oldEnd);
    if (text.endsWith(suffix)) {
      end = text.length - suffix.length;
    } else {
      const tail = /[.!?。！？](\s*)$/.exec(original);
      if (!tail) return false;
      terminators.lastIndex = start;
      for (let i = 0; i < count; i++) if (!terminators.exec(text)) return false;
      if (!text.startsWith(tail[1], terminators.lastIndex)) return false;
      end = terminators.lastIndex + tail[1].length;
    }
    const edited = text.slice(start, end);
    if (!edited || (edited.match(terminators)?.length ?? 0) !== count) return false;
    if (edited === original) continue;
    const atomIds = tree.sentences[sentenceId].content.flatMap((part) => (part.kind === "atom" ? [part.atomId] : []));
    if (!atomIds.every((id) => edited.includes(atomPlaceholderToken(id)))) return false;
    changes.set(sentenceId, rebuildParts(atomIds, edited));
  }
  if (end !== text.length) return false;
  for (const [sentenceId, content] of changes) tree.sentences[sentenceId].content = content;
  return true;
}

function replaceUnitSentences(
  tree: DocumentTree,
  unitId: string,
  parts: InlinePart[],
  retired: Map<string, "split" | "merged">,
  nextId: (label: string) => string,
) {
  const unit = tree.units[unitId];
  const sentences = splitSentences(parts);
  if (!sentences.length) invalid("修正后的单元没有可读内容。");
  const oldIds = unit.sentenceIds;
  const atomSentence = (content: InlinePart[]) => content.find((part) => part.kind === "atom")?.atomId ?? null;
  // 含 atom 的句子以 atom 为锚延续原 ID：atom 受保护且顺序不变，普通文字
  // 修正不改变句子边界，内容变化由 changeset 记为 changed，不退役句子锚点。
  const oldByAtom = new Map<string, string>();
  for (const oldId of oldIds) {
    const anchor = atomSentence(tree.sentences[oldId].content);
    if (anchor) oldByAtom.set(anchor, oldId);
  }
  // 第一遍：atom 锚定匹配（与位置无关），先占住对应旧句 ID。
  const assigned = new Map<number, string>();
  const kept = new Set<string>();
  for (const [index, content] of sentences.entries()) {
    const anchor = atomSentence(content);
    const anchored = anchor ? oldByAtom.get(anchor) : undefined;
    if (anchored && !kept.has(anchored)) {
      assigned.set(index, anchored);
      kept.add(anchored);
    }
  }
  // 第二遍：无 atom 的新句按阅读顺序延续剩余无 atom 旧句；句数不变时全部保留。
  const plainOld = oldIds.filter((oldId) => !atomSentence(tree.sentences[oldId].content) && !kept.has(oldId));
  let plainCursor = 0;
  for (const [index, content] of sentences.entries()) {
    if (assigned.has(index) || atomSentence(content)) continue;
    if (plainCursor < plainOld.length) {
      assigned.set(index, plainOld[plainCursor]);
      kept.add(plainOld[plainCursor]);
      plainCursor++;
    }
  }
  const newIds: string[] = [];
  for (const [index, content] of sentences.entries()) {
    const existing = assigned.get(index);
    if (existing) {
      tree.sentences[existing] = { ...tree.sentences[existing], content };
      newIds.push(existing);
      continue;
    }
    const sentenceId = nextId(`sentence:${index}`);
    tree.sentences[sentenceId] = { id: sentenceId, unitId, content };
    newIds.push(sentenceId);
  }
  for (const oldId of oldIds) {
    if (kept.has(oldId)) continue;
    retired.set(oldId, "split");
    delete tree.sentences[oldId];
  }
  unit.sentenceIds = newIds;
}

function blockOfUnit(tree: DocumentTree, unitId: string): Block {
  const block = tree.blocks.find((entry) => entry.kind === "unit" && entry.unitId === unitId);
  if (!block) invalid(`单元 ${unitId} 没有独立阅读块，不能执行该结构操作。`);
  return block;
}

function unitBlockIds(tree: DocumentTree, unitId: string): string[] {
  return tree.blocks
    .filter((block) =>
      block.kind === "unit"
        ? block.unitId === unitId
        : block.kind === "figure" || block.kind === "table"
          ? block.captionUnitId === unitId ||
            (block.kind === "table" && block.rows.some((row) => row.some((cell) => cell.unitId === unitId)))
          : false,
    )
    .map((block) => block.id);
}

function removeUnit(tree: DocumentTree, unitId: string) {
  const unit = tree.units[unitId];
  if (!unit) invalid(`修正目标单元不存在：${unitId}。`);
  for (const blockId of unitBlockIds(tree, unitId)) {
    const block = tree.blocks.find((entry) => entry.id === blockId)!;
    if (block.kind === "unit") {
      tree.blocks = tree.blocks.filter((entry) => entry.id !== blockId);
    } else if (block.kind === "figure") {
      block.captionUnitId = null;
    } else if (block.kind === "table") {
      if (block.captionUnitId === unitId) block.captionUnitId = null;
      block.rows = block.rows
        .map((row) => row.filter((cell) => cell.unitId !== unitId))
        .filter((row) => row.length > 0);
      if (!block.rows.length) {
        tree.blocks = tree.blocks.filter((entry) => entry.id !== blockId);
      }
    }
  }
  for (const sentenceId of unit.sentenceIds) {
    const sentence = tree.sentences[sentenceId];
    for (const part of sentence.content)
      if (part.kind === "atom") {
        delete tree.atoms[part.atomId];
      }
    delete tree.sentences[sentenceId];
  }
  // 引用该单元的 atom 解除解析目标，保留来源文本（不猜测新目标）。
  for (const atom of Object.values(tree.atoms)) {
    if ((atom.kind === "citation" || atom.kind === "cross-reference") && atom.targetUnitId === unitId) {
      atom.targetUnitId = null;
      if (atom.kind === "cross-reference" && !atom.sourceTarget) atom.sourceTarget = atom.text;
    }
    if (atom.kind === "footnote-reference" && atom.targetUnitId === unitId)
      invalid(`脚注引用 ${atom.id} 指向被删除单元；请先处理引用。`);
  }
  tree.sections[unit.sectionId].unitIds = tree.sections[unit.sectionId].unitIds.filter((id) => id !== unitId);
  delete tree.units[unitId];
}

/** 删除单元后清理空章节：没有任何阅读块的章节不能保留（树校验要求可读内容）。 */
function pruneEmptySections(tree: DocumentTree) {
  for (;;) {
    const empty = Object.values(tree.sections).filter(
      (section) =>
        !tree.blocks.some((block) => block.sectionId === section.id) &&
        section.childSectionIds.every((childId) => !tree.sections[childId]),
    );
    if (!empty.length) return;
    for (const section of empty) {
      if (section.parentSectionId === null && Object.keys(tree.sections).length === 1)
        invalid("修正不能删除论文的全部可读内容。");
      const parent = section.parentSectionId ? tree.sections[section.parentSectionId] : null;
      if (parent) parent.childSectionIds = parent.childSectionIds.filter((id) => id !== section.id);
      delete tree.sections[section.id];
    }
  }
}

function applyOne(
  tree: DocumentTree,
  edit: DocumentCorrection,
  retired: Map<string, "split" | "merged">,
  assets: Record<string, { bytes: Uint8Array; mime: string }>,
  sha256: (bytes: Uint8Array) => string,
  nextId: (label: string) => string,
) {
  switch (edit.type) {
    case "unit-text": {
      const unit = tree.units[edit.unitId];
      if (!unit) invalid(`修正目标单元不存在：${edit.unitId}。`);
      if (unitEditText(tree, edit.unitId) !== edit.expected)
        invalid("单元原内容与预期不符：基线可能已变化，请重新读取后再修正。");
      const parts = rebuildParts(unitAtoms(tree, edit.unitId), edit.text);
      if (!trySentencePreservingEdit(tree, edit)) replaceUnitSentences(tree, edit.unitId, parts, retired, nextId);
      return;
    }
    case "atom": {
      const atom = tree.atoms[edit.atomId];
      if (!atom) invalid(`修正目标原子不存在：${edit.atomId}。`);
      if (JSON.stringify(atom) !== JSON.stringify(edit.expected))
        invalid("原子原内容与预期不符：基线可能已变化，请重新读取后再修正。");
      if (atom.kind !== edit.kind) invalid("改变原子类型必须是显式结构操作，当前不支持。");
      const { type: _type, atomId: _atomId, expected: _expected, ...content } = edit;
      tree.atoms[edit.atomId] = { ...atom, ...content } as typeof atom;
      return;
    }
    case "unit-split": {
      const unit = tree.units[edit.unitId];
      if (!unit) invalid(`修正目标单元不存在：${edit.unitId}。`);
      if (unitEditText(tree, edit.unitId) !== edit.expected)
        invalid("单元原内容与预期不符：基线可能已变化，请重新读取后再修正。");
      const atomIds = unitAtoms(tree, edit.unitId);
      if (atomIds.length > 0) invalid("含原子的单元暂不支持拆分；请先单独修正原子。");
      const block = blockOfUnit(tree, edit.unitId);
      const section = tree.sections[unit.sectionId];
      const position = section.unitIds.indexOf(edit.unitId);
      const blockPosition = tree.blocks.indexOf(block);
      const newUnitIds: string[] = [];
      const newBlocks: Block[] = [];
      for (const [partIndex, part] of edit.parts.entries()) {
        const unitId = nextId(`unit:${partIndex}`);
        const sentenceId = nextId(`sentence:${partIndex}:0`);
        const sentences = splitSentences([{ kind: "text", text: part }]);
        if (!sentences.length) invalid("拆分后的单元没有可读内容。");
        const sentenceIds: string[] = [];
        for (const content of sentences) {
          const id = sentenceIds.length === 0 ? sentenceId : nextId(`sentence:${partIndex}:${sentenceIds.length}`);
          tree.sentences[id] = { id, unitId, content };
          sentenceIds.push(id);
        }
        tree.units[unitId] = { id: unitId, sectionId: unit.sectionId, kind: unit.kind, sentenceIds };
        newUnitIds.push(unitId);
        const blockId = nextId(`block:${partIndex}`);
        newBlocks.push({ id: blockId, sectionId: unit.sectionId, kind: "unit", unitId });
      }
      // 旧结构整体退役（split）：新单元不继承旧身份。
      for (const sentenceId of unit.sentenceIds) {
        retired.set(sentenceId, "split");
        delete tree.sentences[sentenceId];
      }
      retired.set(edit.unitId, "split");
      retired.set(block.id, "split");
      delete tree.units[edit.unitId];
      section.unitIds.splice(position, 1, ...newUnitIds);
      tree.blocks.splice(blockPosition, 1, ...newBlocks);
      return;
    }
    case "unit-merge": {
      const units = edit.unitIds.map((unitId) => {
        const unit = tree.units[unitId];
        if (!unit) invalid(`修正目标单元不存在：${unitId}。`);
        return unit;
      });
      const sectionId = units[0].sectionId;
      if (units.some((unit) => unit.sectionId !== sectionId)) invalid("只能合并同一章节内的单元。");
      const firstBlockPosition = tree.blocks.indexOf(blockOfUnit(tree, units[0].id));
      const blocks = tree.blocks.slice(firstBlockPosition, firstBlockPosition + units.length);
      edit.unitIds.forEach((unitId, index) => {
        const block = blocks[index];
        if (block?.kind !== "unit" || block.unitId !== unitId) invalid("只能合并阅读顺序相邻的独立段落。");
        if (unitEditText(tree, unitId) !== edit.expected[index])
          invalid("单元原内容与预期不符：基线可能已变化，请重新读取后再修正。");
      });
      const kind = units[0].kind;
      if (units.some((unit) => unit.kind !== kind)) invalid("只能合并相同结构类型的单元。");
      const unitId = nextId("unit:0");
      const sentenceIds: string[] = [];
      for (const [index, unit] of units.entries()) {
        for (const sentenceId of unit.sentenceIds) {
          const id = nextId(`sentence:${sentenceIds.length}`);
          const content = tree.sentences[sentenceId].content.map((part) => {
            if (part.kind === "text") return part;
            const atomId = nextId(`atom:${part.atomId}`);
            tree.atoms[atomId] = { ...tree.atoms[part.atomId], id: atomId, unitId };
            retired.set(part.atomId, "merged");
            delete tree.atoms[part.atomId];
            return { kind: "atom" as const, atomId };
          });
          const previous = sentenceIds.at(-1);
          if (previous) {
            const tail = tree.sentences[previous].content;
            const last = tail.at(-1)!;
            const gap = sentenceSeparator(last, content[0]);
            if (last.kind === "text") last.text += gap;
            else if (gap) tail.push({ kind: "text", text: gap });
          }
          tree.sentences[id] = { id, unitId, content };
          sentenceIds.push(id);
          retired.set(sentenceId, "merged");
          delete tree.sentences[sentenceId];
        }
        retired.set(unit.id, "merged");
        retired.set(blocks[index].id, "merged");
        delete tree.units[unit.id];
      }
      tree.units[unitId] = { id: unitId, sectionId, kind, sentenceIds };
      const merged = new Set(edit.unitIds);
      for (const atom of Object.values(tree.atoms)) {
        if ("targetUnitId" in atom && atom.targetUnitId && merged.has(atom.targetUnitId)) atom.targetUnitId = unitId;
      }
      const order = tree.sections[sectionId].unitIds;
      order.splice(order.indexOf(units[0].id), units.length, unitId);
      tree.blocks.splice(firstBlockPosition, units.length, { id: nextId("block:0"), sectionId, kind: "unit", unitId });
      return;
    }
    case "unit-delete": {
      if (unitEditText(tree, edit.unitId) !== edit.expected)
        invalid("单元原内容与预期不符：基线可能已变化，请重新读取后再修正。");
      removeUnit(tree, edit.unitId);
      pruneEmptySections(tree);
      return;
    }
    case "unit-move": {
      const unit = tree.units[edit.unitId];
      if (!unit) invalid(`修正目标单元不存在：${edit.unitId}。`);
      const anchorId = edit.beforeUnitId ?? edit.afterUnitId!;
      const anchor = tree.units[anchorId];
      if (!anchor) invalid(`移动参照单元不存在：${anchorId}。`);
      if (anchorId === edit.unitId) invalid("不能把单元移动到自身位置。");
      const block = blockOfUnit(tree, edit.unitId);
      const anchorBlock = blockOfUnit(tree, anchorId);
      const from = tree.sections[unit.sectionId];
      const to = tree.sections[anchor.sectionId];
      const neighbor = tree.blocks.indexOf(anchorBlock) + (edit.beforeUnitId ? -1 : 1);
      if (from === to && tree.blocks[neighbor] === block) invalid("移动后仍在原位置，请选择其他位置。");
      from.unitIds = from.unitIds.filter((id) => id !== edit.unitId);
      const anchorPosition = to.unitIds.indexOf(anchorId);
      to.unitIds.splice(edit.beforeUnitId ? anchorPosition : anchorPosition + 1, 0, edit.unitId);
      unit.sectionId = to.id;
      block.sectionId = to.id;
      tree.blocks = tree.blocks.filter((entry) => entry.id !== block.id);
      const anchorIndex = tree.blocks.indexOf(anchorBlock);
      tree.blocks.splice(edit.beforeUnitId ? anchorIndex : anchorIndex + 1, 0, block);
      pruneEmptySections(tree);
      return;
    }
    case "figure-asset": {
      const block = tree.blocks.find((entry) => entry.id === edit.blockId);
      if (!block || block.kind !== "figure") invalid(`资产替换目标不是图片块：${edit.blockId}。`);
      const image = inspectRasterImage(Buffer.from(edit.bytes.buffer, edit.bytes.byteOffset, edit.bytes.byteLength));
      if (image.status === "pixel-budget-exceeded") invalid("替换图片超过 1600 万像素。");
      if (image.status === "invalid" || image.mime !== edit.mime)
        invalid("图片格式不符或已损坏。请选择 PNG 或 JPEG 图片。");
      const hash = sha256(edit.bytes);
      if (block.asset?.sha256 === hash) invalid("所选图片与原图相同。");
      const path = `assets/${hash}.${image.ext}`;
      assets[path] = { bytes: edit.bytes, mime: edit.mime };
      block.asset = { path, sha256: hash, mime: edit.mime };
      delete block.warning;
      return;
    }
    case "raw-text": {
      const block = tree.blocks.find((entry) => entry.id === edit.blockId);
      if (!block || block.kind !== "raw") invalid(`文本修正目标不是 raw block：${edit.blockId}。`);
      if (block.text !== edit.expected) invalid("raw block 原内容与预期不符：基线可能已变化，请重新读取后再修正。");
      // 受控文本投影：只允许替换可读文本，HTML 结构按纯文本段落重建，不接受任意源码。
      block.text = edit.text;
      block.html = `<p>${edit.text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`;
      return;
    }
  }
}

/** 应用结构化修正序列，返回 staging 树、changeset 与 tombstones。
 * 输入树不被修改；任何一步失败整体拒绝，不产生半修正状态。 */
export function applyDocumentCorrections(input: {
  base: DocumentTree;
  baseRevision: string;
  revisionId: string;
  previousTombstones?: Tombstone[];
  corrections: unknown[];
}): CorrectionResult {
  const tree = parseDocumentTree(structuredClone(input.base));
  const edits = input.corrections.map(parseDocumentCorrection);
  if (!edits.length) invalid("修正请求不能为空。");
  const retired = new Map<string, "split" | "merged">();
  const assets: Record<string, { bytes: Uint8Array; mime: string }> = {};
  const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  for (const [index, edit] of edits.entries()) {
    const nextId = (label: string) => correctionIdentity(`correction:${input.revisionId}:${index}:${label}`);
    applyOne(tree, edit, retired, assets, sha256, nextId);
  }
  const document = parseDocumentTree(tree);
  const changeset = createDocumentChangeset({
    base: input.base,
    current: document,
    baseRevision: input.baseRevision,
    revisionId: input.revisionId,
  });
  const removed = appendRemovedTombstones(input.base, changeset);
  for (const entry of removed) entry.reason = retired.get(entry.nodeId) ?? entry.reason;
  const tombstones = parseDocumentTombstones([...(input.previousTombstones ?? []), ...removed], document);
  return { document, changeset, tombstones, assets };
}
