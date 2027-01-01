import type {
  BaiduPdfParseOptions,
  BaiduUploadConfirmationRequest,
  ParsingCommand,
  PdfParseTaskRecord,
} from "./parsing.js";
import type { ArxivReference, ImportDiagnostic, PdfFallbackRequest } from "./arxiv.js";
import type { PdfMapping } from "./pdf-mapping.js";
import type { PdfReference, PdfReferenceChoice } from "./pdf-reference.js";

import type { ChatAttachment } from "./chat-input.js";
import type { ChatSelection } from "./chat-selection.js";
import type { DocumentTree } from "./document/tree.js";
import type { DocumentMergeResult } from "./document/merge.js";
import type { VerificationActorInput, VerificationPreview } from "./verification.js";
import type { DocumentChangeset, Tombstone } from "./document/changeset.js";
import type {
  ResultCard,
  ResultLocation,
  ResultOccurrence,
  ResultOpenKind,
  ResultOpenPosition,
  ResultScan,
} from "./results.js";
import type { ReadingPosition } from "./reader/position.js";
import type { TranslationLanguage, TranslationProjection } from "./translation/contracts.js";

export interface DocumentRecord {
  id: string;
  path: string;
  sha256: string;
}

export interface Manifest {
  formatVersion: 1;
  id: string;
  name: string;
  paper: DocumentRecord;
}

export interface ProjectManifest {
  formatVersion: 2;
  id: string;
  name: string;
  paper: {
    id: string;
    currentRevision: string | null;
  };
}

export interface ProjectImportRecord {
  formatVersion: 1;
  id: string;
  projectId: string;
  paperId: string;
  /** arXiv 首次导入进度（SPEC §6）；其他来源可为空。 */
  arxiv?: ArxivImportProgress;
  pdfSourceSnapshotId?: string;
}

/** 首次导入恢复记录：目标版本、已完成快照、诊断与下一可行动作；不记录凭据。 */
export interface ArxivImportProgress {
  reference: ArxivReference;
  stage: "resolve" | "snapshot" | "convert";
  sourceSnapshotId?: string;
  /** 转换已构建候选但 current 未推进时持久化：恢复沿用同一 revisionId 幂等完成提交。 */
  candidateRevisionId?: string;
  /** 候选构建时的转换警告；随恢复记录持久化，重开可继续呈现。 */
  convertWarnings?: ImportDiagnostic[];
  diagnostic?: ImportDiagnostic;
  nextAction: "fetch-snapshot" | "convert" | "pdf-fallback";
}

export interface ManagedFileRecord {
  path: string;
  sha256: string;
  size: number;
  mime?: string;
}

export type SourceSnapshotRecord = Record<string, unknown> & {
  formatVersion: 1;
  sourceSnapshotId: string;
  projectId: string;
  paperId: string;
  path: string;
  files: ManagedFileRecord[];
  createdAt: string;
};

interface PdfSourceFacts {
  kind: "pdf";
  sha256: string;
  pageCount: number;
  originalName: string;
  arxiv?: { baseId: string; version: number; pdfUrl: string };
}

export type PdfSourceSnapshotRecord = SourceSnapshotRecord & PdfSourceFacts;

/** 不可变解析快照的被接受来源事实（SPEC-pdf-import 快照契约）；不含签名 URL 或凭据。 */
interface PdfParseSourceFacts {
  kind: "pdf-parse";
  parentSourceSnapshotId: string;
  parseBatchId: string;
  provider: "baidu-aistudio";
  model: "PaddleOCR-VL-1.6";
  jobId: string;
  options: BaiduPdfParseOptions;
  pageCount: number;
  /** 下载前原始响应摘要；原始字节本身不持久化。 */
  responseSha256: string;
  /** 去敏并本地化后 result.jsonl 的摘要。 */
  sanitizedSha256: string;
  sanitization: { replaced: number; missing: number; dropped: number };
  diagnostics: ImportDiagnostic[];
}

export type PdfParseSourceSnapshotRecord = SourceSnapshotRecord & PdfParseSourceFacts;

export type ProjectRevisionRecord = Record<string, unknown> & {
  agentCorrection?: { candidateId: string; impact: import("./document/correction.js").CorrectionPreview["impact"] };
  formatVersion: 1;
  revisionId: string;
  projectId: string;
  paperId: string;
  sourceSnapshotId: string;
  baseRevision: string | null;
  path: string;
  files: ManagedFileRecord[];
  committedAt: string;
};

export interface ProjectCoreSnapshot {
  root: string;
  manifest: ProjectManifest;
  importRecord: ProjectImportRecord | null;
  currentRevision: ProjectRevisionRecord | null;
}

/** Full 阅读器恢复所需的 revision 侧车：changeset 与 tombstones 与树同一次读取。 */
export interface ProjectRevisionContext {
  revision: ProjectRevisionRecord;
  changeset: DocumentChangeset;
  tombstones: Tombstone[];
}

export type ManagedFileContent = Uint8Array | { bytes: Uint8Array; mime?: string };

/** 强制重译范围（SPEC-translation §8.4）：unit 只替换该单元与其所在 section 的标题/raw；
 * full 覆盖全部单元与元数据。full 可能产生较高费用，renderer 必须单独确认后才发起。 */
export type TranslationRetranslateScope = { kind: "unit"; unitId: string } | { kind: "full" };

export type TaskPhase = "preparing" | "confirming" | "running" | "committing" | "cancelling" | "recovering";
export interface TaskStatus {
  operationId: string;
  command: TaskCommand["type"];
  root?: string;
  language?: "zh" | "en";
  phase: TaskPhase | "completed" | "skipped" | "cancelled" | "failed" | "recovery-required";
}
export type TaskCommand = Exclude<
  Extract<CoreCommand, { operationId?: string }>,
  ProjectQuery | { type: "coreArxivCancel" | "coreTaskCancel" }
>;

export type CoreCommand =
  | { type: "coreTasks"; root: string }
  | { type: "coreTaskStatus"; operationId: string }
  | { type: "coreTaskCancel"; operationId: string }
  | { type: "coreCreateAnchorLink"; root: string; selection: import("./reader/reader-selection.js").ReaderSelection }
  | {
      type: "coreResultCards";
      root: string;
      revisionId: string;
      viewId?: string;
      drafts: { path: string; text: string }[];
    }
  | {
      type: "coreResolveAnchorLink";
      root: string;
      url: string;
      occurrence?: { text: string; location: ResultLocation };
    }
  | { type: "coreAnnotationRead"; root: string; revisionId: string }
  | {
      type: "coreAnnotationMutate";
      root: string;
      revisionId: string;
      mutation: import("./annotations/commands.js").AnnotationMutation;
    }
  | { type: "coreCreate"; parent: string; name: string }
  | { type: "coreOpen"; root: string }
  | {
      type: "corePublishSource";
      root: string;
      files: Record<string, ManagedFileContent>;
      metadata?: Record<string, unknown>;
    }
  | {
      type: "coreCommit";
      root: string;
      baseRevision: string | null;
      sourceSnapshotId: string;
      revisionId?: string;
      files: Record<string, ManagedFileContent>;
      metadata?: Record<string, unknown>;
    }
  | { type: "coreReadSource"; root: string; sourceSnapshotId: string }
  | { type: "coreArxivSnapshots"; root: string; baseRevision: string }
  | { type: "coreReadRevision"; root: string; revisionId: string }
  | { type: "coreReadRevisionContext"; root: string; revisionId: string }
  | {
      type: "coreReadDocument";
      root: string;
      revisionId: string;
      tree: "document" | "source-base";
    }
  | { type: "coreCorrectionReview"; root: string; candidateId: string; refresh?: boolean }
  | ({ type: "coreCorrectionDecide"; root: string; candidateId: string } & (
      | { action: "reject" }
      | {
          action: "publish";
          expectedImpact: import("./document/correction.js").CorrectionPreview["impact"];
          confirmed: string[];
        }
    ))
  | {
      type: "coreCorrectionPreview";
      root: string;
      baseRevision: string;
      /** 结构化修正命令序列（shared/document/correction 契约）；主进程边界校验。 */
      corrections: unknown[];
      /** 预览固定的候选身份；发布沿用同一 ID 保证内容逐字节一致。 */
      revisionId?: string;
    }
  | {
      type: "coreCorrectionPublish";
      root: string;
      baseRevision: string;
      revisionId: string;
      corrections: unknown[];
      expectedImpact: import("./document/correction.js").CorrectionPreview["impact"];
    }
  | {
      type: "coreMergePublish";
      root: string;
      baseRevision: string;
      sourceSnapshotId: string;
      candidate: DocumentTree;
      resolutions?: Array<{
        conflictId: string;
        choice: "current" | "candidate";
      }>;
    }
  | { type: "corePdfSnapshot"; root: string; source: string }
  | {
      type: "corePdfReference";
      root: string;
      baseRevision: string;
      operationId: string;
      choice: PdfReferenceChoice;
    }
  | { type: "corePdfMapping"; root: string; path: string; reference: PdfReference; baseRevision: string }
  | { type: "corePdfTasks"; root: string }
  | { type: "corePdfStop"; root: string; parseBatchId: string }
  | {
      type: "corePdfReconvert";
      operationId?: string;
      root: string;
      parseBatchId: string;
      baseRevision: string;
    }
  | {
      type: "corePdfPublishCandidate";
      operationId?: string;
      root: string;
      parseBatchId: string;
      revisionId: string;
      baseRevision: string;
      resolutions?: Array<{ conflictId: string; choice: "current" | "candidate" }>;
    }
  | {
      type: "corePdfImport";
      root: string;
      sourceSnapshotId: string;
      /** 调用方生成的操作身份：上传确认据此定位；停止通过 root 与 parseBatchId 定位。 */
      operationId: string;
    }
  | {
      type: "corePdfResume";
      root: string;
      parseBatchId: string;
      operationId: string;
      jobId?: string;
    }
  | {
      type: "corePdfReparse";
      root: string;
      sourceSnapshotId: string;
      baseRevision: string;
      operationId: string;
    }
  | {
      type: "corePdfResumeReparse";
      root: string;
      parseBatchId: string;
      operationId: string;
      jobId?: string;
    }
  | { type: "corePdfPreviewVerification"; root: string; expectedRevisionId: string; anchor: unknown }
  | {
      type: "corePdfVerify";
      root: string;
      expectedRevisionId: string;
      anchor: unknown;
      actor: Extract<VerificationActorInput, { kind: "user" }>;
    }
  | { type: "corePdfReadVerification"; root: string; revisionId: string }
  | {
      type: "coreArxivImport";
      parent: string;
      name: string;
      input: string;
      /** 调用方生成的操作身份：coreArxivCancel 据此取消进行中的导入。 */
      operationId: string;
      /** 受控端点基址（spec Commands）：生产省略即 https://arxiv.org；
       * 回环基址仅在主进程测试环境显式允许时才生效，生产无法访问本机服务。 */
      baseUrl?: string;
    }
  | { type: "coreArxivResume"; root: string; operationId: string; baseUrl?: string }
  | { type: "coreArxivCancel"; operationId: string }
  | {
      type: "coreArxivCheckUpdate";
      root: string;
      operationId: string;
      /** 受控端点基址（同 coreArxivImport）：生产省略即 https://arxiv.org。 */
      baseUrl?: string;
    }
  | {
      type: "coreArxivUpdateCandidate";
      root: string;
      /** 用户显式选择的目标版本；必须同一 base ID 且已固定。 */
      reference: ArxivReference;
      baseRevision: string;
      operationId: string;
      baseUrl?: string;
    }
  | {
      type: "coreArxivRefetch";
      root: string;
      baseRevision: string;
      operationId: string;
      baseUrl?: string;
    }
  | {
      type: "coreArxivReconvert";
      operationId?: string;
      root: string;
      sourceSnapshotId: string;
      baseRevision: string;
    }
  | {
      type: "coreArxivPublishCandidate";
      operationId?: string;
      root: string;
      /** 用户确认的候选身份（构建结果携带）；主进程复核来源与基线。 */
      revisionId: string;
      sourceSnapshotId: string;
      baseRevision: string;
      resolutions?: Array<{ conflictId: string; choice: "current" | "candidate" }>;
    }
  | {
      type: "coreCandidateLoad";
      root: string;
      /** 构建时落盘的候选身份；重载存储字节，不重新转换。 */
      revisionId: string;
    }
  | {
      type: "coreCandidateResolve";
      root: string;
      revisionId: string;
      conflictId: string;
      choice: "current" | "candidate";
    }
  | {
      type: "coreArxivPdfFallback";
      root: string;
      reason: ImportDiagnostic;
      baseUrl?: string;
      /** 更新场景必须携带调用方读取时的 current；首次导入省略或 null。 */
      baseRevision?: string | null;
    }
  | {
      type: "coreArxivPdfFallbackImport";
      root: string;
      /** prepareArxivPdfFallback 产出的固定版本交接；主进程重新核验 baseRevision。 */
      request: PdfFallbackRequest;
      /** 调用方生成的操作身份：上传确认与取消据此定位。 */
      operationId: string;
      /** 受控端点基址（同 coreArxivImport）：生产省略即 https://arxiv.org。 */
      baseUrl?: string;
    }
  | {
      type: "coreTranslationRead";
      root: string;
      revisionId: string;
      language: "zh" | "en";
    }
  | {
      type: "coreTranslationStart";
      sourceLanguage?: TranslationLanguage;
      operationId?: string;
      root: string;
      language: "zh" | "en";
      /** 发起时看到的 current（可选）：执行前复核，正文已推进则拒绝，
       * 不得把旧视图的启动落到新 revision 上。缺省按执行时 current。 */
      expectedBaseRevision?: string;
    }
  | {
      type: "coreTranslationFillGaps";
      sourceLanguage?: TranslationLanguage;
      operationId?: string;
      root: string;
      language: "zh" | "en";
      expectedBaseRevision?: string;
    }
  | {
      type: "coreTranslationUpdateStale";
      sourceLanguage?: TranslationLanguage;
      operationId?: string;
      root: string;
      language: "zh" | "en";
      expectedBaseRevision?: string;
    }
  | {
      type: "coreTranslationRetranslate";
      sourceLanguage?: TranslationLanguage;
      operationId?: string;
      root: string;
      language: "zh" | "en";
      scope: TranslationRetranslateScope;
      /** 确认/发起时看到的 current：执行前复核，正文已推进则拒绝，
       * 不得把旧确认冒充新原文的重译授权。 */
      expectedBaseRevision: string;
    }
  | {
      type: "coreTranslationStop";
      root: string;
      language: "zh" | "en";
    };

/** arXiv 组合入口经生产 IPC 的结果（SPEC-arxiv-import §6–7）。 */
export type ArxivImportCommandResult =
  | {
      ok: true;
      root: string;
      reference: ArxivReference;
      revision: ProjectRevisionRecord;
      warnings: ImportDiagnostic[];
    }
  | { ok: false; root: string; diagnostic: ImportDiagnostic };

export type ArxivPdfFallbackCommandResult =
  | { ok: true; request: PdfFallbackRequest }
  | { ok: false; diagnostic: ImportDiagnostic };

export interface ArxivSnapshotChoice {
  sourceSnapshotId: string;
  canonicalId: string;
  createdAt: string;
}

/** 新版本检查经生产 IPC 的结果（SPEC-arxiv-import §8.1）：只读 abs 的版本状态。 */
export type ArxivUpdateCheckCommandResult =
  | {
      ok: true;
      current: ArxivReference;
      status: "update-available" | "up-to-date" | "withdrawn";
      latest: ArxivReference;
    }
  | { ok: false; diagnostic: ImportDiagnostic };

/** 更新／同版重取／离线重转换候选经生产 IPC 的摘要：树、changeset 与冲突可序列化，
 * 资产字节留在工程进程。reused 表示同版重取字节一致，未产生新快照或候选。 */
export type ArxivUpdateCandidateCommandResult =
  | {
      ok: true;
      outcome: "candidate";
      candidate: DocumentMergeResult & { root: string; sourceSnapshotId: string };
      warnings: ImportDiagnostic[];
    }
  | { ok: true; outcome: "reused"; sourceSnapshotId: string; warnings: ImportDiagnostic[] }
  | { ok: false; diagnostic: ImportDiagnostic };

export type ArxivUpdatePublishCommandResult =
  | { ok: true; revision: ProjectRevisionRecord; warnings: ImportDiagnostic[] }
  | { ok: false; diagnostic: ImportDiagnostic };

/** 翻译读取经生产 IPC 的投影：主进程已对照当前树推导 ready/gap/stale。 */
export type TranslationReadCommandResult = TranslationProjection;

/** 翻译任务经生产 IPC 的结果：skipped 不产生模型请求；finished 携带逐单元事实。 */
export type TranslationStartCommandResult =
  | {
      status: "skipped";
      reason:
        | "not-selected"
        | "same-language"
        | "already-generated"
        | "no-current"
        | "unknown-language"
        | "busy"
        | "revision-changed";
      projection: TranslationProjection | null;
    }
  | {
      status: "finished";
      units: Array<
        | { status: "ready"; unitId: string; committed: boolean }
        | {
            status: "gap";
            unitId: string;
            diagnostic: string;
            /** 句级失败事实（fill-gaps/update-stale 句级原子提交）；整单元失败时可选。 */
            sentences?: Array<{ sentenceId: string; kind: string; diagnostic: string }>;
          }
      >;
      projection: TranslationProjection;
    };

/** 主进程注入的本机解析配置：Token 与代理只存在于进程内存，不经 renderer。
 * custom 代理必须携带 proxyUrl；direct／environment 不接受 proxyUrl。 */
export type PdfImportMachineConfig = {
  endpoint: string;
  model: "PaddleOCR-VL-1.6";
  apiKey: string;
} & ({ proxy?: "direct" | "environment"; proxyUrl?: never } | { proxy: "custom"; proxyUrl: string });

type PdfMergeCandidateSummary = DocumentMergeResult & {
  root: string;
  sourceSnapshotId: string;
};

/** PDF 首次导入／恢复经生产 IPC 的结果；诊断只含 code 与 messageKey，不含凭据或原始响应。 */
export type PdfImportCommandResult =
  | { outcome: "cancelled" }
  | { outcome: "incomplete"; task: PdfParseTaskRecord; diagnostic: ImportDiagnostic }
  | { outcome: "stopped"; task: PdfParseTaskRecord }
  | {
      outcome: "published";
      task: PdfParseTaskRecord;
      revision: ProjectRevisionRecord;
      warnings: ImportDiagnostic[];
    };

/** 重解析／更新／离线重转换经生产 IPC 的候选结果；不携带资产字节。 */
export type PdfReparseCommandResult =
  | { outcome: "cancelled" }
  | { outcome: "incomplete"; task: PdfParseTaskRecord; diagnostic: ImportDiagnostic }
  | { outcome: "stopped"; task: PdfParseTaskRecord }
  | {
      outcome: "candidate";
      task: PdfParseTaskRecord;
      candidate: PdfMergeCandidateSummary;
      warnings: ImportDiagnostic[];
    };

/** arXiv PDF 回退组合交接经生产 IPC 的结果；下载失败发生在云端任务创建前。 */
export type ArxivPdfFallbackImportCommandResult =
  | { outcome: "snapshot-failed"; diagnostic: ImportDiagnostic }
  | PdfImportCommandResult
  | PdfReparseCommandResult;

/** 上传确认请求：worker → 主进程 → renderer 显式确认 → 原路返回。
 * confirmationId 为每次确认往返的独立随机身份；应答须同时匹配 operationId 与
 * confirmationId，旧确认的迟到应答不得命中同 ID 的新操作。 */
export interface PdfUploadConfirmation {
  operationId: string;
  confirmationId: string;
  request: BaiduUploadConfirmationRequest;
}

/** 上传确认应答：renderer 显式确认或拒绝；只有 confirmed === true 才发起上传。 */
export interface PdfUploadConfirmationReply {
  operationId: string;
  confirmationId: string;
  confirmed: boolean;
}

interface FileEntry {
  path: string;
  directory: boolean;
}
export interface Project {
  root: string;
  manifest: Manifest;
  files: FileEntry[];
  missing: string[];
  reading: ReadingState;
}
export interface OpenedProject extends Project {
  workspace?: import("./workspace.js").WorkspaceRecovery;
  session: { id: string; state: "ready" | "recovery" };
  core: ProjectCoreSnapshot | null;
  pdfSourceSnapshotId?: string;
  recentWarning?: string;
}
export interface CreatedPdfProject extends OpenedProject {
  core: ProjectCoreSnapshot;
  pdfSourceSnapshotId: string;
}
export interface DocumentTab {
  key: string;
  title: string;
  path?: string;
  markdown?: {
    mode: "read" | "edit" | "split";
    scroll: number;
    readScroll?: number;
    cursor: number;
    selectionAnchor?: number;
  };
}
export interface MarkdownFile {
  text: string;
  version: string;
}
export type MarkdownSave = { saved: true; file: MarkdownFile } | { saved: false; file: MarkdownFile | null };
export interface ProjectAsset {
  bytes: Uint8Array;
  mime: string;
}
export interface PdfPosition {
  page: number;
  x: number;
  y: number;
  zoom: number;
  scrollStrategy?: "vertical" | "horizontal";
  spreadMode?: "none" | "odd" | "even";
  rotation?: 0 | 1 | 2 | 3;
}
export interface ReadingState {
  tabs: DocumentTab[];
  active: string;
  pdf: Record<string, PdfPosition>;
  pdfViews?: Record<string, PdfPosition>;
  reader?: Record<string, ReadingPosition>;
}
export interface PdfSource {
  bytes: Uint8Array;
  sha256: string;
  /** Registered identity captured in the same project operation as the bytes. */
  document?: DocumentRecord;
}
export interface Preferences {
  defaultFolder: string | null;
  recent: { root: string; name: string }[];
  resultOpen?: Partial<Record<ResultOpenKind, ResultOpenPosition>>;
}
export interface CreateInput {
  source: string;
  parent: string;
  name: string;
  makeDefault: boolean;
  operationId: string;
}
export type Command =
  | { type: "preferences" }
  | { type: "setDefault"; folder: string | null }
  | { type: "setResultOpen"; kind: ResultOpenKind; position: ResultOpenPosition }
  | { type: "create"; input: CreateInput }
  | { type: "cancelCreate"; operationId: string }
  | { type: "open"; root: string }
  | { type: "closeProject"; root: string }
  | { type: "refresh"; root: string }
  | { type: "projectHead"; root: string; expectedMarkdown?: { path: string; version: string } }
  | { type: "move"; root: string; path: string; destination: string }
  | { type: "read"; root: string; path: string }
  | { type: "readMarkdown"; root: string; path: string }
  | {
      type: "saveMarkdown";
      root: string;
      path: string;
      text: string;
      version: string;
    }
  | { type: "createNote"; root: string; name: string }
  | { type: "readAsset"; root: string; path: string }
  | { type: "saveReaderPosition"; root: string; tab: string; position: ReadingPosition }
  | { type: "readPdf"; root: string; path: string; reference?: PdfReference }
  | { type: "saveWorkspace"; root: string; tabs: DocumentTab[]; active: string }
  | { type: "checkpointWorkspace"; root: string; sessionId: string; layout: import("./workspace.js").WorkspaceLayout }
  | { type: "chooseWorkspace"; root: string; sessionId: string; id: string | null }
  | {
      type: "savePdfPosition";
      root: string;
      path: string;
      tab?: string;
      position: PdfPosition;
    }
  | { type: "resolveFile"; root: string; path: string }
  | CoreCommand;

const coreOperations = {
  coreTasks: "query",
  coreTaskStatus: "query",
  coreTaskCancel: "command",
  coreCreateAnchorLink: "query",
  coreResultCards: "query",
  coreResolveAnchorLink: "query",
  coreAnnotationRead: "query",
  coreAnnotationMutate: "command",
  coreCreate: "command",
  coreOpen: "query",
  corePublishSource: "command",
  coreCommit: "command",
  coreReadSource: "query",
  coreArxivSnapshots: "query",
  coreReadRevision: "query",
  coreReadRevisionContext: "query",
  coreReadDocument: "query",
  coreCorrectionReview: "query",
  coreCorrectionDecide: "command",
  coreCorrectionPreview: "query",
  coreCorrectionPublish: "command",
  coreMergePublish: "command",
  coreArxivImport: "command",
  coreArxivResume: "command",
  coreArxivPdfFallback: "command",
  coreArxivPdfFallbackImport: "command",
  coreArxivCancel: "command",
  coreArxivCheckUpdate: "command",
  coreArxivUpdateCandidate: "command",
  coreArxivRefetch: "command",
  coreArxivReconvert: "command",
  coreArxivPublishCandidate: "command",
  coreCandidateLoad: "query",
  coreCandidateResolve: "command",
  corePdfSnapshot: "command",
  corePdfReference: "command",
  corePdfMapping: "query",
  corePdfTasks: "query",
  corePdfStop: "command",
  corePdfReconvert: "command",
  corePdfPublishCandidate: "command",
  corePdfImport: "command",
  corePdfResume: "command",
  corePdfReparse: "command",
  corePdfResumeReparse: "command",
  corePdfVerify: "command",
  corePdfPreviewVerification: "query",
  corePdfReadVerification: "query",
  coreTranslationRead: "query",
  coreTranslationStart: "command",
  coreTranslationFillGaps: "command",
  coreTranslationUpdateStale: "command",
  coreTranslationRetranslate: "command",
  coreTranslationStop: "command",
} as const satisfies Record<CoreCommand["type"], "query" | "command">;

export function isCoreCommand(command: { type: string }): command is CoreCommand {
  return Object.hasOwn(coreOperations, command.type);
}

const projectOperations = {
  preferences: "query",
  setDefault: "command",
  setResultOpen: "command",
  create: "command",
  cancelCreate: "command",
  open: "command",
  closeProject: "command",
  refresh: "query",
  projectHead: "query",
  move: "command",
  read: "query",
  readMarkdown: "query",
  saveMarkdown: "command",
  createNote: "command",
  readAsset: "query",
  saveReaderPosition: "command",
  readPdf: "query",
  saveWorkspace: "command",
  checkpointWorkspace: "command",
  chooseWorkspace: "command",
  savePdfPosition: "command",
  resolveFile: "query",
  ...coreOperations,
} as const satisfies {
  [K in Command["type"]]: K extends keyof QueryResults ? "query" : "command";
};

interface QueryResults {
  preferences: Preferences;
  refresh: Project;
  projectHead: ProjectHead;
  read: string | null;
  readMarkdown: MarkdownFile;
  readAsset: ProjectAsset;
  readPdf: PdfSource;
  resolveFile: string;
  coreTasks: TaskStatus[];
  coreTaskStatus: TaskStatus | null;
  coreCreateAnchorLink: string;
  coreResultCards: ResultScan;
  coreResolveAnchorLink: Pick<ResultCard, "anchor" | "view"> & {
    revisionId: string;
    occurrence?: ResultOccurrence;
  };
  coreAnnotationRead: { sidecar: import("./annotations/records.js").AnnotationSidecar; hash: string | null };
  coreOpen: ProjectCoreSnapshot;
  coreReadSource: SourceSnapshotRecord;
  coreArxivSnapshots: ArxivSnapshotChoice[];
  coreReadRevision: ProjectRevisionRecord;
  coreReadRevisionContext: ProjectRevisionContext;
  coreReadDocument: DocumentTree;
  coreCorrectionReview: import("./correction-review.js").CorrectionReview;
  coreCorrectionPreview: import("./document/correction.js").CorrectionPreview;
  coreCandidateLoad: DocumentMergeResult & { root: string; sourceSnapshotId: string; warnings: ImportDiagnostic[] };
  corePdfMapping: PdfMapping;
  corePdfTasks: PdfParseTaskRecord[];
  corePdfPreviewVerification: VerificationPreview;
  corePdfReadVerification: import("./verification.js").VerificationRecord[];
  coreTranslationRead: TranslationReadCommandResult;
}

export type ProjectQuery = Extract<Command, { type: keyof QueryResults }>;
export type ProjectCommand = Exclude<Command, ProjectQuery>;

export function isProjectQuery(request: Command): request is ProjectQuery {
  if (typeof request?.type !== "string" || !Object.hasOwn(projectOperations, request.type))
    throw new Error("不支持的工程操作。");
  return projectOperations[request.type] === "query";
}

export interface ProjectHead {
  root: string;
  currentRevision?: string | null;
}

export type ProjectChange =
  | { kind: "directory"; paths: string[] }
  | { kind: "document"; path: string }
  | { kind: "current"; revisionId: string | null }
  | { kind: "annotations" | "verification"; revisionId: string }
  | { kind: "translation"; revisionId: string; language: "zh" | "en" }
  | { kind: "recover" }
  | { kind: "error"; message: string };

export interface ProjectChangeBatch {
  root: string;
  subscription: string;
  sequence: number;
  changes: ProjectChange[];
}

export interface Desktop {
  watchWindowClose(flush: () => Promise<boolean>): () => void;
  guardResultWrite(guard: (root: string, path: string, reserve: boolean) => boolean): () => void;
  parsing<T>(command: ParsingCommand): Promise<T>;
  agent<T>(command: AgentCommand): Promise<T>;
  watchAgent(listener: (update: ChatUpdate) => void): () => void;
  query<Q extends ProjectQuery>(request: Q): Promise<QueryResults[Q["type"]]>;
  invoke(command: Extract<ProjectCommand, { type: "coreMergePublish" | "coreCommit" }>): Promise<ProjectRevisionRecord>;
  invoke<T>(command: ProjectCommand): Promise<T>;
  choose(kind: "pdf" | "folder"): Promise<string | null>;
  watchProject(root: string, listener: (changes: ProjectChange[]) => void): () => void;
  openLink(url: string): Promise<void>;
  openFile(root: string, path: string): Promise<void>;
  /** 订阅 worker 发起的上传确认请求；返回取消订阅函数。 */
  watchPdfUploadConfirm(
    listener: (confirmation: PdfUploadConfirmation) => void,
    dismiss: (confirmationId: string) => void,
  ): () => void;
  /** renderer 显式确认或拒绝上传；未应答前 worker 不发起 POST。 */
  replyPdfUploadConfirm(reply: PdfUploadConfirmationReply): Promise<void>;
}

export type AgentApi = "openai-completions" | "openai-responses" | "anthropic-messages";
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";
export const thinkingLevels: ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
interface AgentServiceSettings {
  id: string;
  name: string;
  api: AgentApi;
  baseUrl: string;
  fingerprint?: string;
  hasKey: boolean;
  keyError?: boolean;
}
interface AgentModelSettings {
  id: string;
  serviceId: string;
  name: string;
  model: string;
  contextWindow: number;
  maxTokens: number;
  availableThinking: ThinkingLevel[];
  thinking: ThinkingLevel;
  vision?: boolean;
}
export interface AgentSettings {
  services: AgentServiceSettings[];
  models: AgentModelSettings[];
  selectedModelId: string;
  proxy: "direct" | "environment" | "custom";
  proxyUrl: string;
  search?: { hasKey: boolean; keyError?: boolean };
}
export const defaultAgentSettings: AgentSettings = {
  services: [
    {
      id: "default",
      name: "默认服务",
      api: "openai-completions",
      baseUrl: "",
      hasKey: false,
    },
  ],
  models: [
    {
      id: "default",
      serviceId: "default",
      name: "",
      model: "",
      contextWindow: 128000,
      maxTokens: 4096,
      availableThinking: ["off"],
      thinking: "off",
    },
  ],
  selectedModelId: "default",
  proxy: "direct",
  proxyUrl: "",
};
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  preview?: string;
  thinking?: string;
  status?: "error" | "aborted" | "unsent";
  tools?: ChatTool[];
}
export interface ChatTool {
  id: string;
  name: string;
  arguments: unknown;
  status: "running" | "done" | "error" | "aborted";
  output: string;
  details?: unknown;
}
export type AgentIntent =
  | { kind: "correction"; basis: "local" | "source" }
  | { kind: "result"; path: string; format: "note" | "explanation" | "memory" }
  | { kind: "annotation" };
export interface AgentAction {
  kind: "write" | "edit" | "shell" | "search" | "fetch" | "verify" | "correction" | "result" | "annotation";
  target: string;
  preview: string;
}
export interface ChatSession {
  approval?: AgentAction & { id: string };
  root: string;
  id: string;
  title: string;
  messages: ChatMessage[];
  busy: boolean;
  stopping: boolean;
  queued: (string | { text: string; preview: string })[];
  error?: string;
  revision: number;
  compacting?: boolean;
}
export type ChatStreamUpdate = Pick<ChatSession, "root" | "id" | "revision"> & {
  busy: true;
  baseRevision: number;
  message: ChatMessage & { id: "streaming"; role: "assistant" };
};
export type ChatUpdate = ChatSession | ChatStreamUpdate;
export type AgentCommand =
  | { type: "settings" }
  | { type: "listSkills" }
  | { type: "saveSkill"; id: string; content: string; version: string }
  | {
      type: "saveSettings";
      settings: AgentSettings;
      apiKeys?: Record<string, string>;
      clearKeyIds?: string[];
      apiKey?: string;
      clearKey?: boolean;
      exaApiKey?: string;
      clearExaKey?: boolean;
    }
  | { type: "selectModel"; modelId: string; thinking?: ThinkingLevel }
  | { type: "list"; root: string }
  | { type: "materials"; root: string }
  | { type: "create"; root: string }
  | { type: "open"; root: string; id: string }
  | { type: "branch"; root: string; id: string; messageId: string }
  | {
      type: "send";
      root: string;
      id: string;
      text: string;
      tab?: string;
      intent?: AgentIntent;
      selections?: ChatSelection[];
      attachments?: ChatAttachment[];
    }
  | { type: "decide"; root: string; id: string; requestId: string; allow: boolean; reservedPath?: string }
  | { type: "stop"; root: string; id: string };
