import { reviewCandidate, decideCandidate } from "./correction-candidate.js";
import { publishRevision } from "./revision-publication.js";
import type { ProjectService } from "./project-service.js";
import {
  canonicalRoot,
  createProject,
  openProject,
  publishSourceSnapshot,
  readRevision,
  readRevisionContext,
  readRevisionDocument,
  readSourceSnapshot,
  RevisionChangedError,
} from "./project-core.js";
import {
  createDocumentMergeCandidate,
  publishDocumentMergeCandidate,
  resolveDocumentMergeCandidateConflict,
} from "./document/merge.js";
import { previewDocumentCorrections, verifyCorrectionImpact } from "./correction-preview.js";
import { publishDocumentCorrections } from "./document/correction.js";
import { candidateWarnings, loadUpdateCandidate, resolveStoredCandidateConflict } from "./document/candidate-store.js";
import { createVerification, previewVerification, readVerificationRecords } from "./pdf/verification.js";
import { snapshotLocalPdf } from "./pdf/snapshot.js";
import { preparePdfReference } from "./pdf/reference.js";
import { readPdfMapping } from "./pdf/mapping.js";
import { importArxivPdfFallback } from "./pdf/fallback-import.js";
import {
  findBatchParseSnapshot,
  listBaiduPdfParseTasks,
  stopBaiduPdfParse,
  type BaiduPdfParseConfig,
} from "./parsing/baidu-task.js";
import {
  importPdfToCurrent,
  publishParseCandidate,
  reconvertParseCandidate,
  reparsePdfToCandidate,
  resumePdfImport,
  resumePdfReparse,
} from "./parsing/pdf-import.js";
import type { DocumentMergeCandidate } from "./document/merge.js";
import {
  isProjectQuery,
  type CoreCommand,
  type ProjectQuery,
  type TaskCommand,
  type ArxivPdfFallbackImportCommandResult,
  type ArxivUpdateCandidateCommandResult,
  type ArxivUpdateCheckCommandResult,
  type ArxivUpdatePublishCommandResult,
  type PdfImportCommandResult,
  type PdfReparseCommandResult,
} from "../shared/contracts.js";
import type { BaiduUploadConfirmationRequest } from "../shared/parsing.js";
import type { ImportDiagnostic } from "../shared/arxiv.js";
import { importArxivPaper, prepareArxivPdfFallback, resumeArxivImport } from "./arxiv/import.js";
import {
  arxivSnapshotChoices,
  checkArxivUpdate,
  fetchArxivUpdateCandidate,
  publishArxivUpdateCandidate,
  refetchArxivSnapshot,
  reconvertArxivCandidate,
} from "./arxiv/update.js";
import { arxivFetch } from "./arxiv/transport.js";
import { isArxivFixtureEnvironment } from "./arxiv/fixture-command.js";
import type { ArxivFetchOptions, ArxivFetchResponse, ArxivTransport } from "./arxiv/fetch.js";
import {
  readCurrentTranslation,
  runProjectTranslation,
  stopTranslationTasks,
  type TranslationRunInput,
} from "./translation/run.js";
import { mutateAnnotation } from "./annotations/commands.js";
import { createAnchorLink, resultCards, resolveAnchorLink } from "./results/queries.js";
import { readAnnotationStore } from "./annotations/store.js";

import { tasks, isTask, type TaskContext } from "./task-registry.js";

/** 受控 fixture 端点门控：仅测试环境 + 回环 baseUrl 才允许回环 http；
 * 生产命令即使携带 baseUrl 也无法访问本机/私网服务。 */
function fixtureGate(baseUrl: string | undefined): boolean {
  if (
    baseUrl === undefined ||
    !isArxivFixtureEnvironment({
      baseUrl,
      testWindow: process.env.PAPER30MIN_TEST_WINDOW,
      isPackaged: process.env.PAPER30MIN_APP_IS_PACKAGED === "1",
    })
  )
    return false;
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === "127.0.0.1" || host === "::1" || host === "localhost";
  } catch {
    return false;
  }
}

function arxivTransportFor(baseUrl: string | undefined, signal: AbortSignal): ArxivTransport {
  const allowFixtureLoopback = fixtureGate(baseUrl);
  return (url: string, options: ArxivFetchOptions): Promise<ArxivFetchResponse> =>
    arxivFetch(url, { ...options, signal, ...(allowFixtureLoopback ? { allowFixtureLoopback: true } : {}) });
}

/** PDF 云端命令的进程内上下文：配置与确认由主进程／worker 注入，renderer 不持有。 */
export interface PdfCommandContext {
  config: BaiduPdfParseConfig;
  confirmUpload: (request: BaiduUploadConfirmationRequest) => boolean | Promise<boolean>;
  signal: AbortSignal;
}

export function runCoreRequest(
  service: ProjectService,
  command: CoreCommand,
  executeTask: (command: TaskCommand, task: TaskContext) => Promise<unknown>,
  isClosing: () => boolean,
) {
  function run<T extends CoreCommand>(request: T, operation: (admitted: T) => Promise<unknown>) {
    return service.runCore(request, async (admitted) => {
      if (isClosing()) throw new Error("工程服务正在关闭。");
      return operation(admitted);
    });
  }
  if (isTask(command)) return tasks.run(command, (task) => run(command, (inner) => executeTask(inner, task)));
  switch (command.type) {
    case "coreTasks":
    case "coreTaskStatus":
    case "coreTaskCancel":
    case "coreTranslationStop":
    case "coreArxivCancel":
      return dispatchCoreCommand(command);
    default:
      return run(command, dispatchCoreCommand);
  }
}

function reportVerificationFailure(error: unknown): never {
  if (error instanceof RevisionChangedError)
    throw new Error("正文版本已变化。请刷新正文，重新选择核验范围。", { cause: error });
  throw error;
}

async function queryCore(command: Extract<CoreCommand, ProjectQuery>) {
  switch (command.type) {
    case "coreTasks":
      return tasks.list(await canonicalRoot(command.root));
    case "coreTaskStatus":
      return tasks.status(command.operationId);
    case "coreCreateAnchorLink":
      return createAnchorLink(command);
    case "coreResultCards":
      return resultCards(command);
    case "coreResolveAnchorLink":
      return resolveAnchorLink(command);
    case "coreAnnotationRead":
      return readAnnotationStore(command.root, command.revisionId);
    case "coreTranslationRead":
      return readCurrentTranslation(command.root, command.revisionId, command.language);
    case "coreOpen":
      return openProject(command.root);
    case "coreReadSource":
      return readSourceSnapshot(command.root, command.sourceSnapshotId);
    case "coreArxivSnapshots":
      return arxivSnapshotChoices(command.root, command.baseRevision);
    case "coreReadRevision":
      return readRevision(command.root, command.revisionId);
    case "coreReadRevisionContext":
      return readRevisionContext(command.root, command.revisionId);
    case "coreReadDocument":
      return readRevisionDocument(command.root, command.revisionId, command.tree);
    case "coreCorrectionReview":
      return reviewCandidate(command, command.refresh === true);
    case "coreCorrectionPreview":
      return previewDocumentCorrections({
        root: command.root,
        baseRevision: command.baseRevision,
        corrections: command.corrections,
        ...(command.revisionId === undefined ? {} : { revisionId: command.revisionId }),
      });
    case "coreCandidateLoad": {
      const candidate = await loadUpdateCandidate({ root: command.root, revisionId: command.revisionId });
      return { ...candidateSummary(candidate), warnings: candidateWarnings(candidate) };
    }
    case "corePdfMapping":
      return readPdfMapping(command);
    case "corePdfTasks": {
      const records = await listBaiduPdfParseTasks(command.root);
      for (const task of records) {
        if (
          !task.baseRevision ||
          !task.responseSha256 ||
          task.parseSourceSnapshotId ||
          ["failed", "remote-failed", "candidate-complete"].includes(task.phase)
        )
          continue;
        const snapshot = await findBatchParseSnapshot(command.root, task);
        if (snapshot) {
          task.parseSourceSnapshotId = snapshot.sourceSnapshotId;
          task.sanitizedSha256 = snapshot.sanitizedSha256;
        }
      }
      return records;
    }
    case "corePdfPreviewVerification":
      return previewVerification(command).catch(reportVerificationFailure);
    case "corePdfReadVerification":
      return readVerificationRecords(command.root, command.revisionId);
  }
}

export async function dispatchCoreCommand(
  command: CoreCommand,
  pdf?: PdfCommandContext,
  translation?: Pick<TranslationRunInput, "config" | "onChanged">,
  task?: TaskContext,
): Promise<unknown> {
  if (isProjectQuery(command)) return queryCore(command);
  if (!task && isTask(command))
    return tasks.run(command, (context) => dispatchCoreCommand(command, pdf, translation, context));
  switch (command.type) {
    case "coreTaskCancel":
      return tasks.cancel(command.operationId);
    case "coreAnnotationMutate":
      return mutateAnnotation(command.root, command.revisionId, command.mutation);
    case "coreTranslationStart":
    case "coreTranslationFillGaps":
    case "coreTranslationUpdateStale":
    case "coreTranslationRetranslate":
      if (!translation) throw new Error("翻译任务缺少模型配置上下文。");
      if (command.type === "coreTranslationRetranslate") {
        // IPC 运行时边界：scope 判别字段与 unitId 必须合法，畸形命令 fail-closed，
        // 不得退化为仅重译论文标题的付费请求。
        const scope: unknown = command.scope;
        const scopeKind = typeof scope === "object" && scope !== null && "kind" in scope ? scope.kind : undefined;
        const scopeUnitId = typeof scope === "object" && scope !== null && "unitId" in scope ? scope.unitId : undefined;
        const validScope =
          scopeKind === "full" || (scopeKind === "unit" && typeof scopeUnitId === "string" && scopeUnitId.length > 0);
        if (!validScope) throw new Error("重译范围无效：必须是 full 或携带 unitId 的 unit。");
        if (typeof command.expectedBaseRevision !== "string" || command.expectedBaseRevision.length === 0)
          throw new Error("重译必须携带确认时的 expectedBaseRevision。");
      }
      return runProjectTranslation(
        {
          root: command.root,
          language: command.language,
          sourceLanguage: command.sourceLanguage,
          config: translation.config,
          mode:
            command.type === "coreTranslationFillGaps"
              ? "fill-gaps"
              : command.type === "coreTranslationUpdateStale"
                ? "update-stale"
                : command.type === "coreTranslationRetranslate"
                  ? "retranslate"
                  : "generate",
          ...(command.type === "coreTranslationRetranslate" ? { scope: command.scope } : {}),
          ...(command.expectedBaseRevision !== undefined ? { expectedBaseRevision: command.expectedBaseRevision } : {}),
          ...(translation.onChanged ? { onChanged: translation.onChanged } : {}),
        },
        task,
      );
    case "coreTranslationStop":
      // 用户停止：取消未发送批次并等待在途落定；合法完成项已保存，
      // 不谎称撤回模型费用。停止后同指纹不再自动启动（run 层登记）。
      return stopTranslationTasks(command.root, command.language);
    case "coreCreate":
      return createProject({ parent: command.parent, name: command.name });
    case "corePublishSource":
      return publishSourceSnapshot({
        root: command.root,
        files: command.files,
        metadata: command.metadata,
      });
    case "coreCommit":
      return publishRevision(command);
    case "coreCorrectionDecide":
      return decideCandidate(command);
    case "coreCorrectionPublish":
      return publishDocumentCorrections({
        root: command.root,
        baseRevision: command.baseRevision,
        revisionId: command.revisionId,
        corrections: command.corrections,
        hooks: { verifyTransition: verifyCorrectionImpact(command.expectedImpact) },
      });
    case "coreCandidateResolve":
      return candidateSummary(
        await resolveStoredCandidateConflict({
          root: command.root,
          revisionId: command.revisionId,
          conflictId: command.conflictId,
          choice: command.choice,
        }),
      );
    case "coreMergePublish":
      return mergePublish(command);
    case "corePdfSnapshot":
      return snapshotLocalPdf({ root: command.root, source: command.source });
    case "corePdfReference": {
      const baseUrl = process.env.PAPER30MIN_ARXIV_BASE_URL;
      return preparePdfReference(command, task!.signal, fixtureGate(baseUrl) ? baseUrl : undefined);
    }
    case "corePdfStop":
      return { stopped: stopBaiduPdfParse(command.root, command.parseBatchId) };
    case "corePdfReconvert":
      return pdfReconvert(command, task?.signal);
    case "corePdfPublishCandidate":
      return publishParseCandidate({
        signal: task?.signal,
        root: command.root,
        parseBatchId: command.parseBatchId,
        revisionId: command.revisionId,
        baseRevision: command.baseRevision,
        ...(command.resolutions === undefined ? {} : { resolutions: command.resolutions }),
      });
    case "corePdfVerify":
      if (command.actor?.kind !== "user") throw new Error("此入口只接受读者本人确认的核验。");
      return createVerification(command).catch(reportVerificationFailure);
    case "coreArxivPdfFallbackImport":
    case "corePdfImport":
    case "corePdfResume":
    case "corePdfReparse":
    case "corePdfResumeReparse":
      return pdfCloudCommand(command, pdf);
    case "coreArxivImport":
    case "coreArxivResume": {
      const signal = task!.signal;
      const transport = arxivTransportFor(command.baseUrl, signal);
      const run =
        command.type === "coreArxivImport"
          ? importArxivPaper({
              onCreated: task?.bindRoot,
              parent: command.parent,
              name: command.name,
              input: command.input,
              transport,
              signal,
              ...(command.baseUrl === undefined ? {} : { baseUrl: command.baseUrl }),
              ...(fixtureGate(command.baseUrl) ? { allowFixtureLoopback: true } : {}),
            })
          : resumeArxivImport({
              root: command.root,
              transport,
              signal,
              ...(command.baseUrl === undefined ? {} : { baseUrl: command.baseUrl }),
              ...(fixtureGate(command.baseUrl) ? { allowFixtureLoopback: true } : {}),
            });
      return run;
    }
    case "coreArxivCancel":
      return tasks.cancel(command.operationId, true);
    case "coreArxivCheckUpdate":
    case "coreArxivUpdateCandidate":
    case "coreArxivRefetch":
      return arxivUpdateNetworkCommand(command, task!.signal);
    case "coreArxivReconvert":
      return arxivCandidateCommand(
        reconvertArxivCandidate({
          signal: task!.signal,
          root: command.root,
          sourceSnapshotId: command.sourceSnapshotId,
          baseRevision: command.baseRevision,
        }),
      );
    case "coreArxivPublishCandidate": {
      const published: ArxivUpdatePublishCommandResult = await publishArxivUpdateCandidate({
        root: command.root,
        revisionId: command.revisionId,
        sourceSnapshotId: command.sourceSnapshotId,
        baseRevision: command.baseRevision,
        ...(command.resolutions === undefined ? {} : { resolutions: command.resolutions }),
      });
      return published;
    }
    case "coreArxivPdfFallback":
      return openProject(command.root).then((opened) =>
        prepareArxivPdfFallback(opened, command.reason, command.baseUrl, command.baseRevision),
      );
    default: {
      // 穷尽校验：新增命令必须接线；已退役或伪造的命令（如 corePdfEvidence）显式拒绝。
      const retired: never = command;
      void retired;
      throw new Error("不支持的核心命令。");
    }
  }
}

async function mergePublish(command: Extract<CoreCommand, { type: "coreMergePublish" }>) {
  let candidate = await createDocumentMergeCandidate({
    root: command.root,
    baseRevision: command.baseRevision,
    sourceSnapshotId: command.sourceSnapshotId,
    candidate: command.candidate,
  });
  for (const resolution of command.resolutions ?? []) {
    candidate = resolveDocumentMergeCandidateConflict(candidate, resolution.conflictId, resolution.choice);
  }
  return publishDocumentMergeCandidate(candidate);
}

/** 候选摘要：剥离资产字节，只保留可经 IPC 序列化的树、changeset 与冲突。 */
function candidateSummary(candidate: DocumentMergeCandidate) {
  const { assets: _assets, metadata: _metadata, ...summary } = candidate;
  return summary;
}

async function arxivUpdateNetworkCommand(
  command: Extract<CoreCommand, { type: "coreArxivCheckUpdate" | "coreArxivUpdateCandidate" | "coreArxivRefetch" }>,
  signal: AbortSignal,
): Promise<ArxivUpdateCheckCommandResult | ArxivUpdateCandidateCommandResult> {
  const network = {
    transport: arxivTransportFor(command.baseUrl, signal),
    signal,
    ...(command.baseUrl === undefined ? {} : { baseUrl: command.baseUrl }),
    ...(fixtureGate(command.baseUrl) ? { allowFixtureLoopback: true } : {}),
  };
  const run =
    command.type === "coreArxivCheckUpdate"
      ? checkArxivUpdate({ root: command.root, ...network })
      : arxivCandidateCommand(
          command.type === "coreArxivUpdateCandidate"
            ? fetchArxivUpdateCandidate({
                root: command.root,
                reference: command.reference,
                baseRevision: command.baseRevision,
                ...network,
              })
            : refetchArxivSnapshot({ root: command.root, baseRevision: command.baseRevision, ...network }),
        );
  return run;
}

/** 候选结果经 IPC：剥离资产字节，保留树、changeset、冲突与警告。 */
async function arxivCandidateCommand(
  run: Promise<
    | { ok: true; outcome: "candidate"; candidate: DocumentMergeCandidate; warnings: ImportDiagnostic[] }
    | { ok: true; outcome: "reused"; sourceSnapshotId: string; warnings: ImportDiagnostic[] }
    | { ok: false; diagnostic: ImportDiagnostic }
  >,
): Promise<ArxivUpdateCandidateCommandResult> {
  const result = await run;
  if (!result.ok) return result;
  if (result.outcome === "reused")
    return { ok: true, outcome: "reused", sourceSnapshotId: result.sourceSnapshotId, warnings: result.warnings };
  return { ok: true, outcome: "candidate", candidate: candidateSummary(result.candidate), warnings: result.warnings };
}

async function pdfReconvert(
  command: Extract<CoreCommand, { type: "corePdfReconvert" }>,
  signal?: AbortSignal,
): Promise<PdfReparseCommandResult> {
  const candidate = await reconvertParseCandidate({
    signal,
    root: command.root,
    parseBatchId: command.parseBatchId,
    baseRevision: command.baseRevision,
  });
  const tasks = await listBaiduPdfParseTasks(command.root);
  const task = tasks.find((entry) => entry.parseBatchId === command.parseBatchId);
  if (!task) throw new Error("PDF 云端任务不存在。");
  signal?.throwIfAborted();
  return {
    outcome: "candidate",
    task,
    candidate: candidateSummary(candidate),
    warnings: candidateWarnings(candidate),
  };
}

/** 云端导入／恢复／重解析命令：配置、确认与取消信号由 worker 注入；
 * 缺少配置时明确拒绝，绝不发起上传。 */
async function pdfCloudCommand(
  command: Extract<
    CoreCommand,
    | { type: "coreArxivPdfFallbackImport" }
    | { type: "corePdfImport" }
    | { type: "corePdfResume" }
    | { type: "corePdfReparse" }
    | { type: "corePdfResumeReparse" }
  >,
  pdf: PdfCommandContext | undefined,
): Promise<ArxivPdfFallbackImportCommandResult | PdfImportCommandResult | PdfReparseCommandResult> {
  if (!pdf) throw new Error("PDF 云端命令缺少本机解析配置；请在解析设置中保存后重试。");
  const base = { root: command.root, config: pdf.config, signal: pdf.signal };
  if (command.type === "coreArxivPdfFallbackImport") {
    const result = await importArxivPdfFallback({
      root: command.root,
      request: command.request,
      transport: arxivTransportFor(command.baseUrl, pdf.signal),
      // baseUrl 只在受控 fixture 门控下传入；生产命令携带的 baseUrl 不生效。
      ...(fixtureGate(command.baseUrl) ? { baseUrl: command.baseUrl } : {}),
      config: pdf.config,
      confirmUpload: pdf.confirmUpload,
      signal: pdf.signal,
      ...(fixtureGate(command.baseUrl) ? { allowFixtureLoopback: true } : {}),
    });
    return result.outcome === "candidate" ? { ...result, candidate: candidateSummary(result.candidate) } : result;
  }
  if (command.type === "corePdfImport") {
    return importPdfToCurrent({
      ...base,
      sourceSnapshotId: command.sourceSnapshotId,
      confirmUpload: pdf.confirmUpload,
    });
  }
  if (command.type === "corePdfReparse") {
    const result = await reparsePdfToCandidate({
      ...base,
      sourceSnapshotId: command.sourceSnapshotId,
      baseRevision: command.baseRevision,
      confirmUpload: pdf.confirmUpload,
    });
    return result.outcome === "candidate" ? { ...result, candidate: candidateSummary(result.candidate) } : result;
  }
  if (command.type === "corePdfResume") {
    return resumePdfImport({
      ...base,
      parseBatchId: command.parseBatchId,
      ...(command.jobId === undefined ? {} : { jobId: command.jobId }),
    });
  }
  const result = await resumePdfReparse({
    ...base,
    parseBatchId: command.parseBatchId,
    ...(command.jobId === undefined ? {} : { jobId: command.jobId }),
  });
  return result.outcome === "candidate" ? { ...result, candidate: candidateSummary(result.candidate) } : result;
}
