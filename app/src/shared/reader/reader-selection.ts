import Type from "typebox";
import { DocumentAnchorSchema, IdSchema, QuoteSnapshotSchema, SelectionRangeSchema } from "../document/anchor.js";

/** Source and translation offsets belong to separate logical text projections. */
export const ReaderSelectionSchema = Type.Object(
  {
    baseRevision: IdSchema,
    originalAnchors: Type.Array(DocumentAnchorSchema, { minItems: 1, maxItems: 256 }),
    view: Type.Union([
      Type.Object({ kind: Type.Literal("source") }, { additionalProperties: false }),
      Type.Object(
        {
          kind: Type.Literal("translation"),
          language: Type.Union([Type.Literal("zh"), Type.Literal("en")]),
          translationRevision: IdSchema,
          ranges: Type.Array(SelectionRangeSchema, { minItems: 1, maxItems: 256 }),
          quote: QuoteSnapshotSchema,
        },
        { additionalProperties: false },
      ),
    ]),
  },
  { additionalProperties: false },
);
export type ReaderSelection = Type.Static<typeof ReaderSelectionSchema>;
