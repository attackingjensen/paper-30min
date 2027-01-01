import type { PdfEngine } from "@embedpdf/engines/pdfium";
import type { PdfDocumentObject, PdfGlyphObject, PdfPageObject } from "@embedpdf/models";
import type { PdfRegion } from "../../shared/pdf-mapping.js";

const terms = /\p{Script=Han}|(?:(?!\p{Script=Han})[\p{L}\p{N}\p{M}_])+|[^\s]/gu;

export function pdfTermLimit(page: number, pageTerms: number, previousTerms: number) {
  if (pageTerms > 50_000) return `第 ${page} 页超过 5 万词项，无法确认文本唯一性。`;
  if (previousTerms + pageTerms > 5_000_000) return "全篇超过 500 万词项，无法确认文本唯一性。";
}

interface Hit {
  page: number;
  start: number;
  end: number;
  regions: PdfRegion[];
}

interface Pattern {
  phrase: string;
  words: string[];
  anchor: number;
  repeated: boolean;
  pages: number[];
  count: number;
  first?: Hit;
}

function glyphRegions(page: PdfPageObject, text: string, glyphs: PdfGlyphObject[], hit: Hit) {
  const regions: PdfRegion[] = [];
  if (glyphs.length !== text.length) return regions;
  for (let i = hit.start; i < hit.end; i++) {
    if (/\s/u.test(text[i])) continue;
    const glyph = glyphs[i];
    if (!glyph || glyph.isEmpty || glyph.isSpace) return [];
    const { x, y } = glyph.origin;
    const { width, height } = glyph.size;
    if (
      !(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= page.size.width && y + height <= page.size.height)
    )
      return [];
    const line = regions.at(-1);
    if (line && y === line.y && height === line.height && x >= line.x && x <= line.x + line.width + height) {
      line.width = Math.max(line.width, x + width - line.x);
    } else regions.push({ page: hit.page, x, y, width, height });
  }
  return regions;
}

export class PdfTextIndex {
  private readonly patterns = new Map<string, Pattern>();
  private readonly byAnchor = new Map<string, Pattern[]>();

  add(text: string) {
    const words = text.match(terms);
    if (!words || !/[\p{L}\p{N}]/u.test(text)) return;
    const phrase = text.replace(/\s+/gu, " ");
    const existing = this.patterns.get(phrase);
    if (existing) {
      existing.repeated = true;
      return existing;
    }
    let anchor = 0;
    for (let i = 1; i < words.length; i++) if (words[i].length > words[anchor].length) anchor = i;
    const pattern: Pattern = { phrase, words, anchor, repeated: false, pages: [], count: 0 };
    this.patterns.set(phrase, pattern);
    const list = this.byAnchor.get(words[anchor]);
    if (list) list.push(pattern);
    else this.byAnchor.set(words[anchor], [pattern]);
    return pattern;
  }

  async scan(engine: PdfEngine<Buffer>, doc: PdfDocumentObject) {
    let total = 0;
    for (const page of doc.pages) {
      const number = page.index + 1;
      const text = await engine
        .extractText(doc, [page.index])
        .toPromise()
        .catch(() => null);
      if (text === null) return `第 ${number} 页文本读取失败，无法确认文本唯一性。`;
      const words: string[] = [];
      const offsets: number[] = [];
      for (const match of text.matchAll(terms)) {
        const limit = pdfTermLimit(number, words.length + 1, total);
        if (limit) return limit;
        words.push(match[0]);
        offsets.push(match.index);
      }
      total += words.length;
      const candidates: Pattern[] = [];
      for (const [i, word] of words.entries()) {
        const patterns = this.byAnchor.get(word);
        if (!patterns) continue;
        for (const pattern of patterns) {
          const start = i - pattern.anchor;
          const last = start + pattern.words.length - 1;
          if (start < 0 || last >= words.length || !pattern.words.every((term, j) => term === words[start + j]))
            continue;
          const end = offsets[last] + words[last].length;
          if (text.slice(offsets[start], end).replace(/\s+/gu, " ") !== pattern.phrase) continue;
          if (pattern.pages.at(-1) !== number) pattern.pages.push(number);
          if (++pattern.count !== 1) continue;
          pattern.first = { page: number, start: offsets[start], end, regions: [] };
          candidates.push(pattern);
        }
      }
      if (page.rotation || !candidates.some((pattern) => pattern.count === 1 && !pattern.repeated)) continue;
      const glyphs = await engine
        .getPageGlyphs(doc, page)
        .toPromise()
        .catch(() => null);
      if (!glyphs) continue;
      for (const pattern of candidates) {
        if (pattern.first && pattern.count === 1 && !pattern.repeated)
          pattern.first.regions = glyphRegions(page, text, glyphs, pattern.first);
      }
    }
  }
}

export type PdfTextMatch = Pick<Pattern, "first" | "pages" | "count" | "repeated">;
