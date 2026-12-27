import type {
  ProjectCommand,
  ProjectQuery,
  TranslationRetranslateScope,
  TranslationStartCommandResult,
} from "../../shared/contracts";
import type { DocumentTree } from "../../shared/document/tree";
import type { ReaderProjection } from "../../shared/reader/projection";
import {
  buildTranslationUnitViews,
  readerProjectionUnits,
  type TranslationUnitView,
} from "../../shared/reader/translation-view";
import {
  detectSourceLanguage,
  isTranslationLanguage,
  type TranslationLanguage,
  type TranslationProjection,
  type TranslationSentenceStatus,
  type TranslationSource,
} from "../../shared/translation/contracts";

type Read = Extract<ProjectQuery, { type: "coreTranslationRead" }>;
type Stop = Extract<ProjectCommand, { type: "coreTranslationStop" }>;
type Generate = Extract<ProjectCommand, { type: "coreTranslationStart" }>;
type Maintenance = Extract<
  ProjectCommand,
  { type: "coreTranslationFillGaps" | "coreTranslationUpdateStale" | "coreTranslationRetranslate" }
>;
type Run = Generate | Maintenance;
export type TranslationRequest = Read | Stop | Run;
type Document = Pick<Read, "root" | "revisionId"> & { tree: DocumentTree; projection: ReaderProjection };

interface TranslationView {
  projection: TranslationProjection;
  units: TranslationUnitView[];
  gaps: number;
  stale: number;
  total: number;
}

function project(source: ReaderProjection, projection: TranslationProjection): TranslationView {
  const units = buildTranslationUnitViews(readerProjectionUnits(source), projection);
  let gaps = 0;
  let stale = 0;
  let total = 0;
  const count = ({ status }: { status: TranslationSentenceStatus }) => {
    total++;
    if (status === "gap") gaps++;
    else if (status === "stale") stale++;
  };
  for (const unit of units) for (const sentence of unit.sentences) count(sentence);
  if (projection.paperTitle) count(projection.paperTitle);
  projection.sections?.forEach(count);
  projection.rawBlocks?.forEach(count);
  return { projection, units, gaps, stale, total };
}

function progress(command: Run) {
  const language = command.language === "zh" ? "中文" : "英文";
  switch (command.type) {
    case "coreTranslationStart":
      return `正在生成${language}译文（可能产生模型费用）…`;
    case "coreTranslationFillGaps":
      return `正在补译${language}缺口（可能产生模型费用）…`;
    case "coreTranslationUpdateStale":
      return "正在更新过期译文（可能产生模型费用）…";
    case "coreTranslationRetranslate":
      return command.scope.kind === "full" ? "正在全文重译（可能产生模型费用）…" : "正在重译单元（可能产生模型费用）…";
  }
}

function outcome(command: Run, result: TranslationStartCommandResult): string {
  if (!result.projection) return "翻译任务未启动：正文尚未发布或已有同语言任务。";
  if (result.status === "skipped" && result.reason === "revision-changed")
    return command.type === "coreTranslationStart"
      ? "正文已更新，本次未启动翻译；请按新正文重新切换语言。"
      : "正文已更新，重译未执行；请按新正文重新发起重译。";
  if (command.type === "coreTranslationStart") {
    const gaps =
      result.status === "finished"
        ? result.units.filter((unit) => unit.status === "gap").length
        : result.projection.task?.gaps.length;
    return gaps ? `译文已渐进发布；${gaps} 个单元暂为缺口，可稍后补译。` : "";
  }
  if (result.status === "skipped") {
    if (command.type === "coreTranslationFillGaps") return "没有需要补译的缺口。";
    if (command.type === "coreTranslationUpdateStale") return "没有需要更新的过期译文。";
    return "没有可重译的内容。";
  }
  const failed = result.units.filter((unit) => unit.status === "gap" && unit.unitId !== "meta").length;
  const meta = result.units.some((unit) => unit.status === "gap" && unit.unitId === "meta");
  const note = `${failed ? `${failed} 个单元` : ""}${failed && meta ? "与" : ""}${meta ? "标题或原始文本" : ""}`;
  switch (command.type) {
    case "coreTranslationFillGaps":
      return note ? `补译完成，仍有 ${note}缺口，可检查模型后重试。` : "缺口补译完成。";
    case "coreTranslationUpdateStale":
      return note ? `过期译文更新完成；${note}更新失败，旧译文继续以过期显示。` : "过期译文已更新。";
    case "coreTranslationRetranslate":
      if (note) return `重译完成；${note}重译失败，旧译文保留。`;
      return command.scope.kind === "full" ? "全文重译完成。" : "单元重译完成。";
  }
}

/** 每次选择只授权一次按需生成。刷新替换读取凭据，不替换选择；命令和读取均以本次请求对象认领回执。 */
export class TranslationSession {
  private source: Document | null = null;
  private detectedLanguage: TranslationLanguage | null = null;
  private sourceLanguage?: TranslationSource;
  private language: TranslationLanguage | null = null;
  private view: TranslationView | null = null;
  private latest: Read | null = null;
  private intent: "switch" | Stop | Run | null = null;
  private queue: Maintenance[] = [];
  private notice = "";
  private readonly preparing = new Set<Run>();

  private get blocked() {
    const source = this.sourceLanguage ?? this.detectedLanguage;
    if (!source) return "无法确定原文语言，未启动翻译。请核对原文语言。";
    if (source === "other") return "只支持中文和英文原文，未启动翻译。";
    if (source === this.language) return "目标语言与原文相同，不创建翻译任务。";
    return "";
  }

  private get waiting() {
    const intent = this.intent;
    return (
      intent === "switch" || intent?.type === "coreTranslationStop" || (intent !== null && this.preparing.has(intent))
    );
  }

  snapshot() {
    const running = this.view?.projection.running === true;
    const { intent, waiting } = this;
    let status = this.notice;
    if (intent === "switch") status = "正在读取译文，如需补译可能产生模型费用…";
    else if (intent && intent.type !== "coreTranslationStop" && (waiting || running)) status = progress(intent);
    else if (running && !status)
      status = this.queue.length
        ? "该语言已有翻译任务在运行，动作已排队，可能产生模型费用。"
        : "该语言已有翻译任务在运行，可能产生模型费用。";
    return {
      language: this.language,
      detectedLanguage: this.detectedLanguage,
      sourceLanguage: this.sourceLanguage,
      view: this.view,
      status: status || (this.language && this.view ? this.blocked : ""),
      waiting,
      running,
      canTranslate: !this.blocked,
    };
  }

  private reset() {
    this.latest = null;
    this.intent = null;
    this.view = null;
    this.queue.length = 0;
    this.notice = "";
  }

  document(source: Document | null, sourceLanguage?: TranslationSource) {
    if (source && this.source?.root === source.root && this.source.revisionId === source.revisionId) return;
    if (this.source) {
      const queued = this.queue.length > 0;
      this.reset();
      if (queued) this.notice = "正文已更新：排队的译文动作已取消，请按新正文重新发起。";
    }
    this.source = source;
    this.detectedLanguage = source ? detectSourceLanguage(source.tree) : null;
    this.sourceLanguage = sourceLanguage;
  }

  correctSource(language?: TranslationSource) {
    if (this.waiting || this.view?.projection.running) return;
    this.sourceLanguage = language;
    this.notice = "";
  }

  restore(language: TranslationLanguage | null) {
    this.reset();
    this.language = language;
    return this.source && language ? this.refresh(this.source) : null;
  }

  select(language: TranslationLanguage | null) {
    const read = this.restore(language);
    if (read) this.intent = "switch";
    return read;
  }

  refresh({ root, revisionId }: Pick<Document, "root" | "revisionId">): Read | null {
    if (!this.language || this.source?.root !== root || this.source.revisionId !== revisionId) return null;
    this.latest = { type: "coreTranslationRead", root, revisionId, language: this.language };
    return this.latest;
  }

  private observeRunning() {
    this.notice = "";
    const command = this.intent;
    if (command && command !== "switch" && command.type !== "coreTranslationStop") this.preparing.delete(command);
  }

  private resumeOrStart({ root, revisionId, language }: Read) {
    for (const command of this.preparing) {
      if (command.root === root && command.expectedBaseRevision === revisionId && command.language === language) {
        this.intent = command;
        return null;
      }
    }
    return this.run({ type: "coreTranslationStart", root, language, expectedBaseRevision: revisionId });
  }

  read(request: Read, projection: TranslationProjection) {
    if (request !== this.latest || !this.source) return null;
    if (projection.baseRevision !== request.revisionId || projection.language !== request.language)
      return this.failed(request, "译文与当前正文版本或语言不一致。");
    this.view = project(this.source.projection, projection);
    this.latest = null;
    if (projection.running) this.observeRunning();
    if (this.intent === "switch") {
      this.intent = null;
      if (projection.running) return null;
      if (!this.blocked && this.view.gaps) return this.resumeOrStart(request);
    }
    return this.next();
  }

  maintain(action: "fill-gaps" | "update-stale" | TranslationRetranslateScope) {
    if (!this.source || !this.language || this.blocked) return null;
    const target = { root: this.source.root, expectedBaseRevision: this.source.revisionId, language: this.language };
    const command: Maintenance =
      typeof action === "string"
        ? { ...target, type: action === "fill-gaps" ? "coreTranslationFillGaps" : "coreTranslationUpdateStale" }
        : { ...target, type: "coreTranslationRetranslate", scope: action };
    const duplicate = this.queue.some((queued) => {
      if (queued.type !== "coreTranslationRetranslate") return queued.type === command.type;
      return (
        command.type === "coreTranslationRetranslate" &&
        (queued.scope.kind === "full" ||
          (command.scope.kind === "unit" && queued.scope.unitId === command.scope.unitId))
      );
    });
    if (!duplicate) {
      if (command.type === "coreTranslationRetranslate" && command.scope.kind === "full")
        this.queue = this.queue.filter((queued) => queued.type !== "coreTranslationRetranslate");
      this.queue.push(command);
    }
    return this.next();
  }

  private next(): Run | null {
    if (this.waiting || !this.view || this.view.projection.running) return null;
    const command = this.queue.shift();
    return command ? this.run(command) : null;
  }

  private run(command: Run) {
    if (isTranslationLanguage(this.sourceLanguage)) command.sourceLanguage = this.sourceLanguage;
    this.intent = command;
    this.preparing.add(command);
    this.notice = "";
    return command;
  }

  completed(command: Run, result: TranslationStartCommandResult) {
    const preparing = this.preparing.delete(command);
    if (this.intent !== command || !this.source) return null;
    const { projection } = result;
    if (!projection || projection.baseRevision !== this.source.revisionId || projection.language !== this.language) {
      this.reset();
      this.notice = outcome(command, result);
      return null;
    }
    const settled = result.status === "skipped" && !preparing && !this.view?.projection.running;
    if (!settled) this.view = project(this.source.projection, projection);
    this.intent = null;
    if (result.status === "skipped" && result.reason === "busy") {
      if (command.type !== "coreTranslationStart") this.queue.unshift(command);
      return this.next();
    }
    if (!settled) this.latest = null;
    this.notice = outcome(command, result);
    return this.next();
  }

  stop(): Stop | null {
    if (!this.source || !this.language) return null;
    this.latest = null;
    this.queue.length = 0;
    this.intent = { type: "coreTranslationStop", root: this.source.root, language: this.language };
    return this.intent;
  }

  stopped(command: Stop) {
    if (this.intent !== command || !this.source) return null;
    this.intent = null;
    this.notice = "已停止翻译：未发送批次已取消；已完成的译文保留，在途请求可能已产生费用。";
    return this.refresh(this.source);
  }

  failed(request: TranslationRequest, reason: string): Run | null {
    if (request.type === "coreTranslationRead") {
      if (this.latest !== request) return null;
      this.latest = null;
      if (this.intent === "switch") {
        this.intent = null;
        this.queue.length = 0;
      } else reason = `译文刷新失败：${reason}`;
    } else {
      if (request.type !== "coreTranslationStop") this.preparing.delete(request);
      if (request !== this.intent) return null;
      this.intent = null;
    }
    this.notice = reason;
    return this.next();
  }
}
