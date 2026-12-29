import Schema from "typebox/schema";
import { DocumentAnchorSchema } from "../shared/document/anchor.js";
import { readingProjection, type WorkspaceLayout } from "../shared/workspace.js";
import { relativePath, validateReading } from "./reading-state.js";

const anchorSchema = Schema.Compile(DocumentAnchorSchema);

function objectValue(value: unknown): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    throw new Error("工作区记录必须为 JSON 对象。");
  return value as Record<string, unknown>;
}

export function fields(value: unknown, required: string[], optional: string[] = []) {
  const record = objectValue(value);
  if (
    required.some((key) => !Object.hasOwn(record, key)) ||
    Object.keys(record).some((key) => !required.includes(key) && !optional.includes(key))
  )
    throw new Error("工作区记录包含缺失或不支持的字段。");
  return record;
}

function safeKey(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value === value.trim() &&
    !Array.from(value).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) &&
    !Object.hasOwn(Object.prototype, value) &&
    value !== "prototype"
  );
}

function filePath(value: unknown): string {
  if (typeof value !== "string") throw new Error("工作区文件路径无效。");
  relativePath(value);
  const first = value.split("/")[0].toLowerCase();
  if ([".paper30min", ".pi", ".git"].includes(first) || first.startsWith(".paper30min-"))
    throw new Error("工作区不能引用内部目录。");
  return value;
}

function pdfPosition(value: unknown) {
  fields(value, ["page", "x", "y", "zoom"], ["scrollStrategy", "spreadMode", "rotation"]);
}

export function validateLayout(value: unknown): WorkspaceLayout {
  const layout = fields(value, ["panes", "focused", "ratio", "recent", "pdf", "pdfViews", "reader"]);
  if (
    !Array.isArray(layout.panes) ||
    layout.panes.length < 1 ||
    layout.panes.length > 2 ||
    typeof layout.ratio !== "number" ||
    !Number.isFinite(layout.ratio) ||
    layout.ratio < 25 ||
    layout.ratio > 75 ||
    !Array.isArray(layout.recent)
  )
    throw new Error("工作区窗格、比例或最近视图无效。");

  const paneIds = new Set<string>();
  const tabs = new Map<string, { kind: unknown; path: unknown }>();
  let focusedActive: unknown;
  for (const value of layout.panes) {
    const pane = fields(value, ["id", "tabs", "active"]);
    if ((pane.id !== "a" && pane.id !== "b") || paneIds.has(pane.id) || !Array.isArray(pane.tabs))
      throw new Error("工作区窗格标识或页签无效。");
    paneIds.add(pane.id);
    if (pane.id === layout.focused) focusedActive = pane.active;
    if (
      (!pane.tabs.length && (layout.panes.length !== 1 || pane.active !== "")) ||
      (pane.tabs.length && !pane.tabs.some((tab) => objectValue(tab).key === pane.active))
    )
      throw new Error("工作区活动页签与窗格不一致。");

    for (const value of pane.tabs) {
      const tab = fields(value, ["key", "title", "kind"], ["path", "markdown"]);
      if (!safeKey(tab.key) || tabs.has(tab.key) || typeof tab.title !== "string")
        throw new Error("工作区页签标识无效或重复。");
      if (tab.kind === "file") {
        const file = filePath(tab.path);
        if (tab.markdown !== undefined) {
          fields(tab.markdown, ["mode", "scroll", "cursor"], ["readScroll", "selectionAnchor"]);
          if (!/\.(md|markdown)$/i.test(file)) throw new Error("Markdown 位置必须引用 Markdown 页签。");
        }
        if (tab.key === "paper" || tab.key === "notes") throw new Error("文件页签使用了虚拟文档标识。");
      } else if (tab.kind === "paper" || tab.kind === "notes") {
        if (
          tab.path !== undefined ||
          tab.markdown !== undefined ||
          (tab.key === "paper" && tab.kind !== "paper") ||
          (tab.key === "notes" && tab.kind !== "notes")
        )
          throw new Error("虚拟文档页签字段无效。");
      } else throw new Error("工作区页签类型无效。");
      tabs.set(tab.key, { kind: tab.kind, path: tab.path });
    }
  }
  if (typeof layout.focused !== "string" || !paneIds.has(layout.focused)) throw new Error("工作区焦点窗格不存在。");
  if (
    layout.recent.length !== tabs.size ||
    (tabs.size > 0 && layout.recent[0] !== focusedActive) ||
    layout.recent.some((key) => !safeKey(key) || !tabs.has(key)) ||
    new Set(layout.recent).size !== layout.recent.length
  )
    throw new Error("工作区最近视图引用无效或重复。");

  for (const [file, position] of Object.entries(objectValue(layout.pdf))) {
    if (!safeKey(file)) throw new Error("PDF 阅读位置的文件路径无效。");
    filePath(file);
    pdfPosition(position);
  }
  for (const [key, position] of Object.entries(objectValue(layout.pdfViews))) {
    const tab = tabs.get(key);
    if (tab?.kind !== "file" || typeof tab.path !== "string" || !/\.pdf$/i.test(tab.path))
      throw new Error("PDF 视图位置引用了不存在或类型不符的页签。");
    pdfPosition(position);
  }
  for (const [key, position] of Object.entries(objectValue(layout.reader))) {
    if (!(key === "paper" && !tabs.has(key)) && tabs.get(key)?.kind !== "paper")
      throw new Error("正文位置引用了不存在或类型不符的页签。");
    const reader = fields(
      position,
      ["revisionId", "view", "anchor", "parentSectionId", "excerpt", "offsetWithinAnchor", "scrollTop", "capturedAt"],
      ["language", "sourceLanguage"],
    );
    if (!anchorSchema.Check(reader.anchor) || reader.anchor.kind === "range")
      throw new Error("正文视图位置的锚点无效。");
  }

  const validated = value as WorkspaceLayout;
  validateReading(readingProjection(validated));
  return validated;
}
