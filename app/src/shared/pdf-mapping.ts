import Type from "typebox";
import { IdSchema } from "./document/anchor.js";

const page = Type.Integer({ minimum: 1, maximum: 1000 });
const coordinate = Type.Number({ minimum: 0 });
const dimension = Type.Number({ exclusiveMinimum: 0 });
const region = Type.Object(
  { page, x: coordinate, y: coordinate, width: dimension, height: dimension },
  { additionalProperties: false },
);
const reason = Type.String({ minLength: 1 });
const regions = Type.Array(region, { minItems: 1 });
const location = Type.Union([
  Type.Object({ kind: Type.Literal("parsed"), regions, textRegions: Type.Optional(regions), reason }),
  Type.Object({ kind: Type.Literal("text"), regions, reason }),
  Type.Object({ kind: Type.Literal("page"), page, reason }),
  Type.Object({
    kind: Type.Literal("ambiguous"),
    pages: Type.Array(page, { minItems: 1 }),
    count: Type.Integer({ minimum: 2 }),
    reason,
  }),
  Type.Object({ kind: Type.Literal("missing"), reason }),
]);
const entry = Type.Object({
  subject: Type.Union([Type.Literal("unit"), Type.Literal("block")]),
  excerpt: Type.String(),
  location,
});

export const MappingEntriesSchema = Type.Record(IdSchema, entry, { additionalProperties: false });
export type PdfLocation = Type.Static<typeof location>;
export type PdfRegion = Type.Static<typeof region>;
export interface PdfMapping {
  key: string;
  revisionId: string;
  entries: Type.Static<typeof MappingEntriesSchema>;
  matched: number;
  total: number;
  cache: "created" | "reused" | "rebuilt" | "unsaved";
  limitation?: string;
}

export function followPermission(local: boolean, { matched, total }: Pick<PdfMapping, "matched" | "total">) {
  if (!local) return "allowed";
  if (!matched) return "manual";
  return matched * 10 < total * 3 ? "confirm" : "allowed";
}
