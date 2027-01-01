import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import {
  CommandsPlugin,
  PDFViewer,
  SelectionPlugin,
  type PDFViewerConfig,
  type PluginRegistry,
} from "@embedpdf/react-pdf-viewer";
import { DocumentManagerPlugin } from "@embedpdf/plugin-document-manager";
import { ScrollPlugin, ScrollStrategy, type ScrollScope, type ScrollState } from "@embedpdf/plugin-scroll";
import type { Action } from "@embedpdf/core";
import { PdfErrorCode } from "@embedpdf/models";
import { SpreadPlugin, SpreadMode } from "@embedpdf/plugin-spread";
import { RotatePlugin, type RotateScope } from "@embedpdf/plugin-rotate";
import { ViewportPlugin } from "@embedpdf/plugin-viewport";
import { ZoomPlugin, type ZoomScope } from "@embedpdf/plugin-zoom";
import wasmUrl from "@embedpdf/pdfium/pdfium.wasm?url";
import type { PdfSource, PdfPosition } from "../shared/contracts";
import { referenceLabel, type PdfReference } from "../shared/pdf-reference";
import { PdfMappingPanel } from "./PdfMappingPanel";
import { Button, IconButton } from "./ui/Button";
import { EmptyState, InlineMessage } from "./ui/Feedback";

const pdfViewerTheme = {
  preference: "light",
  light: {
    background: {
      app: "var(--canvas)",
      surface: "var(--surface)",
      surfaceAlt: "var(--surface-subtle)",
      elevated: "var(--surface)",
      overlay: "var(--backdrop)",
      input: "var(--surface)",
    },
    foreground: {
      primary: "var(--text)",
      secondary: "var(--text-secondary)",
      muted: "var(--muted)",
      disabled: "var(--muted)",
      onAccent: "var(--on-accent)",
    },
    border: {
      default: "var(--border)",
      subtle: "var(--border)",
      strong: "var(--border-strong)",
    },
    accent: {
      primary: "var(--accent)",
      primaryHover: "var(--accent-hover)",
      primaryActive: "var(--accent-hover)",
      primaryLight: "var(--accent-soft)",
      primaryForeground: "var(--on-accent)",
    },
    interactive: {
      hover: "var(--surface-hover)",
      active: "var(--surface-selected)",
      selected: "var(--surface-selected)",
      focus: "var(--focus)",
      focusRing: "var(--focus)",
    },
    state: {
      error: "var(--danger)",
      errorLight: "var(--danger-soft)",
      warning: "var(--warning)",
      warningLight: "var(--warning-bg)",
      success: "var(--success)",
      successLight: "var(--success-soft)",
      info: "var(--accent-ink)",
      infoLight: "var(--info-soft)",
    },
  },
} satisfies PDFViewerConfig["theme"];

type PdfView =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; source: PdfSource; notice?: { variant: "info" | "error"; message: string } };

interface PdfTools {
  scroll: ScrollScope;
  zoom: ZoomScope;
  rotate: RotateScope;
  totalPages: number;
}

interface PageTarget {
  page: number;
}

function validTarget(target: PageTarget | undefined, count: number) {
  return target && Number.isInteger(target.page) && target.page >= 1 && target.page <= count;
}

export function PdfReader({
  root,
  path,
  active,
  initialSource,
  onOpened,
  managedOriginal,
  reference,
  pairing,
  paperKey,
  target,
  onReturn,
  position,
  onPosition,
  revision,
}: {
  root: string;
  path: string;
  active: boolean;
  initialSource?: PdfSource;
  onOpened?: (error?: string) => void;
  managedOriginal: boolean;
  reference?: PdfReference;
  pairing?: string;
  paperKey?: string;
  target?: PageTarget;
  onReturn?: () => void;
  position?: PdfPosition;
  revision: unknown;
  onPosition: (position: PdfPosition) => void;
}) {
  const [view, setView] = useState<PdfView>(() =>
    initialSource ? { kind: "ready", source: initialSource } : { kind: "loading" },
  );
  const prepared = useRef(!!initialSource);
  const [retry, setRetry] = useState(0);
  const location = useRef(position);
  useEffect(() => {
    if (prepared.current) {
      prepared.current = false;
      return;
    }
    let disposed = false;
    void window.desktop
      .query({ type: "readPdf", root, path, reference })
      .then((source) => {
        if (disposed) return;
        setView((previous) => {
          if (previous.kind === "ready" && previous.source.sha256 === source.sha256)
            return previous.notice ? { kind: "ready", source: previous.source } : previous;
          return {
            kind: "ready",
            source,
            notice:
              previous.kind === "ready" ? { variant: "info", message: "PDF 已在外部修改，已重新载入。" } : undefined,
          };
        });
      })
      .catch((error: unknown) => {
        if (disposed) return;
        const message = (error instanceof Error ? error.message : String(error)).replace(
          /^Error invoking remote method '[^']+': Error: /,
          "",
        );
        setView((previous) =>
          !managedOriginal && !reference && previous.kind === "ready"
            ? { ...previous, notice: { variant: "error", message: `无法读取磁盘 PDF，当前内容已保留。${message}` } }
            : { kind: "error", message },
        );
      });
    return () => {
      disposed = true;
    };
  }, [root, path, managedOriginal, reference, revision, retry]);
  const notice =
    view.kind === "error"
      ? { variant: "error" as const, message: `${managedOriginal ? "原页不可用" : "PDF 打开失败"}。${view.message}` }
      : view.kind === "ready"
        ? view.notice
        : undefined;
  const back = (reference || onReturn) && (
    <>
      {reference && (
        <span className="pdf-pair" aria-label="PDF 对照身份">
          {referenceLabel(reference)} · {pairing}
        </span>
      )}
      {onReturn && (
        <Button variant="ghost" onClick={onReturn}>
          <ArrowLeft />
          返回正文
        </Button>
      )}
    </>
  );
  return (
    <section className="pdf-workspace" aria-label="PDF 查看器">
      {back && view.kind !== "ready" && <div className="pdf-context">{back}</div>}
      {view.kind === "loading" && <EmptyState role="status">正在打开 PDF…</EmptyState>}
      {notice && (
        <InlineMessage variant={notice.variant} className="pdf-message">
          <span>{notice.message}</span>
          {notice.variant === "error" && (
            <Button
              onClick={() => {
                if (view.kind === "error") setView({ kind: "loading" });
                setRetry((value) => value + 1);
              }}
            >
              重新打开 PDF
            </Button>
          )}
        </InlineMessage>
      )}
      {view.kind === "ready" && (
        <PdfDocument
          key={view.source.sha256}
          source={view.source}
          path={path}
          active={active}
          onOpened={onOpened}
          position={location.current}
          target={target}
          back={back}
          mapping={
            reference &&
            paperKey &&
            !onOpened && (
              <PdfMappingPanel
                key={JSON.stringify([paperKey, reference])}
                root={root}
                path={path}
                reference={reference}
                revision={revision}
              />
            )
          }
          onPosition={(next) => {
            location.current = next;
            onPosition(next);
          }}
        />
      )}
    </section>
  );
}

function PdfDocument({
  source,
  path,
  active,
  onOpened,
  position,
  target,
  back,
  mapping,
  onPosition,
}: {
  source: PdfSource;
  path: string;
  active: boolean;
  onOpened?: (error?: string) => void;
  position?: PdfPosition;
  target?: PageTarget;
  back: ReactNode;
  mapping: ReactNode;
  onPosition: (p: PdfPosition) => void;
}) {
  const cleanup = useRef<(() => void) | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const isActive = useRef(active);
  const clearSelection = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    isActive.current = active;
    if (!active) clearSelection.current?.();
  }, [active]);
  const [saved] = useState(position);
  const [tools, setTools] = useState<PdfTools>();
  const [page, setPage] = useState(1);
  const requested = useRef(target);
  useLayoutEffect(() => {
    requested.current = target;
    if (tools && target && validTarget(target, tools.totalPages))
      tools.scroll.scrollToPage({ pageNumber: target.page, behavior: "instant" });
  }, [tools, target]);
  const onPositionRef = useRef(onPosition);
  onPositionRef.current = onPosition;
  const config = useMemo<PDFViewerConfig>(
    () => ({
      wasmUrl: new URL(wasmUrl, location.href).href,
      worker: true,
      fontFallback: null,
      fonts: { ui: null, signature: null },
      theme: pdfViewerTheme,
      i18n: { defaultLocale: "zh-CN" },
      disabledCategories: ["annotation", "redaction", "document-open"],
      ...(saved && { zoom: { defaultZoomLevel: saved.zoom } }),
      ...(saved?.scrollStrategy && { scroll: { defaultStrategy: saved.scrollStrategy as ScrollStrategy } }),
      ...(saved?.spreadMode && { spread: { defaultSpreadMode: saved.spreadMode as SpreadMode } }),
      ...(saved?.rotation !== undefined && { rotation: { defaultRotation: saved.rotation } }),
    }),
    [saved],
  );
  useLayoutEffect(
    () => () => {
      cleanup.current?.();
    },
    [],
  );

  function ready(registry: PluginRegistry) {
    const manager = registry.getPlugin<DocumentManagerPlugin>(DocumentManagerPlugin.id)!.provides();
    const scrollPlugin = registry.getPlugin<ScrollPlugin>(ScrollPlugin.id)!;
    const scroll = scrollPlugin.provides();
    const scrollStore = registry.getStore().getPluginStore<ScrollState, Action>(ScrollPlugin.id);
    const spread = registry.getPlugin<SpreadPlugin>(SpreadPlugin.id)!.provides();
    const rotate = registry.getPlugin<RotatePlugin>(RotatePlugin.id)!.provides();
    const viewport = registry.getPlugin<ViewportPlugin>(ViewportPlugin.id)!.provides();
    const zoom = registry.getPlugin<ZoomPlugin>(ZoomPlugin.id)!.provides();
    const documentId = "reading";
    const selection = registry.getPlugin<SelectionPlugin>(SelectionPlugin.id)!.provides();
    clearSelection.current = () => {
      if (manager.isDocumentOpen(documentId)) selection.clear(documentId);
    };
    const panel = host.current!.closest("main")!;
    const commands = registry.getPlugin<CommandsPlugin>(CommandsPlugin.id)!.provides();
    const bindings = new Set([...commands.getAllShortcuts().keys()].map((key) => commands.getCommandByShortcut(key)!));
    let enabled = true;
    const scopeShortcuts = (event: KeyboardEvent) => {
      const local =
        event.target === document.body
          ? isActive.current
          : event.target instanceof Node && panel.contains(event.target);
      if (local === enabled) return;
      enabled = local;
      for (const command of bindings) {
        commands.unregisterCommand(command.id);
        commands.registerCommand(local ? command : { ...command, shortcuts: undefined });
      }
    };
    document.addEventListener("keydown", scopeShortcuts, true);
    const pages = scroll.forDocument(documentId);
    let initialized = !saved;
    let restored = false;
    let pending: PdfPosition | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let layoutFrame: number | undefined;
    const flush = () => {
      if (timer) clearTimeout(timer);
      if (pending) {
        onPositionRef.current(pending);
        pending = undefined;
      }
    };
    const save = () => {
      if (!restored || !manager.isDocumentOpen(documentId)) return;
      const view = viewport.forDocument(documentId).getMetrics();
      pending = {
        page: pages.getCurrentPage(),
        x: view.scrollLeft,
        y: view.scrollTop,
        zoom: zoom.forDocument(documentId).getState().currentZoomLevel,
        scrollStrategy: scrollStore.getState().documents[documentId].strategy,
        spreadMode: spread.forDocument(documentId).getSpreadMode(),
        rotation: rotate.forDocument(documentId).getRotation(),
      };
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, 150);
    };
    const offResize = viewport.onViewportResize((e) => {
      if (e.documentId !== documentId || !e.metrics.clientWidth || !e.metrics.clientHeight) return;
      // A restored numeric zoom needs a request after measurement to release the layout gate in 2.15.1.
      if (!initialized) {
        initialized = true;
        zoom.forDocument(documentId).requestZoom(saved!.zoom);
      } else if (restored && manager.isDocumentOpen(documentId)) {
        const { isChanging, targetPage } = pages.getPageChangeState();
        if (isChanging) pages.scrollToPage({ pageNumber: targetPage, behavior: "instant" });
      }
    });
    const offPage = pages.onPageChange((event) => {
      setPage(event.pageNumber);
      save();
    });
    const offRotate = rotate.forDocument(documentId).onRotateChange(save);
    const offReady = scroll.onLayoutReady((e) => {
      if (e.documentId !== documentId) return;
      if (restored) {
        save();
        return;
      }
      setTools({
        scroll: pages,
        zoom: zoom.forDocument(documentId),
        rotate: rotate.forDocument(documentId),
        totalPages: e.totalPages,
      });
      setPage(e.pageNumber);
      restored = true;
      if (saved && !validTarget(requested.current, e.totalPages)) {
        const view = viewport.forDocument(documentId);
        const atOffset = pages.getMetrics({ ...view.getMetrics(), scrollLeft: saved.x, scrollTop: saved.y });
        if (validTarget(saved, e.totalPages) && atOffset.currentPage !== saved.page)
          pages.scrollToPage({ pageNumber: saved.page, behavior: "instant" });
        else view.scrollTo({ x: saved.x, y: saved.y, behavior: "instant" });
      }
    });
    const offScroll = viewport.onScrollChange((e) => {
      if (e.documentId === documentId) save();
    });
    const offZoom = zoom.onZoomChange((e) => {
      if (e.documentId === documentId) save();
    });
    const offLayout = scroll.onLayoutChange((e) => {
      if (e.documentId !== documentId || !restored) return;
      if (layoutFrame !== undefined) cancelAnimationFrame(layoutFrame);
      layoutFrame = requestAnimationFrame(() => {
        layoutFrame = undefined;
        save();
      });
    });
    window.addEventListener("beforeunload", flush);
    cleanup.current = () => {
      document.removeEventListener("keydown", scopeShortcuts, true);
      if (layoutFrame !== undefined) {
        cancelAnimationFrame(layoutFrame);
        save();
      }
      flush();
      offPage();
      offRotate();
      offResize();
      offReady();
      offScroll();
      offZoom();
      offLayout();
      window.removeEventListener("beforeunload", flush);
    };
    void manager
      .openDocumentBuffer({
        buffer: new Uint8Array(source.bytes).buffer,
        name: path,
        documentId,
        scale: saved?.zoom ?? 1,
        rotation: saved?.rotation ?? 0,
      })
      .toPromise()
      .then(({ task }) => task.toPromise())
      .then(
        () => onOpened?.(),
        (error) => {
          if (error?.reason?.code === PdfErrorCode.Password) onOpened?.();
          else onOpened?.("PDF 文件加载出错，请检查文件是否完整。");
        },
      );
  }

  return (
    <>
      <div className="pdf-context">
        {back}
        {tools &&
          target &&
          (validTarget(target, tools.totalPages) ? (
            <span role="status">原页第 {target.page} 页 · 仅页级定位</span>
          ) : (
            <InlineMessage variant="warning">无法定位原页。此 PDF 共 {tools.totalPages} 页，请手动翻页。</InlineMessage>
          ))}
        <div className="pdf-tools" role="group" aria-label="PDF 阅读工具">
          <IconButton
            label="PDF 上一页"
            disabled={!tools || page <= 1}
            onClick={() => tools?.scroll.scrollToPreviousPage("instant")}
          >
            <ChevronLeft />
          </IconButton>
          <span>{tools ? `${page} / ${tools.totalPages}` : "加载中…"}</span>
          <IconButton
            label="PDF 下一页"
            disabled={!tools || page >= tools.totalPages}
            onClick={() => tools?.scroll.scrollToNextPage("instant")}
          >
            <ChevronRight />
          </IconButton>
          <IconButton label="缩小 PDF" disabled={!tools} onClick={() => tools?.zoom.zoomOut()}>
            <ZoomOut />
          </IconButton>
          <IconButton label="放大 PDF" disabled={!tools} onClick={() => tools?.zoom.zoomIn()}>
            <ZoomIn />
          </IconButton>
          <IconButton label="顺时针旋转 PDF" disabled={!tools} onClick={() => tools?.rotate.rotateForward()}>
            <RotateCw />
          </IconButton>
        </div>
      </div>
      {mapping}
      <div className="pdf-reader" ref={host}>
        <PDFViewer
          config={config}
          onReady={ready}
          onInit={(container) => {
            // Viewer 2.15.1 does not expose SelectionLayer's color through its theme.
            // Target only its isolated text-selection rectangles, not PDF annotations.
            const style = document.createElement("style");
            style.textContent =
              '[style*="mix-blend-mode: multiply"][style*="isolation: isolate"] > div { background: color-mix(in srgb, var(--accent) 28%, transparent) !important; }';
            container.shadowRoot!.appendChild(style);
          }}
          style={{ width: "100%", height: "100%", minHeight: 0 }}
        />
      </div>
    </>
  );
}
