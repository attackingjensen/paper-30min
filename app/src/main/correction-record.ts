import Type from "typebox";
import Schema from "typebox/schema";
import { IdSchema as id } from "../shared/document/anchor.js";
import { AssetReferenceSchema as asset, FigureBlockSchema } from "../shared/document/tree.js";

const strict = { additionalProperties: false };
const text = Type.String();
const required = Type.String({ minLength: 1 });
const digest = Type.String({ pattern: "^[0-9a-f]{64}$" });
const count = Type.Integer({ minimum: 0 });
const positive = Type.Integer({ minimum: 1 });
const optionalCount = Type.Union([count, Type.Null()]);
const identity = {
  projectId: id,
  paperId: id,
  revisionId: id,
  sourceSnapshotId: id,
  sessionId: required,
  taskId: required,
};
const file = { path: required, fileSha256: digest };

const coverage = Type.Union([
  Type.Object(
    {
      ...file,
      method: Type.Literal("html-text"),
      arxivVersion: required,
      range: Type.Object({ unit: Type.Literal("utf16"), start: count, end: positive, total: positive }, strict),
    },
    strict,
  ),
  Type.Object({ ...file, method: Type.Literal("asset-visual"), arxivVersion: required, mime: required }, strict),
  Type.Object(
    {
      ...file,
      method: Type.Literal("pdf-page"),
      pdfSnapshotId: id,
      page: positive,
      pageCount: positive,
      width: positive,
      height: positive,
      scale: Type.Number({ exclusiveMinimum: 0 }),
    },
    strict,
  ),
]);
const evidence = Type.Object({ ...identity, evidenceId: id, contentSha256: digest, coverage }, strict);
const edit = Type.Union([
  Type.Object({ type: Type.Literal("unit-text"), unitId: id, expected: text, text }, strict),
  Type.Object(
    {
      type: Type.Literal("unit-merge"),
      unitIds: Type.Array(id, { minItems: 2, uniqueItems: true }),
      expected: Type.Array(text),
    },
    strict,
  ),
  Type.Object({ type: Type.Literal("unit-move"), unitId: id, beforeUnitId: id }, strict),
  Type.Object({ type: Type.Literal("unit-move"), unitId: id, afterUnitId: id }, strict),
  Type.Object({ type: Type.Literal("figure-asset"), blockId: id, asset }, strict),
]);
const change = Type.Object(
  {
    title: required,
    before: text,
    after: text,
    images: Type.Optional(Type.Object({ figure: FigureBlockSchema, replacement: asset }, strict)),
  },
  strict,
);
const title = Type.Object(
  { sectionId: id, language: Type.Union([Type.Literal("zh"), Type.Literal("en")]), title: text },
  strict,
);
const reference = Type.Object(
  {
    id,
    text,
    targetUnitId: Type.Union([id, Type.Null()]),
    kind: Type.Union([Type.Literal("citation"), Type.Literal("cross-reference"), Type.Literal("footnote-reference")]),
  },
  strict,
);
const impact = Type.Object(
  {
    anchors: count,
    annotations: optionalCount,
    translatedSentences: optionalCount,
    verifications: optionalCount,
    removedTitleTranslations: Type.Optional(Type.Union([Type.Array(title), Type.Null()])),
    redirectedReferences: Type.Optional(Type.Array(reference)),
  },
  strict,
);
const candidate = Type.Object(
  {
    identity: Type.Object(identity, strict),
    baseline: digest,
    snapshot: digest,
    baseRevision: id,
    revisionId: id,
    edit,
    change,
    impact,
    evidence: Type.Array(evidence, { maxItems: 1000 }),
  },
  strict,
);
const decision = Type.Object(
  { status: Type.Union([Type.Literal("rejected"), Type.Literal("failed")]), reason: required },
  strict,
);
export const correctionRecord = Schema.Compile(Type.Object({ candidate, decision: Type.Optional(decision) }, strict));
export const correctionReceipt = Schema.Compile(Type.Object({ candidateId: digest, impact }, strict));
