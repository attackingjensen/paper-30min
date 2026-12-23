// 翻译任务编排（SPEC-translation §1/§4/§6/§8，paper-30min-crd.2/crd.3/crd.5）：
// 按需启动、逐单元原子发布、首轮失败自动补试一次、恢复不重复提交。
// 任务只处理 gap，不自动覆盖 ready/stale；对已有 unit 的补译/stale 更新以句为
// 最小提交（初次 generate 保持 unit 原子）；同会话同指纹自动尝试（含用户停止）
// 最多一次。同一 baseRevision＋language 只运行一个任务；任务固定开始时的模型配置。
// current 推进或用户停止即中止旧任务并停止调度新批次；已完成结果只写旧 revision
// 侧车，再经 changeset 迁移继承，不直写新 current。
import { buildReaderProjection } from "../../shared/reader/projection.js";
import { readerProjectionUnits } from "../../shared/reader/translation-view.js";
import type { DocumentTree } from "../../shared/document/tree.js";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import type { TranslationRetranslateScope, TranslationStartCommandResult } from "../../shared/contracts.js";
import {
  detectSourceLanguage,
  type TranslationLanguage,
  type TranslationProjection,
  type TranslationUnitContent,
} from "../../shared/translation/contracts.js";

import { openProject, readRevisionDocument } from "../project-core.js";
import type { ModelConfig } from "../agent-settings.js";
import { createTranslationModelSession } from "./model-request.js";
import {
  commitTranslationMeta,
  commitTranslationUnit,
  readPaperTitle,
  readTranslationProjection,
  readTranslationTaskRecord,
  translationMetaSources,
  translationSentenceDigests,
  writeTranslationTaskRecord,
} from "./store.js";
import { createTranslationMetaInput, parseTranslationMetaOutput, type TranslationMetaSources } from "./model-io.js";
import { runTranslationTask } from "./task.js";
import { createTranslationResponseCache, translationCacheKey } from "./response-cache.js";

/** 全部可读单元（正文、表格单元、图注、脚注、参考文献），按 blocks 阅读顺序。 */
export function translationSourceUnits(tree: DocumentTree) {
  return readerProjectionUnits(buildReaderProjection(tree));
}

type TranslationRunMode = "generate" | "fill-gaps" | "update-stale" | "retranslate";

export interface TranslationRunInput {
  root: string;
  language: TranslationLanguage;
  config: ModelConfig;
  /** generate：按需生成（只处理 gap）；fill-gaps：手动补译；update-stale：显式更新过期译文；
   * retranslate：强制重译（ready/stale/gap 全部目标句，逐单元原子替换）。 */
  mode?: TranslationRunMode;
  /** retranslate 必填；其他模式忽略。 */
  scope?: TranslationRetranslateScope;
  /** retranslate 必填：确认/发起时看到的 current；执行前复核，已推进即拒绝。 */
  expectedBaseRevision?: string;
  signal?: AbortSignal;
  onPhase?: (phase: "running" | "committing") => void;
  /** 每次 index 原子推进后通知（worker → 主进程 → renderer 渐进刷新）。 */
  onCommitted?: () => void;
}

export type TranslationRunResult = TranslationStartCommandResult;

/** 已提交且与当前原句摘要一致的单元→句子集合（恢复跳过依据）。 */
function committedSentenceMap(projection: TranslationProjection): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const unit of projection.units) {
    const ready = unit.sentences.filter((sentence) => sentence.status === "ready");
    if (ready.length > 0) map.set(unit.unitId, new Set(ready.map((sentence) => sentence.sentenceId)));
  }
  return map;
}

interface ActiveTranslationTask {
  root: string;
  language: TranslationLanguage;
  baseRevision?: string;
  controller: AbortController;
  done: Promise<void>;
}

const activeTasks = new Set<ActiveTranslationTask>();

function isRunning(root: string, baseRevision: string, language: TranslationLanguage) {
  return Array.from(activeTasks).some(
    (task) => task.root === root && task.baseRevision === baseRevision && task.language === language,
  );
}

/** 在途任务事实（renderer busy 的权威来源）：停止等待落定后即为 false。
 * root 与登记同口径规范化（Windows 短路径/联接不得漏判 busy）。 */
export async function hasActiveTranslationTask(
  root: string,
  baseRevision: string,
  language: TranslationLanguage,
): Promise<boolean> {
  const canonical = await fs.realpath(root).catch(() => root);
  return isRunning(canonical, baseRevision, language);
}

/** 自动尝试指纹唯一构造口径（启动／停止／持久化共用）：正文 gap＋meta 目标。 */
function autoAttemptFingerprint(input: {
  root: string;
  baseRevision: string;
  language: TranslationLanguage;
  model: string;
  gaps: Array<{ unitId: string; sentenceIds: string[] }>;
  meta: (TranslationMetaSources & { targetStatus: "gap" | "stale" }) | null;
}): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

/** 打开缺口自动尝试的会话指纹登记：同 root＋baseRevision＋language＋model＋gap 内容
 * 在实际开始自动网络尝试时登记（与是否存在已提交 index 解耦），最多自动一次；
 * 用户停止同样登记。手动补译与显式 stale 更新不受此限制。 */
const autoFillFingerprints = new Set<string>();

/** 退出和用户停止只等待命令接受时已存在的任务，避免误停随后发起的手动补译。 */
export async function settleTranslationTasks(): Promise<void> {
  const tasks = Array.from(activeTasks);
  for (const task of tasks) task.controller.abort();
  await Promise.all(tasks.map((task) => task.done));
}

export async function stopTranslationTasks(root: string, language: TranslationLanguage): Promise<void> {
  const tasks = Array.from(activeTasks).filter((task) => task.language === language);
  const canonical = fs.realpath(root);
  const stopping = tasks.map(async (task) => {
    if (task.root !== root) {
      const target = await canonical;
      const taskRoot = task.baseRevision ? task.root : await fs.realpath(task.root).catch(() => task.root);
      if (taskRoot !== target) return;
    }
    task.controller.abort("user-stop");
    await task.done;
  });
  await Promise.all([canonical, ...stopping]);
}

export async function runProjectTranslation(input: TranslationRunInput): Promise<TranslationRunResult> {
  const { promise: done, resolve } = Promise.withResolvers<void>();
  const controller = new AbortController();
  const signal = input.signal ? AbortSignal.any([controller.signal, input.signal]) : controller.signal;
  const task: ActiveTranslationTask = { root: input.root, language: input.language, controller, done };
  activeTasks.add(task);
  try {
    return await executeTranslation(input, task, signal);
  } finally {
    activeTasks.delete(task);
    resolve();
  }
}

async function executeTranslation(
  input: TranslationRunInput,
  task: ActiveTranslationTask,
  signal: AbortSignal,
): Promise<TranslationRunResult> {
  const opened = await openProject(input.root);
  if (!opened.currentRevision) return { status: "skipped", reason: "no-current", projection: null };
  const baseRevision = opened.currentRevision.revisionId;
  // 启动授权绑定发起时的 revision（重译必填，其余可选）：正文已推进即拒绝，
  // 不产生任何请求，也不把旧视图的启动落到新 revision（SPEC §6.7/§8.4/§8.8）。
  if (input.expectedBaseRevision !== undefined && input.expectedBaseRevision !== baseRevision) {
    const projection = await readTranslationProjection(opened.root, baseRevision, input.language);
    return { status: "skipped", reason: "revision-changed", projection };
  }
  if (input.mode === "retranslate" && input.expectedBaseRevision === undefined)
    throw new Error("强制重译必须携带确认时的 expectedBaseRevision。");
  if (isRunning(opened.root, baseRevision, input.language)) {
    // 已有任务在途：返回当前投影（running=true），renderer 据此保持 busy 与
    // 渐进刷新，不得把显式动作悬挂在无投影的 skipped 上。
    const projection = await readTranslationProjection(opened.root, baseRevision, input.language);
    return { status: "skipped", reason: "busy", projection: { ...projection, running: true } };
  }

  task.root = opened.root;
  task.baseRevision = baseRevision;
  const root = opened.root;
  const mode = input.mode ?? "generate";
  // 重译必须携带显式合法范围：缺失或未知判别字段一律拒绝，不退化为其他语义。
  if (
    mode === "retranslate" &&
    input.scope?.kind !== "full" &&
    !(input.scope?.kind === "unit" && input.scope.unitId.length > 0)
  )
    throw new Error("强制重译必须指定 unit 或 full 范围。");
  const tree = await readRevisionDocument(root, baseRevision, "document");
  const sourceLanguage = detectSourceLanguage(tree);
  const before = await readTranslationProjection(root, baseRevision, input.language);
  const projectionWithSource = { ...before, sourceLanguage };
  if (!sourceLanguage) return { status: "skipped", reason: "unknown-language", projection: projectionWithSource };
  if (sourceLanguage === input.language)
    return { status: "skipped", reason: "same-language", projection: projectionWithSource };

  const units = translationSourceUnits(tree);
  const paperTitle = await readPaperTitle(root, baseRevision);
  const metaSources = translationMetaSources(tree, paperTitle);
  const committed = committedSentenceMap(before);
  const statusByUnit = new Map(
    before.units.map((unit) => [
      unit.unitId,
      new Map(unit.sentences.map((sentence) => [sentence.sentenceId, sentence.status])),
    ]),
  );
  // 目标句筛选：generate/fill-gaps 只处理 gap（stale/ready 不自动覆盖）；
  // update-stale 只处理 stale。未提交单元的全部句子都是 gap。
  // retranslate（SPEC §8.4–8.5）：范围内全部句子都是目标（含 ready/stale），
  // 逐单元原子替换；unit 范围只覆盖该单元，full 覆盖全部单元。
  const targetStatus = mode === "update-stale" ? "stale" : "gap";
  const retranslateUnitId = mode === "retranslate" && input.scope?.kind === "unit" ? input.scope.unitId : null;
  if (retranslateUnitId !== null && !tree.units[retranslateUnitId])
    throw new Error(`重译单元不存在于 current 树：${retranslateUnitId}。`);
  const targets = units
    .filter((unit) => mode !== "retranslate" || input.scope?.kind === "full" || unit.unitId === retranslateUnitId)
    .map((unit) => {
      if (mode === "retranslate") return unit;
      const statuses = statusByUnit.get(unit.unitId);
      const sentences = unit.sentences.filter(
        (sentence) => (statuses?.get(sentence.sentenceId) ?? "gap") === targetStatus,
      );
      return { ...unit, sentences };
    })
    .filter((unit) => unit.sentences.length > 0);
  // 元数据目标与正文同口径：只请求目标状态（gap 或 stale）的标题/raw，
  // 非目标（ready 或另一状态）不重译、不覆盖其内容与 generator 事实。
  // retranslate：full 覆盖全部元数据；unit 覆盖论文标题与该单元所在 section 的标题/raw。
  function selectMeta(projection: TranslationProjection): TranslationMetaSources {
    const sectionStatus = new Map((projection.sections ?? []).map((section) => [section.sectionId, section.status]));
    const rawStatus = new Map((projection.rawBlocks ?? []).map((raw) => [raw.blockId, raw.status]));
    const retranslateSectionId = retranslateUnitId !== null ? (tree.units[retranslateUnitId]?.sectionId ?? null) : null;
    const blockSectionById = new Map(tree.blocks.map((block) => [block.id, block.sectionId]));
    return mode === "retranslate"
      ? {
          paperTitle: metaSources.paperTitle,
          sections: metaSources.sections.filter(
            (section) => input.scope?.kind === "full" || section.sectionId === retranslateSectionId,
          ),
          rawBlocks: metaSources.rawBlocks.filter((raw) => {
            if (input.scope?.kind === "full") return true;
            return blockSectionById.get(raw.blockId) === retranslateSectionId;
          }),
        }
      : {
          paperTitle:
            metaSources.paperTitle !== null && (projection.paperTitle?.status ?? "gap") === targetStatus
              ? metaSources.paperTitle
              : null,
          sections: metaSources.sections.filter(
            (section) => (sectionStatus.get(section.sectionId) ?? "gap") === targetStatus,
          ),
          rawBlocks: metaSources.rawBlocks.filter((raw) => (rawStatus.get(raw.blockId) ?? "gap") === targetStatus),
        };
  }
  const metaTargets = selectMeta(before);
  const metaNeedsWork =
    metaTargets.paperTitle !== null || metaTargets.sections.length > 0 || metaTargets.rawBlocks.length > 0;
  if (targets.length === 0 && !metaNeedsWork)
    return { status: "skipped", reason: "already-generated", projection: projectionWithSource };

  const selected = input.config.models.find((model) => model.id === input.config.selectedModelId)!;
  // 正文自动尝试指纹：同会话同 root＋baseRevision＋language＋model＋gap 内容最多一次。
  // meta 目标独立按状态筛选（每次 generate 至多一次），不并入正文指纹，
  // 避免 meta 提交后指纹变化导致正文限次失效。
  const fingerprintFor = (remaining: typeof targets, meta: TranslationMetaSources | null) =>
    autoAttemptFingerprint({
      root,
      baseRevision,
      language: input.language,
      model: selected.model,
      gaps: remaining.map((unit) => ({ unitId: unit.unitId, sentenceIds: unit.sentences.map((s) => s.sentenceId) })),
      meta: meta && { ...meta, targetStatus: "gap" },
    });
  const fingerprint = fingerprintFor(targets, null);
  const previousTask = await readTranslationTaskRecord(root, baseRevision, input.language);
  const previousFingerprint = previousTask?.autoAttemptFingerprint;
  const unitSkipped =
    mode === "generate" && (autoFillFingerprints.has(fingerprint) || previousFingerprint === fingerprint);
  if (unitSkipped) autoFillFingerprints.add(fingerprint);
  if (
    (unitSkipped && !metaNeedsWork) ||
    (mode === "generate" && previousFingerprint && previousFingerprint === fingerprintFor(targets, metaTargets))
  )
    return { status: "skipped", reason: "already-generated", projection: projectionWithSource };
  const attempt = mode === "generate" && !unitSkipped ? fingerprint : previousFingerprint;

  const session = createTranslationModelSession(input.config);
  // 可重建响应缓存（SPEC §9）：键含 provider/model 与协议版本；损坏/失败静默降级。
  const responseCache = createTranslationResponseCache(root);
  const modelBudget = {
    contextWindow: selected.contextWindow,
    maxTokens: selected.maxTokens,
    // UTF-8 字节是保守预算单位；安全余量吸收协议封装与估算误差。
    safetyMarginTokens: 1024,
  };
  // current 复核：每个新 fragment/unit 调度前与每次提交前检查。current 已推进
  // 即中止本任务并停止调度（不是普通 gap，也不进入自动补试）。
  const ensureCurrent = async () => {
    if (signal.aborted) return false;
    const opened = await openProject(root);
    if (opened.currentRevision?.revisionId !== baseRevision) {
      task.controller.abort();
      return false;
    }
    return !signal.aborted;
  };
  const commit = async (write: () => Promise<unknown>) => {
    input.onPhase?.("committing");
    try {
      await write();
      input.onCommitted?.();
    } finally {
      input.onPhase?.("running");
    }
  };
  try {
    await writeTranslationTaskRecord(root, baseRevision, input.language, {
      status: "running",
      gaps: [],
      ...(attempt ? { autoAttemptFingerprint: attempt } : {}),
    });
    if (mode === "generate") {
      // 在实际开始自动网络尝试时登记指纹：全失败（无 index）与用户停止同样受限。
      autoFillFingerprints.add(fingerprint);
    }
    if (!signal.aborted) input.onPhase?.("running");
    const options = {
      baseRevision,
      modelBudget,
      sourceLanguage,
      selectedLanguage: input.language,
      units: unitSkipped ? [] : targets,
      // 对已有 unit 的 fill-gaps/update-stale 按目标句独立计划、校验、merge 提交；
      // 初次 generate 的新 unit 与强制重译保持整单元原子（SPEC §8.5）。
      sentenceAtomic: mode !== "generate" && mode !== "retranslate",
      signal,
      ensureCurrent,
      // 部分提交：目标句之外的已提交 ready 句不重发；stale 句不属于 gap 任务目标。
      // 重译不跳过已提交句：范围内全部句子重新请求并整单元替换。
      ...(mode === "retranslate" ? {} : { committedSentences: committed }),
      responseCache: { cache: responseCache, generator: session.generator },
      generate: async (modelInput: Parameters<typeof session.generate>[0]) => {
        signal.throwIfAborted();
        return session.generate(modelInput, signal);
      },
      onUnitReady: async (unit: TranslationUnitContent) => {
        if (!(await ensureCurrent())) throw signal.reason ?? new Error("翻译任务已停止。");
        const sourceUnit = units.find((candidate) => candidate.unitId === unit.unitId)!;
        await commit(() =>
          commitTranslationUnit({
            root,
            baseRevision,
            language: input.language,
            generator: session.generator,
            unit,
            digests: translationSentenceDigests(tree, sourceUnit, unit.sentences),
            // 句级合并：只替换本次目标句，保留同单元其他已提交句（含 stale）。
            merge: true,
          }),
        );
      },
    };
    // 标题/raw 元数据：与单元同一任务内独立请求、校验与原子提交。
    // 元数据失败不丢弃已提交单元（旧译文保持权威），但任务整体记为失败并给出
    // 可行动诊断；投影保持 gap/stale，可由补译/更新显式重试。
    let metaFailure: string | null = null;
    if (metaNeedsWork && (await ensureCurrent())) {
      try {
        const metaInput = createTranslationMetaInput({
          baseRevision,
          modelBudget,
          sourceLanguage,
          targetLanguage: input.language,
          sources: metaTargets,
        });
        // 元数据缓存：命中仍走同一 schema/逐项校验；仅全部目标项合法的完整响应入缓存。
        const metaCacheKey = translationCacheKey({ generator: session.generator, input: metaInput });
        let metaRaw = await responseCache.read(metaCacheKey);
        if (metaRaw === undefined) {
          metaRaw = await options.generate(metaInput);
        }
        const parsed = parseTranslationMetaOutput(metaTargets, metaRaw);
        if (parsed.failures.length === 0) await responseCache.put(metaCacheKey, metaRaw);
        if (parsed.failures.length > 0) metaFailure = `标题/raw 元数据部分失败：${parsed.failures.join("；")}`;
        const hasValid =
          parsed.content.paperTitle !== null ||
          parsed.content.sections.length > 0 ||
          parsed.content.rawBlocks.length > 0;
        if (hasValid) {
          if (!(await ensureCurrent())) throw signal.reason ?? new Error("翻译任务已停止。");
          await commit(() =>
            commitTranslationMeta({
              root,
              baseRevision,
              language: input.language,
              generator: session.generator,
              sources: metaTargets,
              translated: parsed.content,
            }),
          );
        }
      } catch (error) {
        if (!signal.aborted) metaFailure = `标题/raw 元数据翻译失败：${(error as Error).message}`;
      }
    }
    // 首轮：合法单元（或句级目标）完成即发布；失败项记 gap。
    const first = unitSkipped ? null : await runTranslationTask(options);
    let results = first && first.status === "finished" ? first.units : [];
    // 首轮结束后对失败目标自动补试一次；已保存内容与停止/revision 失效不重发。
    if (!unitSkipped && results.some((unit) => unit.status !== "ready") && (await ensureCurrent())) {
      const refreshed = await readTranslationProjection(root, baseRevision, input.language);
      const refreshedStatus = new Map(
        refreshed.units.map((unit) => [
          unit.unitId,
          new Map(unit.sentences.map((sentence) => [sentence.sentenceId, sentence.status])),
        ]),
      );
      const retryTargets = results
        .filter((unit) => unit.status !== "ready")
        .flatMap((failed) => {
          const source = targets.find((unit) => unit.unitId === failed.unitId);
          if (!source) return [];
          const sentences = source.sentences.filter(
            (sentence) =>
              failed.sentenceFailures.some((failure) => failure.sentenceId === sentence.sentenceId) &&
              // 重译失败单元整单元重试（旧 ready 仍在，不能按 gap/stale 状态过滤掉）。
              (mode === "retranslate" ||
                (refreshedStatus.get(source.unitId)?.get(sentence.sentenceId) ?? "gap") === targetStatus),
          );
          return sentences.length > 0 ? [{ ...source, sentences }] : [];
        });
      if (retryTargets.length > 0) {
        const retryRun = await runTranslationTask({
          ...options,
          units: retryTargets,
          ...(mode === "retranslate" ? {} : { committedSentences: committedSentenceMap(refreshed) }),
        });
        const retried = retryRun.status === "finished" ? retryRun.units : [];
        results = results.map((failed) => {
          if (failed.status === "ready") return failed;
          const retry = retried.find((unit) => unit.unitId === failed.unitId);
          if (!retry) return failed;
          if (retry.status === "ready") return retry;
          const retriedIds = new Set(retry.sentenceFailures.map((failure) => failure.sentenceId));
          return {
            ...failed,
            sentenceFailures: [
              ...failed.sentenceFailures.filter((failure) => !retriedIds.has(failure.sentenceId)),
              ...retry.sentenceFailures,
            ],
          };
        });
      }
    }
    // task.json 记录句级分类诊断：kind 前缀＋安全文案；同 unit 多句失败逐句列出。
    // 记录 schema 由存储层拥有（unitId＋diagnostic），分类信息编码进诊断文本。
    const gaps = results.flatMap((unit) =>
      unit.status === "ready"
        ? []
        : unit.sentenceFailures.map((failure) => ({
            unitId: unit.unitId,
            diagnostic: `[${failure.kind}] 句子 ${failure.sentenceId}：${failure.diagnostic}`,
          })),
    );
    if (metaFailure !== null) gaps.push({ unitId: "meta", diagnostic: metaFailure });
    await writeTranslationTaskRecord(root, baseRevision, input.language, {
      status: "finished",
      gaps,
      ...(attempt ? { autoAttemptFingerprint: attempt } : {}),
    });
    const projection = await readTranslationProjection(root, baseRevision, input.language);
    // 停止指纹覆盖尚未提交的元数据，避免在首个请求前停止后重开仍发出标题翻译。
    if (mode === "generate" && signal.reason === "user-stop") {
      const ready = committedSentenceMap(projection);
      const remaining = targets
        .map((unit) => ({
          ...unit,
          sentences: unit.sentences.filter((s) => !ready.get(unit.unitId)?.has(s.sentenceId)),
        }))
        .filter((unit) => unit.sentences.length > 0);
      await writeTranslationTaskRecord(root, baseRevision, input.language, {
        status: "finished",
        gaps,
        autoAttemptFingerprint: fingerprintFor(remaining, selectMeta(projection)),
      });
    }
    return {
      status: "finished",
      units: [
        ...results.map((unit) =>
          unit.status === "ready"
            ? { status: "ready" as const, unitId: unit.unitId, committed: unit.committed }
            : {
                status: "gap" as const,
                unitId: unit.unitId,
                diagnostic: unit.sentenceFailures[0]?.diagnostic ?? "翻译未完成。",
                sentences: unit.sentenceFailures.map((failure) => ({
                  sentenceId: failure.sentenceId,
                  kind: failure.kind,
                  diagnostic: failure.diagnostic,
                })),
              },
        ),
        ...(metaFailure !== null ? [{ status: "gap" as const, unitId: "meta", diagnostic: metaFailure }] : []),
      ],
      projection: { ...projection, sourceLanguage, running: false },
    };
  } finally {
    await session.close();
  }
}
