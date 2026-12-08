import { createHash } from "node:crypto";
import Type from "typebox";
import Schema from "typebox/schema";
import { canonical } from "../../shared/canonical-json.js";
import {
  DocumentAnchorSchema,
  IdSchema,
  QuoteSnapshotSchema,
  SelectionRangeSchema,
  documentAnchorDependencies,
  parseDocumentAnchor,
  type DocumentAnchor,
} from "../../shared/document/anchor.js";
import { documentNodeContentFingerprint, documentNodeExcerpt } from "../../shared/document/changeset.js";
import type { DocumentTree } from "../../shared/document/tree.js";
import { translationQuote, type TranslationSelectionIndex } from "../../shared/reader/translation-selection.js";

const prefix = "paper://anchor/v1/";
const maxBytes = 64 * 1024;
const maxRanges = 256;
const strict = { additionalProperties: false } as const;
const viewSchema = Type.Object(
  {
    language: Type.Union([Type.Literal("en"), Type.Literal("zh")]),
    translationRevision: IdSchema,
    ranges: Type.Array(SelectionRangeSchema, { minItems: 1, maxItems: maxRanges }),
    quote: QuoteSnapshotSchema,
  },
  strict,
);
const payloadSchema = Type.Object(
  {
    v: Type.Literal(1),
    paper: IdSchema,
    base: IdSchema,
    anchor: DocumentAnchorSchema,
    snapshot: Type.Optional(
      Type.Object({ sha256: Type.String({ pattern: "^[a-f0-9]{64}$" }), excerpt: Type.String() }, strict),
    ),
    view: Type.Optional(viewSchema),
  },
  strict,
);
const schema = Schema.Compile(payloadSchema);
type Payload = Type.Static<typeof payloadSchema>;
interface Context {
  tree: DocumentTree;
  translation?: { language: string; index: TranslationSelectionIndex };
}

function budgetError(): never {
  throw new Error("文本锚点超出预算，请改用句子或单元链接。");
}

function nodeSnapshot(tree: DocumentTree, anchor: Exclude<DocumentAnchor, { kind: "range" }>) {
  const nodeId =
    anchor.kind === "section"
      ? anchor.sectionId
      : anchor.kind === "block"
        ? anchor.blockId
        : anchor.kind === "atom"
          ? anchor.atomId
          : anchor.kind === "sentence"
            ? anchor.sentenceId
            : anchor.unitId;
  return {
    sha256: createHash("sha256")
      .update(documentNodeContentFingerprint(tree, anchor.kind, nodeId))
      .digest("hex"),
    excerpt: documentNodeExcerpt(tree, anchor.kind, nodeId),
  };
}

function checkShape(value: unknown): Payload {
  if (!schema.Check(value)) throw new Error("文本锚点结构或版本无效。");
  const { anchor, view } = value;
  if ((anchor.kind === "range" ? anchor.ranges.length : 0) + (view?.ranges.length ?? 0) > maxRanges) budgetError();
  return value;
}

function validate(value: Payload, context: Context, creating: boolean, checkSnapshot = true): Payload {
  if (value.paper !== context.tree.paperId) throw new Error("wrong-paper：链接属于另一篇论文。");
  const { anchor, view } = value;
  parseDocumentAnchor(context.tree, anchor);
  if (anchor.kind !== "range") {
    const expected = nodeSnapshot(context.tree, anchor);
    if (creating) value.snapshot = expected;
    else if (
      checkSnapshot &&
      (value.snapshot?.sha256 !== expected.sha256 || value.snapshot.excerpt !== expected.excerpt)
    )
      throw new Error("文本锚点内容快照不匹配。");
  }
  if (view) {
    const translation = context.translation;
    if (!translation || view.language !== translation.language) throw new Error("缺少对应语言的译文。");
    const sentences = new Set(
      documentAnchorDependencies(context.tree, anchor)
        .filter((entry) => entry.nodeType === "sentence")
        .map((entry) => entry.nodeId),
    );
    if (anchor.kind === "atom") {
      for (const sentenceId of context.tree.units[anchor.unitId].sentenceIds)
        if (context.tree.sentences[sentenceId].content.some((p) => p.kind === "atom" && p.atomId === anchor.atomId))
          sentences.add(sentenceId);
    }
    if (view.ranges.some((range) => !sentences.has(range.sentenceId))) throw new Error("译文选区不属于原文锚点。");
    const expected = translationQuote(translation.index, view.ranges);
    if (canonical(expected) !== canonical(view.quote)) throw new Error("译文选区 quote 不匹配。");
  }
  return value;
}

export function encodeAnchorLink(
  context: Context,
  base: string,
  anchor: DocumentAnchor,
  view?: Payload["view"],
): string {
  const payload = validate(
    checkShape({
      v: 1,
      paper: context.tree.paperId,
      base,
      anchor,
      ...(view ? { view } : {}),
    }),
    context,
    true,
  );
  const url = prefix + Buffer.from(canonical(payload), "utf8").toString("base64url");
  if (url.length > maxBytes) budgetError();
  return url;
}

/** 解码 URL 并检查字段；锚点与正文、译文的对应关系由调用方继续验证。 */
export function parseAnchorLinkPayload(url: string) {
  if (url.length > maxBytes) budgetError();
  if (!url.startsWith(prefix)) throw new Error("不支持的文本锚点协议或版本。");
  const encoded = url.slice(prefix.length);
  if (!/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error("文本锚点编码无效。");
  const bytes = Buffer.from(encoded, "base64url");
  if (bytes.toString("base64url") !== encoded) throw new Error("文本锚点编码无效。");
  const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  const payload = checkShape(value);
  if (payload.anchor.kind !== "range" && !payload.snapshot) throw new Error("文本锚点缺少内容快照。");
  return payload;
}

export function verifyAnchorLinkPayload(context: Context, payload: Payload, checkSnapshot = true) {
  return validate(payload, context, false, checkSnapshot);
}

export function decodeAnchorLink(context: Context, url: string) {
  return verifyAnchorLinkPayload(context, parseAnchorLinkPayload(url));
}
