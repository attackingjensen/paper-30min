import { Code } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { DocumentTree } from "../../shared/document/tree";
import {
  atomPlaceholderToken,
  unitEditText,
  unitLogicalText,
  summarizeCorrectionChangeset,
  type AtomEdit,
  type DocumentCorrection,
} from "../../shared/document/correction";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import type { CorrectionDrafts, CorrectionDraft, CorrectionAtomEditorDraft } from "./correction-draft";
import { Button } from "../ui/Button";
import { ChoiceOption } from "../ui/Choice";
import { InlineMessage } from "../ui/Feedback";

const desktop = window.desktop;

type AtomNode = DocumentTree["atoms"][string];

const atomNames: Record<AtomNode["kind"], string> = {
  math: "行内公式",
  link: "链接",
  citation: "文献引用",
  "cross-reference": "交叉引用",
  "footnote-reference": "脚注引用",
  "inline-object": "行内对象",
};

const changeLabels: Record<string, string> = {
  retained: "保留",
  moved: "移动",
  changed: "内容变化",
  removed: "删除",
  added: "新增",
  conflicted: "冲突",
};

function createAtomEditorDraft(atom: AtomNode | AtomEdit): CorrectionAtomEditorDraft {
  return {
    atomId: "atomId" in atom ? atom.atomId : atom.id,
    text: atom.text,
    value:
      atom.kind === "math" || atom.kind === "inline-object" ? atom.source.value : atom.kind === "link" ? atom.href : "",
    format: atom.kind === "math" || atom.kind === "inline-object" ? atom.source.format : "text",
  };
}

function AtomEditor({
  atom,
  draft,
  onChange,
  onSave,
  onCancel,
}: {
  atom: AtomNode;
  draft: CorrectionAtomEditorDraft;
  onChange: (next: CorrectionAtomEditorDraft) => void;
  onSave: (edit: AtomEdit) => void;
  onCancel: () => void;
}) {
  const { text, value, format } = draft;
  const [error, setError] = useState("");
  function submit() {
    try {
      let edit: AtomEdit;
      if (atom.kind === "math" || atom.kind === "inline-object") {
        edit = { type: "atom", atomId: atom.id, expected: atom, kind: atom.kind, text, source: { format, value } };
      } else if (atom.kind === "link") {
        edit = { type: "atom", atomId: atom.id, expected: atom, kind: "link", text, href: value };
      } else if (atom.kind === "citation" || atom.kind === "cross-reference") {
        edit = {
          type: "atom",
          atomId: atom.id,
          expected: atom,
          kind: atom.kind,
          text,
          targetUnitId: atom.targetUnitId,
          ...(atom.kind === "cross-reference" && atom.sourceTarget ? { sourceTarget: atom.sourceTarget } : {}),
        };
      } else {
        edit = {
          type: "atom",
          atomId: atom.id,
          expected: atom,
          kind: "footnote-reference",
          text,
          targetUnitId: atom.targetUnitId,
        };
      }
      onSave(edit);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="correction-atom-editor" role="group" aria-label={`修正${atomNames[atom.kind]}`}>
      <p className="correction-atom-kind">{atomNames[atom.kind]}（类型不可在此改变）</p>
      <label>
        显示文本（占位）
        <input className="ui-input" value={text} onChange={(e) => onChange({ ...draft, text: e.target.value })} />
      </label>
      {(atom.kind === "math" || atom.kind === "inline-object") && (
        <>
          <label>
            来源表示
            <textarea
              className="ui-input"
              value={value}
              onChange={(e) => onChange({ ...draft, value: e.target.value })}
              rows={3}
            />
          </label>
          <label>
            格式
            <select
              className="ui-input"
              value={format}
              onChange={(e) => onChange({ ...draft, format: e.target.value as typeof format })}
            >
              <ChoiceOption icon={Code} value="latex">
                latex
              </ChoiceOption>
              <ChoiceOption icon={Code} value="mathml">
                mathml
              </ChoiceOption>
              <ChoiceOption icon={Code} value="text">
                text
              </ChoiceOption>
            </select>
          </label>
        </>
      )}
      {atom.kind === "link" && (
        <label>
          链接地址（https/http/mailto）
          <input className="ui-input" value={value} onChange={(e) => onChange({ ...draft, value: e.target.value })} />
        </label>
      )}
      {(atom.kind === "citation" || atom.kind === "cross-reference" || atom.kind === "footnote-reference") && (
        <p className="correction-atom-target">
          目标：{atom.targetUnitId ? <code>{atom.targetUnitId.slice(0, 8)}</code> : "未解析（保留来源文本）"}
        </p>
      )}
      {error && (
        <InlineMessage variant="error" className="correction-error">
          {error}
        </InlineMessage>
      )}
      <div className="correction-actions">
        <Button type="button" variant="primary" onClick={submit}>
          保存行内修正
        </Button>
        <Button type="button" onClick={onCancel}>
          取消
        </Button>
      </div>
    </div>
  );
}

export function CorrectionHost({
  root,
  drafts,
  tree,
  baseRevision,
  unitId,
  onPublished,
}: {
  root: string;
  drafts: CorrectionDrafts;
  tree: DocumentTree;
  baseRevision: string;
  unitId: string;
  onPublished: (revisionId: string) => void;
}) {
  const unit = tree.units[unitId];
  const saved = useSyncExternalStore(drafts.subscribe, () => drafts.get(unitId));
  const original = useMemo(() => (unit ? unitEditText(tree, unitId) : ""), [unit, tree, unitId]);
  const draft: CorrectionDraft = saved ?? {
    baseRevision,
    text: original,
    operations: [],
    atomEditor: null,
    preview: null,
  };
  const { text, operations: extraEdits, atomEditor } = draft;
  const atomEditing = atomEditor?.atomId ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [discarding, setDiscarding] = useState(false);
  const [conflict, setConflict] = useState(false);
  const baselineBroken = conflict || draft.baseRevision !== baseRevision;
  const preview = baselineBroken ? null : draft.preview;
  const checked = preview !== null && !Object.values(preview.impact).includes(null);
  function edit(changes: Partial<Pick<CorrectionDraft, "text" | "operations" | "atomEditor">>) {
    drafts.save(unitId, { ...draft, preview: null, ...changes });
    setError("");
  }

  const atoms = useMemo(() => {
    if (!unit) return [];
    return unit.sentenceIds.flatMap((sentenceId) =>
      tree.sentences[sentenceId].content.flatMap((part) => (part.kind === "atom" ? [tree.atoms[part.atomId]] : [])),
    );
  }, [tree, unit]);

  const missingAtom = atomEditor && !atoms.some((atom) => atom.id === atomEditor.atomId);
  const recovery = missingAtom && (
    <label>
      行内元素草稿
      <textarea
        className="ui-input"
        readOnly
        value={[atomEditor.text, atomEditor.format, atomEditor.value].join("\n")}
      />
    </label>
  );
  const cancel = (
    <>
      <Button variant="ghost" disabled={busy} onClick={() => (saved ? setDiscarding(true) : drafts.select(null))}>
        取消修正
      </Button>
      {discarding && (
        <ConfirmDialog
          title="丢弃本段草稿？"
          description="这会清除本段的文字和行内元素修正。要保留草稿，请选择返回阅读。"
          confirmLabel="丢弃草稿"
          cancelLabel="继续编辑"
          onConfirm={() => drafts.discard(unitId)}
          onClose={() => setDiscarding(false)}
        />
      )}
    </>
  );
  if (!unit) {
    return (
      <section className="correction-host" role="alert">
        <p>原段落已删除。请复制需要保留的内容。</p>
        <textarea className="ui-input correction-text" aria-label="原段落草稿" readOnly value={text} />
        {recovery}
        {extraEdits
          .filter((op) => op.type === "atom")
          .map((op) => (
            <textarea
              key={op.atomId}
              aria-label="已保存的行内修正"
              readOnly
              value={[op.text, createAtomEditorDraft(op).value].join("\n")}
            />
          ))}
        {cancel}
      </section>
    );
  }

  function corrections(): DocumentCorrection[] {
    const edits: DocumentCorrection[] = [];
    const split = extraEdits.find((edit) => edit.type === "unit-split");
    const intermediate = split ? split.parts.join(" ") : text;
    if (intermediate !== original) edits.push({ type: "unit-text", unitId, expected: original, text: intermediate });
    for (const edit of extraEdits) {
      if (edit.type === "unit-split" || edit.type === "unit-delete") edits.push({ ...edit, expected: intermediate });
      else edits.push(edit);
    }
    return edits;
  }

  function updateAtomEditor(next: CorrectionAtomEditorDraft | null) {
    drafts.save(unitId, { ...draft, atomEditor: next });
  }

  async function runPreview() {
    const edits = corrections();
    if (!edits.length) {
      setError("没有需要发布的修正：内容与原文一致。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await desktop.query({
        type: "coreCorrectionPreview",
        root,
        baseRevision,
        corrections: edits,
      });
      if (drafts.get(unitId) !== saved) return;
      const { document, ...summary } = result;
      const split = edits.find((edit) => edit.type === "unit-split");
      const revisedText = document.units[unitId]
        ? unitLogicalText(document, unitId)
        : (split?.parts.join("\n\n") ?? null);
      drafts.save(unitId, { ...draft, preview: { ...summary, revisedText, edits } });
    } catch (e) {
      const message = (e as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, "");
      setError(message);
      if (/baseRevision/.test(message)) setConflict(true);
    } finally {
      setBusy(false);
    }
  }

  async function runPublish() {
    if (atomEditor) {
      setError("请先保存或取消当前行内修正，再发布。");
      return;
    }
    if (!preview || !checked) return;
    setBusy(true);
    setError("");
    try {
      const revision = await desktop.invoke<{ revisionId: string }>({
        type: "coreCorrectionPublish",
        root,
        baseRevision,
        revisionId: preview.revisionId,
        corrections: preview.edits,
        expectedImpact: preview.impact,
      });
      if (drafts.get(unitId) === saved) drafts.discard(unitId);
      onPublished(revision.revisionId);
    } catch (e) {
      const message = (e as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, "");
      setError(message);
      if (/baseRevision/.test(message)) setConflict(true);
    } finally {
      setBusy(false);
    }
  }

  const structural = extraEdits.some((edit) => edit.type === "unit-delete" || edit.type === "unit-split");
  const counts = preview ? summarizeCorrectionChangeset(preview.changeset) : null;

  return (
    <section className="correction-host" aria-label="原文修正">
      <header className="correction-header">
        <h2>编辑原文</h2>
        {cancel}
      </header>
      {baselineBroken && (
        <InlineMessage variant="error" className="correction-error">
          原文基线已变化，草稿已保留。请先复制需要的内容，再对照新版本修正。
        </InlineMessage>
      )}
      <label className="correction-text-label">
        段落文字{atoms.length > 0 && "（按原顺序保留行内元素占位符）"}
        <textarea
          className="ui-input correction-text"
          value={text}
          rows={5}
          onChange={(e) =>
            edit({ text: e.target.value, operations: extraEdits.filter((op) => op.type !== "unit-split") })
          }
        />
      </label>
      {recovery}
      <div className="correction-atoms" role="group" aria-label="行内元素修正">
        {atoms.map((atom) => (
          <div key={atom.id} className="correction-atom-row">
            <span className="correction-atom-placeholder" data-atom-id={atom.id}>
              {atom.text} · {atomPlaceholderToken(atom.id)}
            </span>
            <Button
              type="button"
              disabled={atomEditing !== null && atomEditing !== atom.id}
              onClick={() => {
                const pending = extraEdits.find((op): op is AtomEdit => op.type === "atom" && op.atomId === atom.id);
                updateAtomEditor(atom.id === atomEditing ? null : createAtomEditorDraft(pending ?? atom));
              }}
            >
              {atom.id === atomEditing ? "收起" : "修正行内元素"}
            </Button>
            {atom.id === atomEditing && atomEditor && (
              <AtomEditor
                atom={atom}
                draft={atomEditor}
                onChange={updateAtomEditor}
                onCancel={() => updateAtomEditor(null)}
                onSave={(atomEdit) => {
                  const next = [
                    ...extraEdits.filter((entry) => !(entry.type === "atom" && entry.atomId === atomEdit.atomId)),
                    atomEdit,
                  ];
                  edit({ operations: next, atomEditor: null });
                }}
              />
            )}
          </div>
        ))}
      </div>
      <div className="correction-structure" role="group" aria-label="结构操作">
        <Button
          type="button"
          disabled={atoms.length > 0 || structural}
          title={atoms.length > 0 ? "含行内元素的段落暂不支持拆分" : undefined}
          onClick={() => {
            const parts = text
              .split(/\n{2,}/)
              .map((part) => part.trim())
              .filter(Boolean);
            if (parts.length < 2) {
              setError("请用空行将文字分成至少两段。");
              return;
            }
            const next: DocumentCorrection[] = [
              ...extraEdits,
              { type: "unit-split", unitId, expected: original, parts },
            ];
            edit({ operations: next });
          }}
        >
          按空行拆分
        </Button>
        <Button
          type="button"
          variant="danger"
          disabled={structural}
          onClick={() => {
            const next: DocumentCorrection[] = [...extraEdits, { type: "unit-delete", unitId, expected: original }];
            edit({ operations: next });
          }}
        >
          删除本段
        </Button>
        {structural && (
          <Button
            type="button"
            onClick={() => {
              edit({ operations: extraEdits.filter((edit) => edit.type === "atom") });
            }}
          >
            清除结构操作
          </Button>
        )}
      </div>
      {extraEdits.length > 0 && (
        <ul className="correction-pending">
          {extraEdits.map((edit, index) => (
            <li key={index}>
              {edit.type === "atom" && `已修改${atomNames[edit.kind]}`}
              {edit.type === "unit-delete" && "将删除本段"}
              {edit.type === "unit-split" && `将拆分本段（${edit.parts.length} 段）`}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <InlineMessage variant="error" className="correction-error">
          {error}
        </InlineMessage>
      )}
      {preview && counts && (
        <div className="correction-preview" aria-label="修正预览">
          <h3>修正预览</h3>
          <p className="tw:my-2 tw:whitespace-pre-wrap">{preview.revisedText ?? "将删除本段。"}</p>
          {preview.edits.map(
            (edit) =>
              edit.type === "atom" && (
                <p key={edit.atomId} className="tw:my-2 tw:wrap-anywhere">
                  行内元素 <code>{createAtomEditorDraft(edit.expected).value || edit.expected.text}</code> →{" "}
                  <code>{createAtomEditorDraft(edit).value || edit.text}</code>
                </p>
              ),
          )}
          <h4>受影响的关联</h4>
          <ul className="correction-counts">
            <li>锚点 {preview.impact.anchors} 处</li>
            <li>高亮与批注 {preview.impact.annotations === null ? "无法核对" : preview.impact.annotations + " 条"}</li>
            <li>
              译文{" "}
              {preview.impact.translatedSentences === null ? "无法核对" : preview.impact.translatedSentences + " 句"}
            </li>
            <li>
              核验记录 {preview.impact.verifications === null ? "无法核对" : preview.impact.verifications + " 条"}
            </li>
          </ul>
          {!checked && <InlineMessage variant="error">部分关联无法核对。请检查工程文件后重新预览。</InlineMessage>}
          <ul className="correction-counts">
            {Object.entries(counts)
              .filter(([, count]) => count > 0)
              .map(([status, count]) => (
                <li key={status}>
                  <span className={`correction-status correction-status-${status}`}>
                    {changeLabels[status] ?? status}
                  </span>
                  {count} 个节点
                </li>
              ))}
          </ul>
          {counts.removed > 0 && (
            <p className="correction-removed-note">
              删除或拆分后将保留 {counts.removed} 条旧锚点记录，原选区不会自动移到新段落。
            </p>
          )}
          {preview.assets.length > 0 && (
            <ul className="correction-assets">
              {preview.assets.map((asset) => (
                <li key={asset.path}>
                  <code>{asset.path}</code>（{asset.mime}，{asset.size} 字节）
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="correction-actions">
        <Button
          variant={checked ? "secondary" : "primary"}
          disabled={busy || baselineBroken || !!atomEditor}
          onClick={() => void runPreview()}
        >
          预览修正
        </Button>
        <Button
          variant={checked ? "primary" : "secondary"}
          disabled={busy || !checked || atomEditor !== null}
          onClick={() => void runPublish()}
        >
          确认发布
        </Button>
      </div>
    </section>
  );
}
