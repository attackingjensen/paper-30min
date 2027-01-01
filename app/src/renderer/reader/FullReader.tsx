import { unitLogicalText } from "../../shared/document/correction";
import { Menu } from "@base-ui/react/menu";
import { ArrowLeft, Columns2, FileSearch, FileText, FolderOpen, MessageSquareText, PencilLine } from "lucide-react";
import type { PdfReferenceChoice } from "../../shared/pdf-reference";
import { DocumentActions } from "../DocumentTabs";
import type { ResultCard } from "../../shared/results";
import type { ResultDrafts } from "../useMarkdownDocuments";
import { ReaderResults, resultAnchor, ResultIssues, useReaderResults, type OpenResult } from "./ReaderResults";
import { ResultDialog, useResultMarks, positionAnchorSelector, type ResultTarget } from "./ResultMarks";
import { sourceDraft, restoreSource, type SourceDraft } from "./source-draft";
import type { CorrectionDrafts } from "./correction-draft";
// Full 全文阅读器（SPEC-reader §1–2，paper-30min-qa3.1）。
// 只消费 project-core current revision 的文档树投影；不读取 source-base、
// 原始 HTML 或云端 Markdown 作为另一份正文。渲染层不发隐式远端请求：
// 图片经 paper30min 受管协议，外链经主进程受控打开入口。
import {
  Fragment,
  useSyncExternalStore,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  memo,
} from "react";
import { createPortal } from "react-dom";
import { ReaderNavigation } from "./ReaderNavigation";
import katex from "katex";
import "katex/dist/katex.min.css";
import type { ProjectChange, ProjectRevisionContext } from "../../shared/contracts";
import "./reader.css";
import type { DocumentTree } from "../../shared/document/tree";
import { createRangeAnchor, type DocumentAnchor } from "../../shared/document/anchor";
import type { ReaderSelection } from "../../shared/reader/reader-selection";
import { selectionContext, type SelectionQuestion } from "../../shared/chat-selection";
import type { AnnotationSidecar, TextAnnotation } from "../../shared/annotations/records";
import type { AnnotationMutation } from "../../shared/annotations/commands";
import { buildReaderProjection, type ReaderItem, type ReaderProjection } from "../../shared/reader/projection";
import { buildSelectionIndex, mapDomSelection, type SelectionIndex } from "../../shared/reader/selection";
import {
  buildTranslationSelectionIndex,
  translationQuote,
  type TranslationSelectionIndex,
} from "../../shared/reader/translation-selection";
import { resolveReadingPosition, type ReadingPosition, type ReadingPositionAnchor } from "../../shared/reader/position";
import { collectReaderDiagnostics, type ReaderDiagnostic } from "../../shared/reader/diagnostics";
import { summarizeVerification, type VerificationRecord } from "../../shared/verification";
import { SourcePanel, sourcePanelFacts, type SourcePanelFacts } from "./SourcePanel";
import { ReaderVerification } from "./ReaderVerification";
import { CorrectionPage } from "./CorrectionPage";
import { ConflictHost, type SourcePreview } from "./ConflictHost";
import { ReadingLanguage, TranslationControls, TranslationFeedback } from "./TranslationControls";
import type { TranslationTarget } from "../TranslationTarget";
import { TranslationSession, type TranslationRequest } from "./translation-session";
import { StaleExpansionProvider, UnitBody, type StaleExpansionStore } from "./ReaderSentence";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { ReaderAnnotations, selectionExcerpt } from "./ReaderAnnotations";
import { SelectionToolbar } from "./SelectionToolbar";
import { EmptyState, InlineMessage } from "../ui/Feedback";
import { useArxivUpdate } from "./ArxivUpdates";
import { usePdfUpdate } from "./PdfUpdates";
import type { TranslationProjection, TranslationRawProjection } from "../../shared/translation/contracts";
import type { TranslationUnitView } from "../../shared/reader/translation-view";
import type { TranslationStartCommandResult } from "../../shared/contracts";

const desktop = window.desktop;
const translationStarts = new Map<string, Promise<TranslationStartCommandResult>>();

function runTranslation(request: Exclude<TranslationRequest, { type: "coreTranslationRead" | "coreTranslationStop" }>) {
  if (request.type !== "coreTranslationStart") return desktop.invoke<TranslationStartCommandResult>(request);
  const key = JSON.stringify([request.root, request.expectedBaseRevision, request.language]);
  const pending = translationStarts.get(key);
  if (pending) return pending;
  const started = desktop.invoke<TranslationStartCommandResult>(request).finally(() => translationStarts.delete(key));
  translationStarts.set(key, started);
  return started;
}

/** raw block 白名单（与 document-core rawHtmlTags 一致）：渲染层独立消毒，
 * 不信任磁盘字节一定经过提交校验；只保留无属性结构标签，
 * 脚本、事件处理器、远端资源与样式一律不进入 DOM。 */
const rawAllowedTags = new Set([
  "blockquote",
  "br",
  "code",
  "em",
  "li",
  "ol",
  "p",
  "pre",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "ul",
]);

function sanitizeRawHtml(html: string): string {
  const template = document.createElement("template");
  template.innerHTML = html;
  const walk = (parent: Element | DocumentFragment) => {
    for (const child of Array.from(parent.children)) {
      const tag = child.tagName.toLowerCase();
      if (!rawAllowedTags.has(tag)) {
        child.remove();
        continue;
      }
      for (const attribute of Array.from(child.attributes)) child.removeAttribute(attribute.name);
      walk(child);
    }
  };
  walk(template.content);
  return template.innerHTML;
}

interface PreparedBlocks {
  formulas: Map<string, string>;
  diagnostics: ReaderDiagnostic[];
}

interface ReaderState {
  root: string;
  revisionId: string;
  tree: DocumentTree;
  projection: ReaderProjection;
  blocks: PreparedBlocks;
  index: SelectionIndex;
  facts: SourcePanelFacts;
  context: ProjectRevisionContext;
  snapshot: Record<string, unknown>;
}

/** 位置通知：changed/removed 的显式提示与 removed 摘录（不参与相似匹配）。 */
interface PositionNotice {
  text: string;
  excerpt: string | null;
}

/** 捕获时锚点所属父 section：removed 回退规则的唯一依据。 */
function parentSectionOf(tree: DocumentTree, anchor: ReadingPositionAnchor): string | null {
  switch (anchor.kind) {
    case "section":
      return tree.sections[anchor.sectionId]?.parentSectionId ?? null;
    case "unit":
      return tree.units[anchor.unitId]?.sectionId ?? null;
    case "sentence":
      return tree.units[tree.sentences[anchor.sentenceId]?.unitId ?? ""]?.sectionId ?? null;
    case "atom":
      return tree.units[tree.atoms[anchor.atomId]?.unitId ?? ""]?.sectionId ?? null;
    case "block":
      return tree.blocks.find((block) => block.id === anchor.blockId)?.sectionId ?? null;
  }
}

function originalPages(tree: DocumentTree, anchors: DocumentAnchor[], pageCount: number) {
  const pages = new Set<number>();
  for (const anchor of anchors) {
    const nodes = anchor.kind === "range" ? anchor.ranges : [anchor];
    for (const node of nodes) {
      const source =
        "unitId" in node
          ? tree.units[node.unitId]
          : node.kind === "section"
            ? tree.sections[node.sectionId]
            : tree.blocks.find((block) => block.id === node.blockId);
      if (!source?.sourceAliases?.length) return [];
      for (const alias of source.sourceAliases) {
        const match = /^page-([1-9]\d*)\/b\d+$/.exec(alias);
        if (!match || Number(match[1]) > pageCount) return [];
        pages.add(Number(match[1]));
      }
    }
  }
  return [...pages].sort((a, b) => a - b);
}

function prepareBlocks(projection: ReaderProjection): PreparedBlocks {
  const diagnostics = collectReaderDiagnostics(projection);
  const formulas = new Map<string, string>();
  for (const item of projection.items) {
    if (item.kind !== "formula" || item.source.format !== "latex") continue;
    try {
      const html = katex.renderToString(item.source.value, {
        throwOnError: true,
        trust: false,
        strict: "ignore",
        displayMode: true,
      });
      formulas.set(item.blockId, html);
    } catch {
      diagnostics.push({
        code: "formula-render-failed",
        message: "公式渲染失败，保留来源表示与诊断。",
        blockId: item.blockId,
      });
    }
  }
  return { formulas, diagnostics };
}

const FormulaView = memo(function FormulaView({
  item,
  rendered,
}: {
  item: Extract<ReaderItem, { kind: "formula" }>;
  rendered: string | undefined;
}) {
  return (
    <div className="reader-formula" data-block-id={item.blockId}>
      <div className="reader-formula-scroll">
        {rendered !== undefined ? (
          <div dangerouslySetInnerHTML={{ __html: rendered }} />
        ) : item.source.format === "mathml" ? (
          <div dangerouslySetInnerHTML={{ __html: item.source.value }} />
        ) : (
          <pre className="reader-formula-source">{item.source.value}</pre>
        )}
      </div>
      {rendered === undefined && item.source.format === "latex" && (
        <p className="reader-warning" role="note">
          公式渲染失败，保留来源表示与诊断。
        </p>
      )}
      {item.text && <p className="reader-formula-text">{item.text}</p>}
    </div>
  );
});
/** 语言视图的单元重译入口（SPEC §8.4）：正文、图注、表标题与表格单元共用。 */
function UnitRetranslateButton({ unitId, onRetranslate }: { unitId: string; onRetranslate: (unitId: string) => void }) {
  return (
    <Button
      variant="ghost"
      className="reader-retranslate-entry"
      aria-label={`重译单元 ${unitId.slice(0, 8)}`}
      onClick={() => onRetranslate(unitId)}
    >
      重译
    </Button>
  );
}

function FigureView({
  item,
  src,
  onNavigate,
  translatedUnit,
  onRetranslate,
}: {
  item: Extract<ReaderItem, { kind: "figure" }>;
  src: string;
  onNavigate: (unitId: string) => void;
  translatedUnit?: (unitId: string) => TranslationUnitView | undefined;
  onRetranslate?: (unitId: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  const captionText =
    item.caption?.sentences.flatMap((s) => s.parts.map((p) => (p.kind === "text" ? p.text : p.atom.text))).join("") ??
    "图片";
  return (
    <figure className="reader-figure" data-block-id={item.blockId}>
      {item.asset && !failed ? (
        <img src={src} alt={captionText} loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : (
        <div className="reader-figure-missing" role="img" aria-label={captionText}>
          图片不可用
        </div>
      )}
      {(item.warning || failed) && (
        <p className="reader-warning" role="note">
          {item.warning ?? "图片加载失败；正文其余内容不受影响。"}
        </p>
      )}
      {item.caption && (
        <figcaption data-unit-id={item.caption.unitId}>
          <UnitBody unit={item.caption} onNavigate={onNavigate} translation={translatedUnit?.(item.caption.unitId)} />
          {onRetranslate && <UnitRetranslateButton unitId={item.caption.unitId} onRetranslate={onRetranslate} />}
        </figcaption>
      )}
    </figure>
  );
}

function TableView({
  item,
  onNavigate,
  translatedUnit,
  onRetranslate,
}: {
  item: Extract<ReaderItem, { kind: "table" }>;
  onNavigate: (unitId: string) => void;
  translatedUnit?: (unitId: string) => TranslationUnitView | undefined;
  onRetranslate?: (unitId: string) => void;
}) {
  return (
    <div className="reader-table-scroll" data-block-id={item.blockId}>
      <table className="reader-table">
        {item.caption && (
          <caption data-unit-id={item.caption.unitId}>
            <UnitBody unit={item.caption} onNavigate={onNavigate} translation={translatedUnit?.(item.caption.unitId)} />
            {onRetranslate && <UnitRetranslateButton unitId={item.caption.unitId} onRetranslate={onRetranslate} />}
          </caption>
        )}
        <tbody>
          {item.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell) => (
                <td
                  key={cell.unitId}
                  data-unit-id={cell.unitId}
                  rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                  colSpan={cell.columnSpan > 1 ? cell.columnSpan : undefined}
                >
                  <UnitBody
                    unit={item.cells[cell.unitId]}
                    onNavigate={onNavigate}
                    translation={translatedUnit?.(cell.unitId)}
                  />
                  {onRetranslate && <UnitRetranslateButton unitId={cell.unitId} onRetranslate={onRetranslate} />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RawView({
  item,
  translation,
}: {
  item: Extract<ReaderItem, { kind: "raw" }>;
  translation?: TranslationRawProjection;
}) {
  // 渲染层按白名单独立消毒；结构限制必须可见，文本投影保证辅助技术可读。
  const html = useMemo(() => sanitizeRawHtml(item.html), [item.html]);
  return (
    <div className="reader-raw" data-block-id={item.blockId}>
      <div className="reader-raw-html" dangerouslySetInnerHTML={{ __html: html }} />
      {translation && translation.status !== "gap" && (
        <p className="reader-raw-translation" data-raw-translation-status={translation.status}>
          {translation.content}
          {translation.status === "stale" && <span className="reader-translation-note stale">已过期</span>}
          <span className="reader-translation-note">raw 仅文本投影，结构以原文为准</span>
        </p>
      )}
      <ul className="reader-raw-limitations">
        {item.limitations.map((limitation, index) => (
          <li key={index} className="reader-raw-limit">
            {limitation}
          </li>
        ))}
      </ul>
    </div>
  );
}

function UnitView({
  item,
  onNavigate,
  translation,
  onRetranslate,
}: {
  item: Extract<ReaderItem, { kind: "unit" }>;
  onNavigate: (unitId: string) => void;
  translation?: TranslationUnitView;
  /** 语言视图的强制重译入口（SPEC §8.4）；原文视图不提供。 */
  onRetranslate?: (unitId: string) => void;
}) {
  const Tag = item.unitKind === "reference" || item.unitKind === "footnote" ? "div" : "p";
  return (
    <Tag className={`reader-unit reader-unit-${item.unitKind}`} data-unit-id={item.unitId} data-block-id={item.blockId}>
      <UnitBody unit={item} onNavigate={onNavigate} translation={translation} />
      {onRetranslate && <UnitRetranslateButton unitId={item.unitId} onRetranslate={onRetranslate} />}
    </Tag>
  );
}

const ReaderBlocks = memo(function ReaderBlocks({
  state,
  view,
  results,
  onLocate,
  onOpenResult,
  onNavigate,
  onRetranslate,
}: {
  state: ReaderState;
  view: { projection: TranslationProjection; units: TranslationUnitView[] } | null;
  results: Map<string, ResultCard[]>;
  onLocate: (card: ResultCard) => void;
  onOpenResult: OpenResult;
  onNavigate: (unitId: string) => void;
  onRetranslate?: (unitId: string) => void;
}) {
  const { root, revisionId, projection, blocks } = state;
  const units = view && new Map(view.units.map((unit) => [unit.unitId, unit]));
  const translatedUnit = units ? (unitId: string) => units.get(unitId) : undefined;
  const sections = view?.projection.sections;
  const rawBlocks = view?.projection.rawBlocks;
  function renderBlock(item: ReaderItem) {
    switch (item.kind) {
      case "section": {
        if (!item.title) return null;
        const Level = (item.depth <= 5 ? `h${item.depth + 1}` : "h6") as "h2" | "h3" | "h4" | "h5" | "h6";
        const sectionTranslation = sections?.find((entry) => entry.sectionId === item.sectionId);
        return (
          <Level key={`section-${item.sectionId}`} data-section-id={item.sectionId}>
            {sectionTranslation && sectionTranslation.status !== "gap" ? sectionTranslation.content : item.title}
            {sectionTranslation?.status === "stale" && <span className="reader-translation-note stale">已过期</span>}
            {sectionTranslation?.status === "stale" && (
              <span className="reader-stale-source">最新原文：{sectionTranslation.source}</span>
            )}
          </Level>
        );
      }
      case "unit":
        return (
          <UnitView
            key={item.blockId}
            item={item}
            onNavigate={onNavigate}
            translation={translatedUnit?.(item.unitId)}
            onRetranslate={onRetranslate}
          />
        );
      case "formula":
        return <FormulaView key={item.blockId} item={item} rendered={blocks.formulas.get(item.blockId)} />;
      case "figure": {
        const src = item.asset
          ? "paper30min://project/image?" +
            new URLSearchParams({ root, path: `paper/revisions/${revisionId}/${item.asset.path}` })
          : "";
        return (
          <FigureView
            key={`${item.blockId}:${src}`}
            item={item}
            src={src}
            onNavigate={onNavigate}
            translatedUnit={translatedUnit}
            onRetranslate={onRetranslate}
          />
        );
      }
      case "table":
        return (
          <TableView
            key={item.blockId}
            item={item}
            onNavigate={onNavigate}
            translatedUnit={translatedUnit}
            onRetranslate={onRetranslate}
          />
        );
      case "raw":
        return (
          <RawView
            key={item.blockId}
            item={item}
            translation={rawBlocks?.find((entry) => entry.blockId === item.blockId)}
          />
        );
    }
  }
  return (
    <div className="tw:@container">
      <div
        className={
          results.size
            ? "tw:@min-[680px]:grid tw:@min-[680px]:grid-cols-[minmax(0,1fr)_200px] tw:gap-x-4 tw:@min-[680px]:[&>:not(aside)]:col-start-1"
            : undefined
        }
      >
        {projection.items.map((item) => {
          const id = item.kind === "section" ? item.sectionId : item.blockId;
          const cards = results.get(id);
          return (
            <Fragment key={id}>
              {renderBlock(item)}
              {cards && <ReaderResults cards={cards} onLocate={onLocate} onOpen={onOpenResult} />}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
});

interface SelectionToolbarState {
  range: Range;
  selection: ReaderSelection | null;
}

async function readSourceFacts(root: string, snapshot: ReaderState["snapshot"], context: ProjectRevisionContext) {
  let pdf = snapshot.kind === "pdf" ? snapshot : null;
  if (snapshot.kind === "pdf-parse" && typeof snapshot.parentSourceSnapshotId === "string") {
    const parent = await desktop
      .query({
        type: "coreReadSource",
        root,
        sourceSnapshotId: snapshot.parentSourceSnapshotId,
      })
      .catch(() => null);
    if (parent?.kind === "pdf") pdf = parent;
  }
  return sourcePanelFacts(snapshot, context.revision, pdf);
}

export async function readPaper(root: string, revision: ProjectRevisionContext["revision"]): Promise<ReaderState> {
  const [tree, snapshot, context] = await Promise.all([
    desktop.query({
      type: "coreReadDocument",
      root,
      revisionId: revision.revisionId,
      tree: "document",
    }),
    desktop.query({
      type: "coreReadSource",
      root,
      sourceSnapshotId: revision.sourceSnapshotId,
    }),
    desktop.query({
      type: "coreReadRevisionContext",
      root,
      revisionId: revision.revisionId,
    }),
  ]);
  const projection = buildReaderProjection(tree);
  return {
    root,
    revisionId: revision.revisionId,
    tree,
    projection,
    blocks: prepareBlocks(projection),
    index: buildSelectionIndex(projection),
    facts: await readSourceFacts(root, snapshot, context),
    context,
    snapshot,
  };
}

export function FullReader({
  active,
  initial,
  drafts,
  toolbarHost,
  prepareClose,
  onClose,
  onNewView,
  root,
  epoch = 0,
  initialLanguage,
  onInitialLanguageRead,
  onModelSettings,
  unsavedDrafts,
  onOpenResult,
  resultTarget,
  onLocateResult,
  onReference,
  originalPdf,
  onAsk,
  savedPosition = null,
  onPosition,
}: {
  active: boolean;
  initial?: ReaderState;
  root: string;
  drafts: CorrectionDrafts;
  prepareClose: (draft: SourceDraft, mode: "dismiss" | "return") => Promise<"keep" | "discard" | "cancel" | "failed">;
  toolbarHost: HTMLDivElement | null;
  onClose: () => void;
  onNewView: () => void;
  epoch?: number;
  initialLanguage: TranslationTarget;
  onInitialLanguageRead: () => void;
  onModelSettings: () => void;
  unsavedDrafts: ResultDrafts;
  onOpenResult: OpenResult;
  resultTarget?: ResultTarget;
  onLocateResult: (card: ResultCard) => void;
  onReference: (choice: PdfReferenceChoice, revisionId: string) => void;
  originalPdf?: { sourceSnapshotId: string; open: (page: number) => void };
  /** 解释/提问进入右侧持续对话；reader 不创建问答卡、不直接发送模型请求。 */
  onAsk?: (action: SelectionQuestion) => void;
  /** workspace 持久化的本窗格位置（挂载时快照）；恢复以锚点为权威。 */
  savedPosition?: ReadingPosition | null;
  /** 位置捕获回调：workspace 决定持久化时机；reader 不直接写文件。 */
  onPosition?: (position: ReadingPosition) => void;
}) {
  const prepared = useRef(initial);
  const [state, setState] = useState<ReaderState | null>(null);
  const [copyError, setCopyError] = useState("");
  const [resultEpoch, setResultEpoch] = useState(0);
  const results = useReaderResults(root, state, unsavedDrafts, epoch + resultEpoch);
  const [status, setStatus] = useState<"loading" | "empty" | "ready" | "error">("loading");
  const [message, setMessage] = useState("");
  const [toolbar, setToolbar] = useState<SelectionToolbarState | null>(null);
  const menuSelection = useRef<Range | null>(null);
  const [verification, setVerification] = useState<VerificationRecord[] | { error: string } | null>(null);
  const [verificationTarget, setVerificationTarget] = useState<{
    revisionId: string;
    anchor: Extract<DocumentAnchor, { kind: "range" }>;
    fileName: string | null;
  } | null>(null);
  const [annotations, setAnnotations] = useState<TextAnnotation[]>([]);
  const [annotationPanel, setAnnotationPanel] = useState(false);
  const [annotationDraft, setAnnotationDraft] = useState<{
    selection: ReaderSelection;
    record?: TextAnnotation;
  } | null>(null);
  const annotationInput = useRef<HTMLTextAreaElement>(null);
  const [annotationComment, setAnnotationComment] = useState("");
  const [annotationMessage, setAnnotationMessage] = useState("");
  const [annotationBusy, setAnnotationBusy] = useState(false);
  const [notice, setNotice] = useState<PositionNotice | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [pagePrompt, setPagePrompt] = useState<string | number[] | null>(null);
  // 修正宿主（SPEC-reader §8）：显式进入单元修正；发布成功后按新 revision 重读。
  const correctingUnit = useSyncExternalStore(drafts.subscribe, drafts.selectedTarget);
  const correctionFocus = useRef(false);
  // 来源候选冲突宿主（SPEC-reader §9）：候选与 current 明确区分，逐项解决后发布。
  const [preview, setPreview] = useState<SourcePreview | null>(null);
  const [sourceCloseFailure, setSourceCloseFailure] = useState<string>();
  const [unavailable, setUnavailable] = useState<{ draft: SourceDraft; message: string }>();
  function showCandidate(next: SourcePreview) {
    const id = next.candidate.revisionId;
    const saved = drafts.sources.get(id);
    if (saved) {
      try {
        setPreview(restoreSource(saved, next, state!.revisionId));
      } catch (e) {
        setUnavailable({ draft: saved, message: (e as Error).message });
      }
      return;
    }
    if (next.candidate.conflicts.length) drafts.changeSource(id, sourceDraft(drafts.view, next));
    setPreview(next);
  }
  async function reopenSource(draft: SourceDraft) {
    try {
      const candidate = await desktop.query({ type: "coreCandidateLoad", root, revisionId: draft.revisionId });
      showCandidate({ candidate, source: draft.source, warnings: candidate.warnings });
    } catch (e) {
      setUnavailable({ draft, message: (e as Error).message });
    }
  }
  async function closeSource(current: SourcePreview, mode: "return" | "dismiss") {
    const id = current.candidate.revisionId;
    const saved = drafts.sources.get(id);
    if (saved) {
      const action = await prepareClose(saved, mode);
      if (action === "cancel") return;
      if (action === "failed") {
        setSourceCloseFailure(id);
        return;
      }
      if (action === "discard" && drafts.sources.get(id) === saved) drafts.changeSource(id);
    }
    setSourceCloseFailure(undefined);
    setPreview((latest) => (latest === current ? null : latest));
  }
  const update = useArxivUpdate(state, showCandidate);
  const pdfUpdate = usePdfUpdate(state, showCandidate);
  const [localEpoch, setLocalEpoch] = useState(0);
  const [translations] = useState(() => {
    const session = new TranslationSession();
    session.restore(resultTarget ? (resultTarget.view?.language ?? null) : (savedPosition?.language ?? null));
    return session;
  });
  const [translationState, setTranslationState] = useState(() => translations.snapshot());
  const { language, view } = translationState;
  const translation = view?.projection ?? null;
  const translationViews = view?.units ?? null;
  // 全文重译单独确认（SPEC §8.4）：确认前不发起命令；取消不产生请求。
  const [confirmRetranslateFull, setConfirmRetranslateFull] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set<string>());
  const staleExpansion = useMemo<StaleExpansionStore>(
    () => ({
      has: (sentenceId) => expanded.has(sentenceId),
      toggle: (sentenceId) =>
        setExpanded((current) => {
          const next = new Set(current);
          if (!next.delete(sentenceId)) next.add(sentenceId);
          return next;
        }),
    }),
    [expanded],
  );
  const annotationRequest = useRef(0);
  const verificationRequest = useRef(0);
  const articleRef = useRef<HTMLElement | null>(null);
  const savedRef = useRef(resultTarget ? null : savedPosition);
  const located = useRef<ResultTarget | null>(null);
  const viewport = useRef<{
    align: () => void;
    save: () => ReadingPositionAnchor | undefined;
  } | null>(null);
  const onPositionRef = useRef(onPosition);
  onPositionRef.current = onPosition;
  const stateRef = useRef<ReaderState | null>(null);
  stateRef.current = state;

  const { translate, sendTranslation } = useMemo(() => {
    function translate(request: TranslationRequest | null) {
      setTranslationState(translations.snapshot());
      if (request) void sendTranslation(request);
    }

    async function sendTranslation(request: TranslationRequest) {
      let next: TranslationRequest | null;
      try {
        if (request.type === "coreTranslationRead") {
          next = translations.read(request, await desktop.query(request));
        } else if (request.type === "coreTranslationStop") {
          await desktop.invoke(request);
          next = translations.stopped(request);
        } else {
          next = translations.completed(request, await runTranslation(request));
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        next = translations.failed(request, reason.replace(/^Error invoking remote method '[^']+': Error: /, ""));
      }
      translate(next);
    }

    return { translate, sendTranslation };
  }, [translations]);
  const retranslateUnit = useCallback(
    (unitId: string) => translate(translations.maintain({ kind: "unit", unitId })),
    [translate, translations],
  );

  function readVerification() {
    if (!state || stateRef.current !== state || state.root !== root) return;
    const request = ++verificationRequest.current;
    const current = () => stateRef.current === state && verificationRequest.current === request;
    void desktop.query({ type: "corePdfReadVerification", root, revisionId: state.revisionId }).then(
      (records) => {
        if (current()) setVerification(records);
      },
      (error: Error) => {
        if (current())
          setVerification({ error: error.message.replace(/^Error invoking remote method '[^']+': Error: /, "") });
      },
    );
  }

  const refreshSidecars = useEffectEvent((changes?: ProjectChange[]) => {
    if (!state) return;
    const { revisionId } = state;
    if (!changes || changes.some((change) => change.kind === "annotations" && change.revisionId === revisionId)) {
      const request = ++annotationRequest.current;
      const current = () => stateRef.current === state && annotationRequest.current === request;
      void desktop.query({ type: "coreAnnotationRead", root, revisionId }).then(
        ({ sidecar }) => {
          if (current()) setAnnotations(sidecar.records);
        },
        (error: Error) => {
          if (current()) setAnnotationMessage(error.message);
        },
      );
    }
    if (!changes || changes.some((change) => change.kind === "verification" && change.revisionId === revisionId)) {
      readVerification();
    }
    if (
      language === null ||
      (changes &&
        !changes.some(
          (change) => change.kind === "translation" && change.revisionId === revisionId && change.language === language,
        ))
    )
      return;
    const read = translations.refresh({ root, revisionId });
    if (read) void sendTranslation(read);
  });

  const startInitialTranslation = useEffectEvent(() => {
    if (!initialLanguage || !state) return;
    onInitialLanguageRead();
    translate(translations.select(initialLanguage));
  });
  useEffect(() => {
    refreshSidecars();
    startInitialTranslation();
  }, [state]);

  useEffect(() => {
    const stop = desktop.watchProject(root, (changes) => {
      if (
        changes.some(
          (change) =>
            change.kind === "directory" ||
            change.kind === "document" ||
            change.kind === "translation" ||
            change.kind === "recover",
        )
      )
        setResultEpoch((value) => value + 1);
      if (changes.some((change) => change.kind === "recover" || change.kind === "current")) {
        setLocalEpoch((value) => value + 1);
      } else refreshSidecars(changes);
    });
    return () => {
      translations.document(null);
      stop();
    };
  }, [root, translations]);

  useEffect(() => {
    let disposed = false;
    (async () => {
      const first = prepared.current;
      prepared.current = undefined;
      const revision = first?.context.revision ?? (await desktop.query({ type: "coreOpen", root })).currentRevision;
      if (disposed) return;
      const current = stateRef.current;
      if (revision && current?.root === root && current.revisionId === revision.revisionId) {
        refreshSidecars();
        if (current.snapshot.kind === "pdf-parse") {
          const facts = await readSourceFacts(root, current.snapshot, current.context);
          if (
            !disposed &&
            (facts.pdfMissing !== current.facts.pdfMissing || facts.pdfSha256 !== current.facts.pdfSha256)
          )
            setState({ ...current, facts });
        }
        return;
      }
      setState(null);
      translations.document(null);
      setTranslationState(translations.snapshot());
      setConfirmRetranslateFull(false);
      setToolbar(null);
      setAnnotations([]);
      setVerification(null);
      setPagePrompt(null);
      if (!revision) {
        setStatus("empty");
        return;
      }
      setStatus("loading");
      const next = first ?? (await readPaper(root, revision));
      if (disposed) return;
      const saved = savedRef.current;
      translations.document(next, saved?.revisionId === next.revisionId ? saved.sourceLanguage : undefined);
      setTranslationState(translations.snapshot());
      setState(next);
      setStatus("ready");
    })().catch((error: Error) => {
      if (disposed) return;
      translations.document(null);
      setState(null);
      setMessage(error.message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
      setStatus("error");
    });
    return () => {
      disposed = true;
    };
  }, [root, epoch, localEpoch, translations]);

  const translationIndex = useMemo<TranslationSelectionIndex | null>(
    () =>
      translationViews && state && translation
        ? buildTranslationSelectionIndex(translationViews, state.projection, translation)
        : null,
    [translationViews, state, translation],
  );
  const dismissSelection = useCallback(() => setToolbar(null), []);

  // 选区交互：DOM 只承担交互，权威偏移经投影索引映射；工具条不破坏原生选择。
  // 语言视图选区只覆盖 ready/stale 译文片段（crd.4）：gap 原文与 stale 对照区
  // 不冒充译文 range；跨语言只按原句软映射，不做偏移互换。
  const refreshSelection = useCallback(() => {
    const article = articleRef.current;
    const current = state;
    if (!active || !article || !current) return;
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      setToolbar(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (!article.contains(range.commonAncestorContainer)) {
      setToolbar(null);
      return;
    }
    const inTranslation = language !== null;
    // stale 对照区展示最新原文（原文锚点）：在语言视图中不参与译文选区。
    // 两端分别检查：跨旧译文与对照区的选区共同祖先在对照区外，仍须拒绝。
    if (inTranslation) {
      const inStaleSource = (node: Node) => {
        const element = node instanceof Element ? node : node.parentElement;
        return element?.closest("[data-stale-source]") != null;
      };
      if (inStaleSource(range.startContainer) || inStaleSource(range.endContainer)) {
        setToolbar(null);
        return;
      }
    }
    const index = inTranslation ? translationIndex : current.index;
    if (!index) {
      setToolbar(null);
      return;
    }
    const mapping = mapDomSelection(range, index);
    if (mapping.ranges.length === 0 && mapping.degraded.length === 0) {
      setToolbar(null);
      return;
    }
    let annotationSelection: ReaderSelection | null = null;
    if (mapping.ranges.length > 0) {
      try {
        const source = inTranslation ? null : createRangeAnchor(current.tree, mapping.ranges);
        const snapshot = source?.quote ?? translationQuote(translationIndex!, mapping.ranges);
        if (mapping.degraded.length === 0) {
          if (inTranslation && translation?.translationRevision && language) {
            annotationSelection = {
              baseRevision: current.revisionId,
              originalAnchors: mapping.ranges.map(({ unitId, sentenceId }) => ({
                kind: "sentence",
                unitId,
                sentenceId,
              })),
              view: {
                kind: "translation",
                language,
                translationRevision: translation.translationRevision,
                ranges: mapping.ranges,
                quote: snapshot,
              },
            };
          } else if (source) {
            annotationSelection = {
              baseRevision: current.revisionId,
              originalAnchors: [source],
              view: { kind: "source" },
            };
          }
        }
      } catch {
        setToolbar(null);
        return;
      }
    }
    setCopyError("");
    setToolbar({ range, selection: annotationSelection });
  }, [active, state, language, translation, translationIndex]);

  useEffect(() => {
    if (!active) {
      setToolbar(null);
      return;
    }
    if (status !== "ready" || correctingUnit) return;
    document.addEventListener("selectionchange", refreshSelection);
    return () => {
      document.removeEventListener("selectionchange", refreshSelection);
    };
  }, [active, status, refreshSelection, correctingUnit]);

  useLayoutEffect(() => {
    const article = articleRef.current;
    const container = article?.parentElement;
    if (!state || !article || !container || correctingUnit) return;
    const toolbar = container.querySelector(":scope > .toolbar");
    const top = () => toolbar?.getBoundingClientRect().bottom ?? container.getBoundingClientRect().top;
    const candidates = article.querySelectorAll<HTMLElement>("[data-block-id], [data-section-id]");
    const feedback = article.querySelector<HTMLElement>(":scope > .reader-feedback")!;
    const overflowAnchor = container.style.overflowAnchor;
    container.style.overflowAnchor = "none";

    const saved = savedRef.current;
    if (saved) {
      const resolution = resolveReadingPosition(saved, {
        tree: state.tree,
        projection: state.projection,
        changeset: state.context.changeset,
        tombstones: state.context.tombstones,
      });
      const removed = resolution.status === "removed";
      setNotice(
        resolution.status === "restored"
          ? null
          : {
              text: resolution.notice,
              excerpt: removed ? resolution.tombstone?.excerpt || resolution.excerpt || null : null,
            },
      );
      const target = removed ? resolution.fallback : resolution.anchor;
      const element = target && article.querySelector<HTMLElement>(positionAnchorSelector(target));
      const offset = removed ? 0 : resolution.offsetWithinAnchor;
      container.scrollTop = element ? container.scrollTop + element.getBoundingClientRect().top - top() + offset : 0;
    }

    const measure = () => {
      const y = top();
      let start = 0;
      let end = candidates.length;
      while (start < end) {
        const mid = (start + end) >> 1;
        if (candidates[mid].getBoundingClientRect().bottom <= y + 1) start = mid + 1;
        else end = mid;
      }
      const element = candidates[start];
      return element
        ? { element, offset: y - element.getBoundingClientRect().top, scrollTop: container.scrollTop }
        : null;
    };

    let location = measure();
    const capture = (): ReadingPosition | null => {
      const pendingScroll = article.isConnected && location?.scrollTop !== container.scrollTop;
      if (pendingScroll) location = measure();
      if (!location) return null;
      const { element, offset, scrollTop } = location;
      const { unitId, sectionId, blockId } = element.dataset;
      const anchor: ReadingPositionAnchor = unitId
        ? { kind: "unit", unitId }
        : sectionId
          ? { kind: "section", sectionId }
          : { kind: "block", blockId: blockId! };
      const { language: selected, sourceLanguage } = translations.snapshot();
      return {
        revisionId: state.revisionId,
        ...(selected ? { view: "translation", language: selected } : { view: "source" }),
        ...(sourceLanguage ? { sourceLanguage } : {}),
        anchor,
        parentSectionId: parentSectionOf(state.tree, anchor),
        excerpt: (element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
        offsetWithinAnchor: offset,
        scrollTop,
        capturedAt: new Date().toISOString(),
      };
    };
    const save = () => {
      const position = capture();
      if (!position) return;
      savedRef.current = position;
      onPositionRef.current?.(position);
      return position.anchor;
    };
    const align = () => {
      if (location && container.scrollTop > 0) {
        // 内容变短时浏览器已把 scrollTop 限制在新文末，这部分位移不能算作用户滚动。
        const limit = container.scrollHeight - container.clientHeight;
        const scrolled = container.scrollTop - Math.min(location.scrollTop, limit);
        const shift = location.element.getBoundingClientRect().top - top() + location.offset + scrolled;
        if (Math.abs(shift) >= 1) container.scrollTop += shift;
      }
      location = measure();
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      if (location?.scrollTop !== container.scrollTop) align();
      // 文末反馈收起时浏览器会先缩短滚动范围，锚点对齐已无法滚回原位。
      const remaining = container.scrollHeight - container.clientHeight - container.scrollTop;
      const height = feedback.offsetHeight;
      feedback.style.minHeight = container.scrollTop > 0 && remaining < height ? `${height}px` : "";
      clearTimeout(timer);
      timer = setTimeout(save, 200);
    };
    viewport.current = { align, save };
    const observer = new ResizeObserver(align);
    observer.observe(article);
    observer.observe(container);
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      container.removeEventListener("scroll", onScroll);
      if (!drafts.selectedTarget()) save();
      viewport.current = null;
      feedback.style.minHeight = "";
      container.style.overflowAnchor = overflowAnchor;
    };
  }, [state, correctingUnit, drafts, translations]);

  useLayoutEffect(() => {
    viewport.current?.align();
  }, [language, translation]);

  useLayoutEffect(() => {
    viewport.current?.save();
  }, [language, translationState.sourceLanguage]);

  function clearSelection() {
    const selection = window.getSelection();
    if (selection?.rangeCount && articleRef.current?.contains(selection.getRangeAt(0).commonAncestorContainer))
      selection.removeAllRanges();
  }

  function ask(mode: "解释" | "提问") {
    if (!toolbar || !onAsk || !state) return;
    const { tree, revisionId } = state;
    let selection = toolbar.selection;
    let translatedBlock;
    if (!selection) {
      const blocks = Array.from(articleRef.current!.querySelectorAll<HTMLElement>("[data-block-id]")).filter(
        (element) => toolbar.range.intersectsNode(element),
      );
      if (!blocks.length) return;
      selection = {
        baseRevision: revisionId,
        originalAnchors: blocks.map((element) => ({ kind: "block", blockId: element.dataset.blockId! })),
        view: { kind: "source" },
      };
      if (
        translation?.translationRevision &&
        blocks.some((block) =>
          Array.from(
            block.querySelectorAll(
              '[data-translation-status]:not([data-translation-status="gap"]), [data-raw-translation-status]',
            ),
          ).some((node) => toolbar.range.intersectsNode(node)),
        )
      )
        translatedBlock = translation;
    }
    const target = selection.view.kind === "translation" || translatedBlock ? "译文" : "原文";
    const header = mode === "解释" ? `请解释以下${target}选区：` : `关于以下${target}选区，我想提问：`;
    const quote = selectionExcerpt(selection);
    const body = quote ? `> ${quote.split("\n").join("\n> ")}` : "（无法精确定位，已附整块内容。）";
    try {
      const excerpt = selectionContext(tree, selection, translatedBlock);
      if (excerpt.length > 100000) throw new Error("选区过长，请缩小范围后重新选择。");
      onAsk({
        text: `${header}\n${body}\n\n`,
        reference: {
          projectId: state.context.revision.projectId,
          paperId: tree.paperId,
          selection,
          excerpt,
          ...(translatedBlock && {
            blockTranslation: {
              language: translatedBlock.language,
              translationRevision: translatedBlock.translationRevision!,
            },
          }),
        },
      });
    } catch (error) {
      setCopyError((error as Error).message);
      return;
    }
    clearSelection();
    setToolbar(null);
  }

  async function mutateAnnotation(mutation: AnnotationMutation) {
    if (!state || annotationBusy) return;
    setAnnotationBusy(true);
    setAnnotationMessage("");
    try {
      const result = await desktop.invoke<{ sidecar: AnnotationSidecar }>({
        type: "coreAnnotationMutate",
        root,
        revisionId: state.revisionId,
        mutation,
      });
      if (!articleRef.current || stateRef.current !== state) return;
      annotationRequest.current++;
      setAnnotations(result.sidecar.records);
      setAnnotationDraft(null);
      setAnnotationComment("");
      setToolbar(null);
      clearSelection();
    } catch (error) {
      if (stateRef.current !== state) return;
      setAnnotationMessage((error as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
    } finally {
      setAnnotationBusy(false);
    }
  }

  function draftAnnotation(selection: ReaderSelection, record?: TextAnnotation) {
    clearSelection();
    setAnnotationDraft({ selection, ...(record ? { record } : {}) });
    setAnnotationComment(record?.comment ?? "");
    setAnnotationMessage("");
    setToolbar(null);
  }

  const verificationSummary = useMemo(
    () =>
      state && Array.isArray(verification)
        ? { counts: summarizeVerification(state.tree, verification).counts, records: verification }
        : null,
    [state, verification],
  );
  const jumpTo = useCallback((selector: string, range?: Range, focus = true) => {
    const article = articleRef.current;
    const container = article?.parentElement;
    const target = article?.querySelector<HTMLElement>(selector);
    if (!container || !target) return;
    const top =
      container.querySelector(":scope > .toolbar")?.getBoundingClientRect().bottom ??
      container.getBoundingClientRect().top;
    container.scrollTop = target.hasAttribute("data-paper-title")
      ? 0
      : container.scrollTop + (range ?? target).getBoundingClientRect().top - top - 12;
    viewport.current?.save();
    if (!range) target.dataset.readerJumpTarget = "true";
    if (focus) {
      target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    }
    window.setTimeout(() => target.removeAttribute("data-reader-jump-target"), 2000);
    return target;
  }, []);
  useLayoutEffect(() => {
    if (!resultTarget || !state || located.current === resultTarget) return;
    if (resultTarget.revisionId !== state.revisionId) {
      setNotice({ text: "正文已更新，请重新定位。", excerpt: null });
      return;
    }
    const next = resultTarget.view?.language ?? null;
    if (translations.snapshot().language !== next) translate(translations.restore(next));
  }, [resultTarget, state, translate, translations]);
  const resultMarks = useResultMarks({
    article: articleRef,
    cards: correctingUnit ? undefined : results.cards,
    target: !correctingUnit && state?.revisionId === resultTarget?.revisionId ? resultTarget : undefined,
    language,
    index: translationIndex,
    onTarget: (target, first) => {
      if (target === located.current || (target.view?.language ?? null) !== language) return;
      if (target.view && !translationIndex) return;
      located.current = target;
      if ((target.view || target.anchor.kind === "range") && !first) {
        setNotice({ text: "无法定位此处引用，请重新打开链接。", excerpt: target.view?.quote.text ?? null });
        return;
      }
      jumpTo(positionAnchorSelector(resultAnchor(target)), first, active);
    },
  });

  async function copyLink(selection: ReaderSelection) {
    try {
      const url = await desktop.query({ type: "coreCreateAnchorLink", root, selection });
      if (!articleRef.current || stateRef.current !== state) return;
      await navigator.clipboard.writeText(url);
      setToolbar(null);
    } catch (error) {
      setCopyError((error as Error).message);
    }
  }

  const navigateUnit = useCallback((unitId: string) => jumpTo(`[data-unit-id="${unitId}"]`), [jumpTo]);

  if (status === "loading") return <EmptyState>正在读取正文…</EmptyState>;
  if (status === "empty")
    return (
      <EmptyState className="full-reader-empty" role="status">
        尚未发布正文。完成导入后这里会显示全文。
      </EmptyState>
    );
  if (status === "error" || !state)
    return (
      <InlineMessage variant="error" className="full-reader-empty empty">
        正文不可读：{message || "revision 损坏或引用不完整。"}请重新导入或恢复工程，不会以旧内容冒充正文。
      </InlineMessage>
    );

  const { facts, blocks, tree, snapshot, context } = state;
  const selectedSource = toolbar?.selection?.view.kind === "source" && toolbar.selection.originalAnchors[0];
  const translationBusy = translationState.waiting || translationState.running;
  const matchedPdf =
    originalPdf &&
    snapshot.kind === "pdf-parse" &&
    snapshot.parentSourceSnapshotId === originalPdf.sourceSnapshotId &&
    !facts.pdfMissing
      ? originalPdf
      : null;
  function locateOriginal(selection?: ReaderSelection) {
    const anchor = viewport.current?.save();
    if (!originalPdf) return setPagePrompt("此工程没有可对照的原始 PDF。");
    if (!matchedPdf) return setPagePrompt("无法确认原始 PDF 与当前正文来自同一份文件。");
    const anchors = selection?.originalAnchors ?? (anchor ? [anchor] : []);
    const pages = originalPages(tree, anchors, facts.pageCount ?? 0);
    if (!pages.length) return setPagePrompt("当前内容没有可靠的原页页码。可从阅读导航打开原始 PDF 手动查看。");
    if (pages.length === 1) matchedPdf.open(pages[0]);
    else setPagePrompt(pages);
  }
  function openCorrection() {
    const anchor = viewport.current?.save();
    const article = articleRef.current;
    if (!article) return;
    const target = anchor && article.querySelector(positionAnchorSelector(anchor));
    const editable = "[data-unit-id], figure[data-block-id]";
    const current = target?.closest(editable) ?? target?.querySelector(editable);
    const next =
      current ??
      (target &&
        Array.from(article.querySelectorAll(editable)).find(
          (node) => target.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING,
        )) ??
      article.querySelector(editable);
    const unit =
      next?.getAttribute("data-unit-id") ?? next?.getAttribute("data-block-id") ?? drafts.targets().next().value;
    if (!unit) return;
    setToolbar(null);
    setConfirmRetranslateFull(false);
    correctionFocus.current = true;
    drafts.select(unit);
  }

  function comparePdf(choice: PdfReferenceChoice) {
    viewport.current?.save();
    const range = menuSelection.current;
    if (range && !range.collapsed && articleRef.current?.contains(range.commonAncestorContainer)) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    onReference(choice, context.revision.revisionId);
  }

  const controls = correctingUnit ? (
    <>
      <Button variant="ghost" onClick={() => drafts.select(null)}>
        <ArrowLeft />
        返回阅读
      </Button>
      <strong>修正原文</strong>
    </>
  ) : (
    <>
      <ReaderNavigation
        articleRef={articleRef}
        projection={state.projection}
        translation={translation}
        jumpTo={jumpTo}
      />
      <ReadingLanguage
        language={language}
        busy={translationBusy}
        onSwitch={(target) => {
          setConfirmRetranslateFull(false);
          setToolbar(null);
          translate(translations.select(target));
        }}
      />
      <Button
        variant="ghost"
        className="reader-notes"
        aria-label={`高亮与批注（${annotations.length}）`}
        aria-haspopup="dialog"
        onClick={() => setAnnotationPanel(true)}
      >
        <MessageSquareText aria-hidden />
        <span>批注{annotations.length ? ` · ${annotations.length}` : ""}</span>
      </Button>
      <DocumentActions
        onBeforeOpen={() => {
          const selection = window.getSelection();
          menuSelection.current = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
        }}
        onClose={onClose}
        onNewView={() => {
          viewport.current?.save();
          onNewView();
        }}
      >
        <Menu.Item
          className="choice-row"
          disabled={
            !drafts.size && !tree.blocks.some(({ kind }) => kind === "unit" || kind === "figure" || kind === "table")
          }
          onClick={openCorrection}
        >
          <PencilLine /> 修正原文
        </Menu.Item>
        <Menu.Item className="choice-row" onClick={() => locateOriginal()}>
          <FileText /> 定位原页
        </Menu.Item>
        <Menu.Item className="choice-row" onClick={() => comparePdf({ kind: "auto" })}>
          <Columns2 /> 在侧边对照 PDF
        </Menu.Item>
        <Menu.Item className="choice-row" onClick={() => comparePdf({ kind: "local" })}>
          <FolderOpen /> 自选 PDF 对照
        </Menu.Item>
        <Menu.Item className="choice-row" onClick={() => setPanelOpen(true)}>
          <FileSearch /> 来源与诊断
        </Menu.Item>
        {update.menu}
        {pdfUpdate.menu}
      </DocumentActions>
    </>
  );

  const content = correctingUnit ? (
    <CorrectionPage
      focusRequest={correctionFocus}
      root={root}
      drafts={drafts}
      tree={state.tree}
      baseRevision={state.revisionId}
      targetId={correctingUnit}
      onPublished={() => setLocalEpoch((value) => value + 1)}
    />
  ) : (
    <>
      <header className="reader-header">
        <h1 data-paper-title>
          {translation?.paperTitle && translation.paperTitle.status !== "gap"
            ? translation.paperTitle.content
            : (facts.title ?? "未命名论文")}
          {translation?.paperTitle?.status === "stale" && <span className="reader-translation-note stale">已过期</span>}
        </h1>
        {translation?.paperTitle?.status === "stale" && (
          <p className="reader-stale-source" data-paper-title-source>
            最新原文：{translation.paperTitle.source}
          </p>
        )}
        {facts.authors.length > 0 && <p className="reader-authors">{facts.authors.join("、")}</p>}
        {facts.canonicalId && <p className="reader-source">arXiv {facts.canonicalId}</p>}
        {annotationMessage && !annotationDraft && !annotationPanel && (
          <InlineMessage>{annotationMessage}</InlineMessage>
        )}
        <ReaderAnnotations
          article={articleRef}
          records={annotations}
          revisionId={state.revisionId}
          language={language}
          index={translationIndex}
          open={annotationPanel}
          busy={annotationBusy}
          error={annotationDraft ? "" : annotationMessage}
          onClose={() => setAnnotationPanel(false)}
          onLocate={jumpTo}
          onEdit={(record) => draftAnnotation(record.selection, record)}
          onDelete={(record) =>
            void mutateAnnotation({ action: "delete", id: record.id, expectedUpdatedAt: record.updatedAt })
          }
        />
        {annotationDraft && (
          <Dialog
            open
            title={annotationDraft.record ? "编辑批注" : "添加批注"}
            initialFocus={annotationInput}
            allowDismiss={!annotationBusy}
            onClose={() => setAnnotationDraft(null)}
            error={annotationMessage}
            footer={
              <>
                <Button disabled={annotationBusy} onClick={() => setAnnotationDraft(null)}>
                  取消
                </Button>
                <Button variant="primary" type="submit" disabled={annotationBusy || !annotationComment.trim()}>
                  保存批注
                </Button>
              </>
            }
            onSubmit={(event) => {
              event.preventDefault();
              const record = annotationDraft.record;
              void mutateAnnotation(
                record
                  ? { action: "edit", id: record.id, expectedUpdatedAt: record.updatedAt, comment: annotationComment }
                  : {
                      action: "create",
                      selection: annotationDraft.selection,
                      kind: "note",
                      comment: annotationComment,
                    },
              );
            }}
          >
            <blockquote className="reader-annotation-quote">{selectionExcerpt(annotationDraft.selection)}</blockquote>
            <label className="ui-field">
              批注内容
              <textarea
                className="ui-input"
                ref={annotationInput}
                rows={5}
                disabled={annotationBusy}
                value={annotationComment}
                maxLength={100000}
                required
                onChange={(event) => setAnnotationComment(event.target.value)}
              />
            </label>
          </Dialog>
        )}
      </header>
      <TranslationControls
        state={translationState}
        onSourceChange={(source) => {
          setConfirmRetranslateFull(false);
          translations.correctSource(source);
          setTranslationState(translations.snapshot());
        }}
        confirmingFullRetranslate={confirmRetranslateFull && translation !== null}
        onAction={(action) => translate(translations.maintain(action))}
        onRetranslateFull={() => setConfirmRetranslateFull(true)}
        onConfirmFullRetranslate={() => {
          setConfirmRetranslateFull(false);
          translate(translations.maintain({ kind: "full" }));
        }}
        onCancelFullRetranslate={() => setConfirmRetranslateFull(false)}
      />
      {pagePrompt && (
        <Dialog
          open
          title={typeof pagePrompt === "string" ? "无法定位原页" : "选择原页"}
          description={typeof pagePrompt === "string" ? pagePrompt : "当前内容对应多个页面，仅页级定位。"}
          onClose={() => setPagePrompt(null)}
          footer={<Button onClick={() => setPagePrompt(null)}>继续阅读</Button>}
        >
          {Array.isArray(pagePrompt) && matchedPdf && (
            <div className="tw:flex tw:flex-wrap tw:gap-2 tw:px-5 tw:pt-3">
              {pagePrompt.map((page) => (
                <Button key={page} onClick={() => matchedPdf.open(page)}>
                  第 {page} 页
                </Button>
              ))}
            </div>
          )}
        </Dialog>
      )}
      {verificationTarget && (
        <ReaderVerification
          root={root}
          {...verificationTarget}
          onRecorded={readVerification}
          onClose={() => setVerificationTarget(null)}
        />
      )}
      {panelOpen && (
        <Dialog open title="来源与诊断" className="reader-source-dialog" onClose={() => setPanelOpen(false)}>
          <SourcePanel
            facts={facts}
            diagnostics={blocks.diagnostics}
            tombstones={state.context.tombstones}
            verification={verificationSummary}
            verificationError={verification && "error" in verification ? verification.error : null}
            onRetryVerification={() => {
              setVerification(null);
              readVerification();
            }}
            onLocate={(blockId) => {
              setPanelOpen(false);
              requestAnimationFrame(() => jumpTo(`[data-block-id="${blockId}"]`));
            }}
          />
        </Dialog>
      )}
      {Array.from(drafts.sources.values(), (draft) => (
        <InlineMessage key={draft.id}>
          <Button onClick={() => void reopenSource(draft)}>
            继续处理来源冲突 · {draft.source.kind === "arxiv" ? draft.source.canonicalId : draft.source.label}
          </Button>
          {draft.baseRevision !== state.revisionId && "正文已更新，请核对原选择。"}
        </InlineMessage>
      ))}
      {unavailable && (
        <Dialog
          open
          title="来源冲突草稿无法直接恢复"
          description={unavailable.message}
          onClose={() => setUnavailable(undefined)}
          footer={
            <Button
              onClick={() => {
                setUnavailable(undefined);
                void reopenSource(unavailable.draft);
              }}
            >
              重试读取候选
            </Button>
          }
        >
          <p>
            草稿基线 {unavailable.draft.baseRevision}　当前正文 {state.revisionId}
          </p>
          <div className="tw:max-h-[50vh] tw:overflow-auto">
            {unavailable.draft.conflicts.map(({ id, current, candidate, unitIds }) => (
              <div key={id}>
                <strong>
                  原选择　
                  {unavailable.draft.resolutions[id] === "current"
                    ? "保留本地正文"
                    : unavailable.draft.resolutions[id] === "candidate"
                      ? "采用来源候选"
                      : "尚未选择"}
                </strong>
                <label>
                  原本地正文
                  <textarea className="ui-input" readOnly value={current} />
                </label>
                <label>
                  原来源候选
                  <textarea className="ui-input" readOnly value={candidate} />
                </label>
                {unitIds.map((unitId) => (
                  <label key={unitId}>
                    当前正文
                    <textarea
                      className="ui-input"
                      readOnly
                      value={state.tree.units[unitId] ? unitLogicalText(state.tree, unitId) : "原段落已删除"}
                    />
                  </label>
                ))}
              </div>
            ))}
          </div>
        </Dialog>
      )}
      {update.picker}
      {pdfUpdate.dialog}
      {preview && (
        <ConflictHost
          key={preview.candidate.revisionId}
          root={root}
          {...preview}
          failedDraft={
            sourceCloseFailure === preview.candidate.revisionId
              ? drafts.sources.get(preview.candidate.revisionId)
              : undefined
          }
          currentTree={state.tree}
          onChange={(change) => {
            const next = { ...preview, ...change };
            const id = next.candidate.revisionId;
            if (change.candidate) drafts.changeSource(id, sourceDraft(drafts.view, next, drafts.sources.get(id)));
            setPreview(next);
          }}
          onClose={(mode) => closeSource(preview, mode)}
          onPublished={() => {
            drafts.changeSource(preview.candidate.revisionId);
            setSourceCloseFailure(undefined);
            setPreview(null);
            setLocalEpoch((value) => value + 1);
          }}
        />
      )}
      {notice && (
        <InlineMessage variant="warning" className="reader-position-notice">
          <p>{notice.text}</p>
          {notice.excerpt && <blockquote className="reader-position-excerpt">{notice.excerpt}</blockquote>}
          <Button onClick={() => setNotice(null)}>知道了</Button>
        </InlineMessage>
      )}
      <ResultIssues issues={results.issues} error={results.error} />
      <ResultDialog {...resultMarks} onLocate={onLocateResult} onOpen={onOpenResult} />
      <ReaderBlocks
        results={results.groups}
        onLocate={onLocateResult}
        onOpenResult={onOpenResult}
        state={state}
        view={translationState.canTranslate || translation?.translationRevision ? view : null}
        onNavigate={navigateUnit}
        onRetranslate={language && translationState.canTranslate ? retranslateUnit : undefined}
      />
      <footer className="reader-feedback">
        {update.feedback}
        {pdfUpdate.feedback}
        <TranslationFeedback
          state={translationState}
          onSettings={onModelSettings}
          onStop={() => {
            setConfirmRetranslateFull(false);
            translate(translations.stop());
          }}
        />
      </footer>
      {active && toolbar && (
        <SelectionToolbar range={toolbar.range} onDismiss={dismissSelection}>
          {!toolbar.selection && (
            <span className="reader-selection-degraded" role="note">
              含不可精确映射内容
            </span>
          )}
          <Button onClick={() => ask("解释")}>解释</Button>
          <Button onClick={() => ask("提问")}>提问</Button>
          {toolbar.selection && (
            <>
              <Button
                disabled={annotationBusy}
                onClick={() =>
                  void mutateAnnotation({
                    action: "create",
                    selection: toolbar.selection!,
                    kind: "highlight",
                    comment: "",
                  })
                }
              >
                高亮
              </Button>
              <Button disabled={annotationBusy} onClick={() => draftAnnotation(toolbar.selection!)}>
                批注
              </Button>
              <Button onClick={() => void copyLink(toolbar.selection!)}>复制链接</Button>
              {originalPdf && <Button onClick={() => locateOriginal(toolbar.selection!)}>定位原页</Button>}
              {matchedPdf && selectedSource && selectedSource.kind === "range" && (
                <Button
                  aria-haspopup="dialog"
                  onClick={() => {
                    setVerificationTarget({
                      revisionId: state.revisionId,
                      anchor: selectedSource,
                      fileName: facts.pdfFileName,
                    });
                    clearSelection();
                    setToolbar(null);
                  }}
                >
                  登记核验
                </Button>
              )}
            </>
          )}
          {copyError && (
            <InlineMessage variant="error" role="alert">
              {copyError}
            </InlineMessage>
          )}
        </SelectionToolbar>
      )}
    </>
  );
  return (
    <StaleExpansionProvider value={staleExpansion}>
      {toolbarHost && createPortal(controls, toolbarHost)}
      <article
        className={correctingUnit ? "full-reader reader-editing" : "full-reader"}
        data-revision-id={state.revisionId}
        data-language-view={language ?? "source"}
        data-result-related={resultTarget && (resultTarget.view?.language ?? null) !== language ? "" : undefined}
        ref={articleRef}
        onMouseUp={correctingUnit ? undefined : refreshSelection}
        onKeyUp={correctingUnit ? undefined : refreshSelection}
      >
        {content}
      </article>
    </StaleExpansionProvider>
  );
}
