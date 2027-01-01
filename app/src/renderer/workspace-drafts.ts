import Type from "typebox";
import Schema from "typebox/schema";
import { IdSchema } from "../shared/document/anchor";
import { parseDocumentCorrection } from "../shared/document/correction";
import type { WorkspaceDraft, WorkspaceLayout } from "../shared/workspace";
import { CorrectionDrafts, type CorrectionDraft, type CorrectionOperation } from "./reader/correction-draft";
import { sourceValidator, type SourceDraft } from "./reader/source-draft";
import { createDraft, isDirty, isMarkdown, type MarkdownDraft } from "./useMarkdownDocuments";

const text = Type.String();
const version = Type.Literal(1);
const file = Type.Object({ text, version: Type.String({ minLength: 1 }) });
const markdownSchema = Schema.Compile(Type.Object({ version, path: text, file, text }));
const target = Type.Object({
  id: IdSchema,
  blockIndex: Type.Integer({ minimum: 0 }),
  label: text,
  text,
  kind: Type.Literal("unit"),
});
const correctionSchema = Schema.Compile(
  Type.Object({
    version,
    view: text,
    target: IdSchema,
    selected: Type.Boolean(),
    baseRevision: IdSchema,
    text,
    atoms: Type.Array(Type.Unknown()),
    atomEditor: Type.Union([
      Type.Null(),
      Type.Object({
        atomId: IdSchema,
        text,
        value: text,
        format: Type.Union([Type.Literal("latex"), Type.Literal("mathml"), Type.Literal("text")]),
      }),
    ]),
    operation: Type.Union([
      Type.Null(),
      Type.Object({ type: Type.Literal("unit-delete") }),
      Type.Object({ type: Type.Literal("unit-split"), parts: Type.Array(text) }),
      Type.Object({ type: Type.Literal("unit-merge"), target, previous: Type.Boolean() }),
      Type.Object({
        type: Type.Literal("unit-move"),
        target,
        position: Type.Union([Type.Null(), Type.Literal("before"), Type.Literal("after")]),
      }),
      Type.Object({ type: Type.Literal("figure-asset"), name: text, mime: text, data: text }),
    ]),
  }),
);

function invalid(): never {
  throw new Error("恢复草稿内容无效。");
}

const imageLimit = 32 * 1024 * 1024;
const encoded = new WeakMap<File, string>();
function parseCorrection(value: unknown) {
  if (!correctionSchema.Check(value)) invalid();
  const { baseRevision, text, atomEditor, operation } = value;
  const atoms = value.atoms.map((item) => {
    const edit = parseDocumentCorrection(item);
    if (edit.type !== "atom") invalid();
    return edit;
  });
  let restored: CorrectionOperation | null;
  if (operation?.type === "figure-asset") {
    if (operation.data.length > 4 * Math.ceil(imageLimit / 3)) invalid();
    const raw = atob(operation.data);
    if (raw.length > imageLimit) invalid();
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const file = new File([bytes], operation.name, { type: operation.mime });
    encoded.set(file, operation.data);
    restored = { type: "figure-asset", file };
  } else restored = operation;
  const draft: CorrectionDraft = { baseRevision, text, atomEditor, atoms, operation: restored, preview: null };
  return { ...value, draft };
}

async function encode(operation: CorrectionOperation | null) {
  if (operation?.type !== "figure-asset") return operation;
  const { file } = operation;
  if (file.size > imageLimit) throw new Error("换图文件超过 32 MiB，请重新选择。");
  let data = encoded.get(file);
  if (data === undefined) {
    data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error ?? new Error("读取换图文件失败。"));
      reader.onload = () => resolve(String(reader.result).split(",")[1]);
      reader.readAsDataURL(file);
    });
    encoded.set(file, data);
  }
  return { type: operation.type, name: file.name, mime: file.type, data };
}

export type DraftOwner = MarkdownDraft | CorrectionDrafts | SourceDraft;

export class WorkspaceDrafts {
  readonly markdown = new Map<string, MarkdownDraft>();
  readonly papers = new Map<string, CorrectionDrafts>();
  readonly damaged: WorkspaceDraft[] = [];

  constructor(
    layout: WorkspaceLayout | undefined,
    private readonly changed: () => void,
  ) {
    const tabs = layout?.panes.flatMap((pane) => pane.tabs) ?? [];
    for (const item of layout?.drafts ?? []) {
      try {
        const value: unknown = JSON.parse(item.payload);
        const tab = tabs.find((tab) => tab.key === item.tab);
        if (item.kind === "markdown") {
          if (
            !markdownSchema.Check(value) ||
            !isMarkdown(value.path) ||
            /[:\\]/.test(value.path) ||
            Array.from(value.path).some((c) => c.charCodeAt(0) < 32) ||
            /^(?:\.paper30min(?:-|\/)|\.pi\/|\.git\/)/i.test(value.path) ||
            value.path.split("/").some((part) => !part || part === "." || part === "..") ||
            this.markdown.has(value.path) ||
            (tab && value.path !== tab.path)
          )
            invalid();
          const draft = createDraft(value.path, value.file);
          draft.id = item.id;
          draft.text = value.text;
          draft.restored = true;
          this.markdown.set(value.path, draft);
        } else {
          const checkView = (view: string) => {
            if (
              !/^paper(:[0-9a-f-]+)?$/.test(view) ||
              (tab ? tab.kind !== "paper" || view !== tab.key : tabs.some((t) => t.key === view))
            )
              invalid();
            let paper = this.papers.get(view);
            if (!paper) {
              paper = new CorrectionDrafts(view);
              this.papers.set(view, paper);
            }
            return paper;
          };
          if (item.kind === "correction") {
            const { view, target, draft, selected } = parseCorrection(value);
            const paper = checkView(view);
            if (paper.get(target)) invalid();
            paper.ids.set(target, item.id);
            paper.save(target, draft);
            if (selected) paper.select(target);
          } else {
            if (!sourceValidator.Check(value)) invalid();
            const paper = checkView(value.view);
            if (paper.sources.has(value.revisionId)) invalid();
            paper.sources.set(value.revisionId, { ...value, id: item.id });
          }
        }
      } catch {
        this.damaged.push(item);
      }
    }
    for (const paper of this.papers.values()) paper.subscribe(changed);
  }

  get hasContent() {
    return (
      this.damaged.length > 0 ||
      Array.from(this.papers.values()).some((p) => p.size || p.sources.size) ||
      Array.from(this.markdown.values()).some(isDirty)
    );
  }
  paper(view: string) {
    let drafts = this.papers.get(view);
    if (!drafts) {
      drafts = new CorrectionDrafts(view);
      this.papers.set(view, drafts);
      drafts.subscribe(this.changed);
    }
    return drafts;
  }

  async snapshot(
    layout: WorkspaceLayout,
    { copyOnly, discarding }: { copyOnly?: boolean; discarding?: ReadonlySet<DraftOwner> } = {},
  ) {
    const tabs = layout.panes.flatMap((pane) => pane.tabs);
    const open = new Set(layout.recent);
    const result: WorkspaceDraft[] = this.damaged.map((item) => ({
      ...item,
      tab: item.tab && open.has(item.tab) ? item.tab : undefined,
    }));
    for (const draft of this.markdown.values()) {
      if (!isDirty(draft) || (draft.views.size === 1 && discarding?.has(draft))) continue;
      const { id, path, file, text } = draft;
      result.push({
        id,
        kind: "markdown",
        tab: tabs.find((tab) => tab.path === path)?.key,
        title: path,
        payload: JSON.stringify({ version: 1, path, file, text }),
      });
    }
    for (const [view, paper] of this.papers) {
      if (discarding?.has(paper)) continue;
      const tab = open.has(view) ? view : undefined;
      for (const draft of paper.sources.values()) {
        if (discarding?.has(draft)) continue;
        const { id, ...source } = draft;
        result.push({ id, kind: "source", tab, title: "来源冲突", payload: JSON.stringify(source) });
      }
      for (const target of paper.targets()) {
        const { preview: _preview, operation, ...draft } = paper.get(target)!;
        const id = paper.ids.get(target)!;
        const selected = paper.selectedTarget() === target;
        const asset = await encode(operation).catch((error: Error) => {
          if (!copyOnly || operation?.type !== "figure-asset") throw error;
          return { name: operation.file.name, error: error.message };
        });
        const payload = JSON.stringify({ version: 1, view, target, selected, ...draft, operation: asset });
        result.push({ id, kind: "correction", tab, title: "原文修正", payload });
      }
    }
    return result;
  }
}
