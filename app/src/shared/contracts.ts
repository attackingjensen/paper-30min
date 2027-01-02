import type { BaiduPdfParseOptions, ParsingCommand } from "./parsing.js";
import type { ImportDiagnostic } from "./arxiv.js";
import type { ResultOpenKind, ResultOpenPosition } from "./results.js";
export interface ProjectManifest {
  formatVersion: 3;
  id: string;
  name: string;
  source: { kind: "arxiv"; id: string } | { kind: "pdf" };
}
export type OpenResult =
  | { kind: "legacy"; version: 1 | 2; root: string }
  | { kind: "current"; root: string; manifest: ProjectManifest };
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

export type ManagedFileContent = Uint8Array | { bytes: Uint8Array; mime?: string };
export type TaskPhase = "preparing" | "confirming" | "running" | "committing" | "cancelling" | "recovering";
export interface TaskStatus {
  operationId: string;
  command: TaskCommand["type"];
  root?: string;
  language?: "zh" | "en";
  phase: TaskPhase | "completed" | "skipped" | "cancelled" | "failed" | "recovery-required";
}
export type TaskCommand =
  | { type: "coreTranslationStart"; root: string; operationId: string; language: "zh" | "en" }
  | { type: "corePdfImport"; root: string; operationId: string; sourceSnapshotId: string };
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
interface PdfPosition {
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
}
export interface Preferences {
  defaultFolder: string | null;
  recent: { root: string; name: string; legacyVersion?: 1 | 2 }[];
  resultOpen?: Partial<Record<ResultOpenKind, ResultOpenPosition>>;
}
export type Command =
  | { type: "preferences" }
  | { type: "setDefault"; folder: string | null }
  | { type: "setResultOpen"; kind: ResultOpenKind; position: ResultOpenPosition }
  | { type: "open"; root: string };
type ProjectCommand = Exclude<Command, { type: "preferences" }>;
export interface Desktop {
  parsing<T>(command: ParsingCommand): Promise<T>;
  agent<T>(command: AgentCommand): Promise<T>;
  query(request: { type: "preferences" }): Promise<Preferences>;
  invoke<T>(command: ProjectCommand): Promise<T>;
  choose(kind: "folder"): Promise<string | null>;
  openLink(url: string): Promise<void>;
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
interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  preview?: string;
  thinking?: string;
  status?: "error" | "aborted" | "unsent";
  tools?: ChatTool[];
}
interface ChatTool {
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
  | { type: "selectModel"; modelId: string; thinking?: ThinkingLevel };
