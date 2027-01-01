import type { DocumentTree } from "../../src/shared/document/tree";

const width = 600;
const height = 800;
const left = 40;
const firstBaseline = 760;

function pdfString(text: string) {
  return text.replace(/[\\()]/g, (character) => `\\${character}`);
}

function mappingUuid(group: number, index: number) {
  return `00000000-0000-4000-8000-${group.toString(16).padStart(4, "0")}${index.toString(16).padStart(8, "0")}`;
}

export function mappingPdf(pages: { lines: string[]; rotation?: number }[]): Buffer {
  const kids = pages.map((_, index) => `${4 + index * 2} 0 R`);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  for (const [index, page] of pages.entries()) {
    const rotation = page.rotation ?? 0;
    const lineStep = Math.min(28, Math.floor(firstBaseline / Math.max(1, page.lines.length)));
    const fontSize = Math.min(12, lineStep / 2);
    const rotate = rotation % 360 === 0 ? "" : ` /Rotate ${rotation}`;
    const content = page.lines
      .map(
        (line, row) => `BT /F1 ${fontSize} Tf ${left} ${firstBaseline - row * lineStep} Td (${pdfString(line)}) Tj ET`,
      )
      .join("\n");
    const stream = content.length ? `${content}\n` : "\n";
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + index * 2} 0 R${rotate} >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
    );
  }
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = pdf.length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

export function mappingTree(paperId: string, lines: string[]): DocumentTree {
  const sectionId = mappingUuid(1, 0);
  const unitIds: string[] = [];
  const units: DocumentTree["units"] = {};
  const sentences: DocumentTree["sentences"] = {};
  const blocks: DocumentTree["blocks"] = [];
  for (const [index, line] of lines.entries()) {
    const unitId = mappingUuid(2, index);
    const sentenceId = mappingUuid(3, index);
    unitIds.push(unitId);
    units[unitId] = { id: unitId, sectionId, kind: "paragraph", sentenceIds: [sentenceId] };
    sentences[sentenceId] = { id: sentenceId, unitId, content: [{ kind: "text", text: line }] };
    blocks.push({ id: mappingUuid(4, index), sectionId, kind: "unit", unitId });
  }
  return {
    documentFormatVersion: 1,
    paperId,
    sections: {
      [sectionId]: { id: sectionId, parentSectionId: null, title: "论文", childSectionIds: [], unitIds },
    },
    units,
    sentences,
    atoms: {},
    blocks,
  };
}
