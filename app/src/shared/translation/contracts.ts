import { francAll } from "franc-min";
import type { DocumentTree } from "../document/tree.js";

export type TranslationLanguage = "en" | "zh";
export type TranslationSource = TranslationLanguage | "other";

export function isTranslationLanguage(value: unknown): value is TranslationLanguage {
  return value === "en" || value === "zh";
}

type InlinePart = DocumentTree["sentences"][string]["content"][number];

interface TranslationSentenceContent {
  sentenceId: string;
  content: InlinePart[];
}

export interface TranslationUnitContent {
  unitId: string;
  sentences: TranslationSentenceContent[];
}

/** 译文行内片段：atom 只引用原 ID，内部结构由原文树权威提供。 */
export type TranslationInlinePart = TranslationUnitContent["sentences"][number]["content"][number];

export type TranslationSentenceStatus = "ready" | "gap" | "stale";

/** 已提交译文的 generator 事实；不含 API key、代理或机器配置。 */
export interface TranslationGenerator {
  provider: string;
  service?: string;
  serviceFingerprint?: string;
  model: string;
  promptVersion: number;
  schemaVersion: number;
  /** crd.7 起记录的规范化版本；旧侧车缺省仍合法。 */
  normalizationVersion?: number;
}

/** 提交时原句引用的 atom 完整快照：stale 展示与 quote 只从此重建，
 * 不再依赖当前树仍存在同 ID atom。缺省（旧格式）回退当前树 atom，仅适用于未变 atom。 */
export type TranslationAtomSnapshot = DocumentTree["atoms"][string];

/** 磁盘单元文件（units/<unitId>.<generation>.json）：只保存完整通过校验的 ready 句。
 * stale/gap 是读取时对照当前原文推导的投影状态，不回写单元文件。
 * generator 与 atom 快照是句级事实：merge 只替换目标句，kept 句保留原事实。 */
export interface TranslationUnitFile {
  formatVersion: 1;
  unitId: string;
  sentences: Array<{
    sentenceId: string;
    sourceSha256: string;
    translationSha256: string;
    content: TranslationInlinePart[];
    generator: TranslationGenerator;
    /** 译文引用的 atom 完整快照（提交时原树事实）；旧格式缺省。 */
    atoms?: TranslationAtomSnapshot[];
  }>;
}

export interface TranslationUnitIndexEntry {
  unitId: string;
  file: string;
  logicalBytes: number;
  sentences: Array<{
    sentenceId: string;
    sourceSha256: string;
    translationSha256: string;
    generator: TranslationGenerator;
  }>;
}

/** index.json：此语言当前投影的唯一指针；未引用文件不是当前译文。 */
export interface TranslationIndex {
  formatVersion: 1;
  baseRevision: string;
  language: TranslationLanguage;
  translationRevision: string;
  logicalContentBytes: number;
  units: TranslationUnitIndexEntry[];
  /** 迁移保留的失效诊断（removed/split/merge 旧译文）；可选，缺省为空。 */
  retired?: TranslationRetiredEntry[];
  /** 论文标题元数据译文（不制造新正文 unit）；可选，旧格式缺省。 */
  paperTitle?: TranslationPaperTitleEntry;
  /** 标题/raw 元数据 section 文件条目；可选，旧格式缺省。 */
  sections?: TranslationSectionIndexEntry[];
}

/** 失效诊断条目（SPEC-translation §7）：removed/split/merge 的旧译文只保留于此，
 * 不挂到相似或相邻新句；随迁移 index 持久化，离线重开一致。 */
export interface TranslationRetiredEntry {
  sentenceId: string;
  unitId: string;
  reason: "removed" | "split" | "merged";
  /** 旧原句可读摘录（document-core 同一口径，上限 500 码点）。 */
  excerpt: string;
  content: TranslationInlinePart[];
  generator: TranslationGenerator;
}

/** 标题/raw 元数据译文状态（SPEC §3.4/§3.7/§7）：与句子同口径的三态。 */
interface TranslationMetaProjection {
  status: TranslationSentenceStatus;
  generator?: TranslationGenerator;
  /** 当前原文标题或 raw 安全文本（stale 时是最新原文，可对照旧译文）。 */
  source: string;
  /** 已提交译文文本；gap 为 null。 */
  content: string | null;
  staleReason?: "source-changed";
}

export interface TranslationRawProjection extends TranslationMetaProjection {
  blockId: string;
}

/** 磁盘 section 文件（sections/<sectionId>.<generation>.json）：标题与 raw 文本译文。
 * 每代不可变版本化文件名；无标题 section 不落盘，raw 只存安全文本投影。 */
export interface TranslationSectionFile {
  formatVersion: 1;
  sectionId: string;
  title: {
    source: string;
    sourceSha256: string;
    content: string;
    translationSha256: string;
    generator: TranslationGenerator;
  } | null;
  rawBlocks: Array<{
    blockId: string;
    source: string;
    sourceSha256: string;
    content: string;
    translationSha256: string;
    generator: TranslationGenerator;
  }>;
}

export interface TranslationSectionIndexEntry {
  sectionId: string;
  file: string;
  logicalBytes: number;
}

/** index.json 的论文标题元数据；缺省表示未提交。 */
export interface TranslationPaperTitleEntry {
  source: string;
  sourceSha256: string;
  content: string;
  translationSha256: string;
  generator: TranslationGenerator;
}

/** 主进程读取路径输出的只读投影：状态已对照当前原文树推导。 */
interface TranslationSentenceProjection {
  sentenceId: string;
  status: TranslationSentenceStatus;
  /** null 只用于 gap；stale 保留旧译文内容。 */
  content: TranslationInlinePart[] | null;
  /** 提交时原句内容摘要（含引用 atom 内容）；stale 仍是旧原句摘要；gap 为 null。 */
  sourceSha256: string | null;
  /** 提交时译文逻辑内容摘要；gap 为 null。 */
  translationSha256: string | null;
  /** 提交该句的 generator 事实；gap 为 null。 */
  generator: TranslationGenerator | null;
  /** stale 句译文引用的旧 atom 快照；缺省（旧格式）回退当前树 atom。 */
  atoms?: TranslationAtomSnapshot[];
  staleReason?: "source-changed";
}

export interface TranslationUnitProjection {
  unitId: string;
  sentences: TranslationSentenceProjection[];
}

export interface TranslationProjection {
  baseRevision: string;
  language: TranslationLanguage;
  /** null 表示尚无已提交 index；gap 不触发阻塞阅读的恢复。 */
  translationRevision: string | null;
  /** 确定性源语言判断；无法确定时为 null，不创建翻译任务。 */
  sourceLanguage: TranslationLanguage | null;
  units: TranslationUnitProjection[];
  /** 任务记录事实（task.json）：pending/failed 不冒充 ready；无记录为 null。 */
  task: { status: "running" | "finished"; gaps: Array<{ unitId: string; diagnostic: string }> } | null;
  /** 迁移保留的失效诊断；无已提交 index 或无退役句时省略。 */
  retired?: TranslationRetiredEntry[];
  /** 论文标题元数据译文投影；来源无标题或未提交时省略。 */
  paperTitle?: TranslationMetaProjection;
  /** 有标题 section 的标题译文投影（无标题 section 不出现）。 */
  sections?: Array<TranslationMetaProjection & { sectionId: string }>;
  /** raw block 安全文本译文投影；无 raw block 时省略。 */
  rawBlocks?: TranslationRawProjection[];
  /** 该 root＋baseRevision＋language 是否有在途任务（主进程 activeTasks 权威）；
   * renderer 以此落定 busy，不依赖 invoke 生命周期。缺省（旧格式/离线）为 false。 */
  running?: boolean;
  activeModel?: Pick<Required<TranslationGenerator>, "service" | "serviceFingerprint" | "model">;
}

const englishProse = new Set(
  `is are was were has have we it our this that these those which their
   show propose present describe compare examine introduce investigate evaluate demonstrate`.split(/\s+/),
);
const englishWords = new Set([
  ...englishProse,
  ...`a an as at be by for in of on or to the and with from one first english
   study studies paper research results methods approach using new`.split(/\s+/),
]);

const quotedText = /«[^»]*»|“[^”]*”|"[^"]*"|‘[^’]*’|(?<!\p{L})'[^']*'(?!\p{L})/gu;
const englishTitle =
  /\b[A-Z][A-Za-z-]*(?:\s+(?:(?:of|on|in|to|the|and|or|for|by|as|with|from|at|a|an)\s+)*[A-Z][A-Za-z-]*)+\b/g;

function isEnglish(texts: string[]) {
  const length = texts.reduce((total, text) => total + text.length + 1, 0);
  const excerptLength = 512;
  const stride = Math.max(excerptLength, Math.ceil(length / 4));
  let sample = "";
  let offset = 0;
  for (const text of texts) {
    for (let start = Math.floor(offset / stride) * stride; start < offset + text.length; start += stride) {
      const end = start + excerptLength - offset;
      if (end > 0) sample += " " + text.slice(Math.max(0, start - offset), end);
    }
    offset += text.length + 1;
  }
  const prose = sample.replace(quotedText, " ").replace(englishTitle, " ").trim();
  const [best, second] = francAll(prose);
  const short = prose.length < 100;
  if (best[0] !== "eng" && !(short && second?.[0] === "eng" && second[1] >= 0.9)) return false;
  const words = prose.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (short && !words.some((word, index) => englishProse.has(word) || (index < 3 && englishWords.has(word))))
    return false;
  return new Set(words.filter((word) => englishWords.has(word))).size >= 2;
}

export function detectSourceLanguage(tree: DocumentTree): TranslationLanguage | null {
  let cjk = 0;
  let latin = 0;
  let other = 0;
  const texts: string[] = [];
  for (const sentence of Object.values(tree.sentences)) {
    for (const part of sentence.content) {
      if (part.kind !== "text") continue;
      texts.push(part.text);
      for (const character of part.text) {
        const code = character.codePointAt(0)!;
        if (code >= 0x4e00 && code <= 0x9fff) cjk++;
        else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) latin++;
        else if (/\p{Letter}/u.test(character)) other++;
      }
    }
  }
  const total = cjk + latin;
  if (total < 20 || other > total / 10) return null;
  if (cjk / total >= 0.3) return "zh";
  return isEnglish(texts) ? "en" : null;
}
