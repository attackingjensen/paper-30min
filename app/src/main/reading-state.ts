import path from "node:path";
import type { ReadingState } from "../shared/contracts.js";
import { manifestName } from "./project-files.js";

const invalidName = /[<>:"/\\|?*]/;

export function validateReading(value: ReadingState): ReadingState {
  if (
    !value ||
    !Array.isArray(value.tabs) ||
    value.tabs.length > 100 ||
    typeof value.active !== "string" ||
    !value.pdf ||
    typeof value.pdf !== "object" ||
    Array.isArray(value.pdf) ||
    (value.pdfViews !== undefined &&
      (!value.pdfViews || typeof value.pdfViews !== "object" || Array.isArray(value.pdfViews)))
  )
    throw new Error("阅读位置文件已损坏。");
  for (const tab of value.tabs) {
    if (!tab || typeof tab.key !== "string" || typeof tab.title !== "string") throw new Error("文档标签无效。");
    if (tab.path) relativePath(tab.path);
    if (
      tab.markdown &&
      (!["read", "edit", "split"].includes(tab.markdown.mode) ||
        !Number.isFinite(tab.markdown.scroll) ||
        tab.markdown.scroll < 0 ||
        (tab.markdown.readScroll !== undefined &&
          (!Number.isFinite(tab.markdown.readScroll) || tab.markdown.readScroll < 0)) ||
        !Number.isInteger(tab.markdown.cursor) ||
        tab.markdown.cursor < 0 ||
        (tab.markdown.selectionAnchor !== undefined &&
          (!Number.isSafeInteger(tab.markdown.selectionAnchor) || tab.markdown.selectionAnchor < 0)))
    )
      throw new Error("Markdown 阅读位置无效。");
  }
  for (const file of Object.keys(value.pdf)) relativePath(file);
  for (const p of [...Object.values(value.pdf), ...Object.values(value.pdfViews ?? {})]) {
    if (
      !p ||
      !Number.isInteger(p.page) ||
      p.page < 1 ||
      !Number.isFinite(p.x) ||
      p.x < 0 ||
      !Number.isFinite(p.y) ||
      p.y < 0 ||
      !Number.isFinite(p.zoom) ||
      p.zoom < 0.2 ||
      p.zoom > 60 ||
      (p.scrollStrategy !== undefined && !["vertical", "horizontal"].includes(p.scrollStrategy)) ||
      (p.spreadMode !== undefined && !["none", "odd", "even"].includes(p.spreadMode)) ||
      (p.rotation !== undefined && (!Number.isInteger(p.rotation) || p.rotation < 0 || p.rotation > 3))
    )
      throw new Error("PDF 阅读位置无效。");
  }
  if (value.reader !== undefined) {
    if (!value.reader || typeof value.reader !== "object" || Array.isArray(value.reader))
      throw new Error("Full 阅读位置无效。");
    for (const [tab, p] of Object.entries(value.reader)) {
      if (
        !tab ||
        !p ||
        typeof p.revisionId !== "string" ||
        !["source", "translation"].includes(p.view) ||
        (p.language !== undefined && (p.view !== "translation" || !["en", "zh"].includes(p.language))) ||
        (p.sourceLanguage !== undefined && !["en", "zh", "other"].includes(p.sourceLanguage)) ||
        !p.anchor ||
        typeof p.anchor.kind !== "string" ||
        (p.parentSectionId !== null && typeof p.parentSectionId !== "string") ||
        typeof p.excerpt !== "string" ||
        p.excerpt.length > 4096 ||
        !Number.isFinite(p.offsetWithinAnchor) ||
        !Number.isFinite(p.scrollTop) ||
        p.scrollTop < 0 ||
        typeof p.capturedAt !== "string"
      )
        throw new Error("Full 阅读位置无效。");
    }
  }
  return value;
}

export function validName(name: string) {
  if (
    !name ||
    name !== name.trim() ||
    invalidName.test(name) ||
    Array.from(name).some((character) => character.charCodeAt(0) < 32) ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ||
    name === "." ||
    name === ".."
  ) {
    throw new Error("名称不可为空，也不能包含路径分隔符或 Windows 保留字符。");
  }
}

export function relativePath(value: string) {
  if (typeof value !== "string" || !value || value.includes("\\") || path.posix.isAbsolute(value))
    throw new Error("需要工程内相对路径。");
  const parts = value.split("/");
  parts.forEach(validName);
  if (parts[0].toLowerCase() === manifestName || parts[0].startsWith(".paper30min-"))
    throw new Error("不能操作工程清单或内部临时文件。");
  return value;
}
