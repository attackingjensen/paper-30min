import { useEffect, useMemo, useRef, useState } from "react";
import { PDFViewer, type PDFViewerConfig, type PluginRegistry } from "@embedpdf/react-pdf-viewer";
import { DocumentManagerPlugin } from "@embedpdf/plugin-document-manager";
import { ScrollPlugin, ScrollStrategy, type ScrollState } from "@embedpdf/plugin-scroll";
import type { Action } from "@embedpdf/core";
import { SpreadPlugin, SpreadMode } from "@embedpdf/plugin-spread";
import { RotatePlugin } from "@embedpdf/plugin-rotate";
import { ViewportPlugin } from "@embedpdf/plugin-viewport";
import { ZoomPlugin } from "@embedpdf/plugin-zoom";
import wasmUrl from "@embedpdf/pdfium/pdfium.wasm?url";
import type { PdfSource, PdfPosition } from "../shared/contracts";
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
  | { kind: "ready"; source: PdfSource; notice: string };

export function PdfReader({
  root,
  path,
  managedOriginal,
  position,
  onPosition,
  revision,
}: {
  root: string;
  path: string;
  managedOriginal: boolean;
  position?: PdfPosition;
  revision: unknown;
  onPosition: (position: PdfPosition) => void;
}) {
  const [view, setView] = useState<PdfView>({ kind: "loading" });
  const initialPosition = useRef(position);
  useEffect(() => {
    let disposed = false;
    void window.desktop
      .query({ type: "readPdf", root, path })
      .then((source) => {
        if (disposed) return;
        setView((previous) => {
          if (previous.kind === "ready" && previous.source.sha256 === source.sha256)
            return previous.notice ? { ...previous, notice: "" } : previous;
          return {
            kind: "ready",
            source,
            notice: previous.kind === "ready" ? "PDF 已在外部修改，已重新载入。" : "",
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
          !managedOriginal && previous.kind === "ready"
            ? { ...previous, notice: `无法读取磁盘 PDF，当前内容已保留：${message}` }
            : { kind: "error", message },
        );
      });
    return () => {
      disposed = true;
    };
  }, [root, path, managedOriginal, revision]);
  const saved = initialPosition.current;
  if (view.kind === "loading") return <EmptyState>正在打开 PDF…</EmptyState>;
  if (view.kind === "error")
    return (
      <InlineMessage variant="error" className="pdf-error">
        {managedOriginal ? "原页不可用" : "PDF 打开失败"}：{view.message}
      </InlineMessage>
    );
  const { source, notice } = view;
  return (
    <section className="pdf-workspace">
      {notice && (
        <InlineMessage variant="error" className="notice error">
          {notice}
        </InlineMessage>
      )}
      <PdfDocument key={source.sha256} source={source} path={path} saved={saved} onPosition={onPosition} />
    </section>
  );
}

function PdfDocument({
  source,
  path,
  saved,
  onPosition,
}: {
  source: PdfSource;
  path: string;
  saved?: PdfPosition;
  onPosition: (p: PdfPosition) => void;
}) {
  const cleanup = useRef<(() => void) | null>(null);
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
  useEffect(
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
      const metrics = scroll.forDocument(documentId).getMetrics();
      const view = viewport.forDocument(documentId).getMetrics();
      pending = {
        page: metrics.currentPage,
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
      // A restored numeric zoom needs a request after measurement to release the layout gate in 2.15.1.
      if (e.documentId === documentId && !initialized && e.metrics.clientWidth > 0 && e.metrics.clientHeight > 0) {
        initialized = true;
        zoom.forDocument(documentId).requestZoom(saved!.zoom);
      }
    });
    const offReady = scroll.onLayoutReady((e) => {
      if (e.documentId !== documentId) return;
      if (restored) {
        save();
        return;
      }
      if (saved) viewport.forDocument(documentId).scrollTo({ x: saved.x, y: saved.y, behavior: "instant" });
      restored = true;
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
      if (layoutFrame !== undefined) {
        cancelAnimationFrame(layoutFrame);
        save();
      }
      flush();
      offResize();
      offReady();
      offScroll();
      offZoom();
      offLayout();
      window.removeEventListener("beforeunload", flush);
    };
    // Let the native Viewer handle password prompts, malformed files, and retries.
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
      .catch((e) => console.error("PDF open", e));
  }

  return (
    <div className="pdf-reader">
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
  );
}
