import Type from "typebox";
import { IdSchema } from "./document/anchor.js";
import type { PdfSource } from "./contracts.js";

export const pdfReferenceDirectory = ".paper30min/pdf-references";
const facts = {
  sourceSnapshotId: IdSchema,
  sha256: Type.String({ pattern: "^[0-9a-f]{64}$" }),
};
export const PdfReferenceSchema = Type.Union([
  Type.Object({ ...facts, kind: Type.Literal("original"), originalId: IdSchema }, { additionalProperties: false }),
  Type.Object(
    { ...facts, kind: Type.Literal("arxiv"), canonicalId: Type.String(), originalId: Type.Optional(IdSchema) },
    { additionalProperties: false },
  ),
  Type.Object(
    { ...facts, kind: Type.Literal("local"), name: Type.String({ minLength: 1, pattern: "^[^/\\\\]+$" }) },
    { additionalProperties: false },
  ),
]);
export type PdfReference = Type.Static<typeof PdfReferenceSchema>;
export type PreparedPdfReference = { reference: PdfReference; source: PdfSource };
export type PdfReferenceChoice = { kind: "auto" } | { kind: "local"; source?: string };

export function referencePath(reference: PdfReference) {
  return reference.kind !== "local" && reference.originalId
    ? `sources/${reference.originalId}/paper.pdf`
    : `${pdfReferenceDirectory}/${reference.sha256}.pdf`;
}

export function referenceLabel(reference: PdfReference) {
  switch (reference.kind) {
    case "local":
      return `自选 PDF · ${reference.name}`;
    case "arxiv":
      return `arXiv ${reference.canonicalId}`;
    case "original":
      return "同源 PDF";
  }
}
