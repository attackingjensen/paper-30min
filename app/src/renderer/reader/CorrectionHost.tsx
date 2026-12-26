import { Code } from "lucide-react";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { DocumentTree } from "../../shared/document/tree";
import {
  atomPlaceholderToken,
  unitEditText,
  type AtomEdit,
  type DocumentCorrection,
} from "../../shared/document/correction";
import { summarizeCorrectionChangeset } from "../../shared/document/correction";
import type { CorrectionDrafts, CorrectionDraft, CorrectionAtomEditorDraft } from "./correction-draft";
import { Button } from "../ui/Button";
import { ChoiceOption } from "../ui/Choice";
import { InlineMessage } from "../ui/Feedback";

const desktop = window.desktop;

type AtomNode = DocumentTree["atoms"][string];

const changeLabels: Record<string, string> = {
  retained: "保留",
  moved: "移动",
  changed: "内容变化",
  removed: "删除",
  added: "新增",
  conflicted: "冲突",
};

/** atom 受保护占位：携带 ID 的令牌，编辑文本必须按原顺序保留。 */
function atomPlaceholder(atom: AtomNode): string {
  return atomPlaceholderToken(atom.id);
}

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
    <div className="correction-atom-editor" role="group" aria-label={`修正原子 ${atom.kind}`}>
      <p className="correction-atom-kind">原子类型：{atom.kind}（类型不可在此改变）</p>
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
          保存原子修正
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
  const [conflict, setConflict] = useState(false);
  const baselineBroken = conflict || draft.baseRevision !== baseRevision;
  const preview = baselineBroken ? null : draft.preview;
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
      原子草稿
      <textarea
        className="ui-input"
        readOnly
        value={[atomEditor.text, atomEditor.format, atomEditor.value].join("\n")}
      />
    </label>
  );
  if (!unit) {
    return (
      <section className="correction-host" role="alert">
        <p>修正目标单元已不存在。请复制需要保留的内容。</p>
        <textarea className="ui-input correction-text" aria-label="原单元草稿" readOnly value={text} />
        {recovery}
        {extraEdits
          .filter((op) => op.type === "atom")
          .map((op) => (
            <textarea
              key={op.atomId}
              aria-label="已保存的原子修正"
              readOnly
              value={[op.text, createAtomEditorDraft(op).value].join("\n")}
            />
          ))}
        <Button type="button" onClick={() => drafts.discard(unitId)}>
          取消修正
        </Button>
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
      const { revisionId, changeset, tombstones, assets } = result;
      drafts.save(unitId, { ...draft, preview: { baseRevision, revisionId, changeset, tombstones, assets, edits } });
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
      setError("请先保存或取消当前原子修正，再发布。");
      return;
    }
    if (!preview) return;
    setBusy(true);
    setError("");
    try {
      const revision = await desktop.invoke<{ revisionId: string }>({
        type: "coreCorrectionPublish",
        root,
        baseRevision,
        revisionId: preview.revisionId,
        corrections: preview.edits,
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

  const counts = preview ? summarizeCorrectionChangeset(preview.changeset) : null;

  return (
    <section className="correction-host" aria-label="原文修正">
      <header className="correction-header">
        <h2>
          修正单元 <code>{unitId.slice(0, 8)}</code>
        </h2>
        <Button type="button" onClick={() => drafts.discard(unitId)}>
          取消修正
        </Button>
      </header>
      {baselineBroken && (
        <InlineMessage variant="error" className="correction-error">
          current 基线已变化：草稿已保留，但不能发布。请关闭后重新读取正文，再决定是否重新应用修正。
        </InlineMessage>
      )}
      <label className="correction-text-label">
        单元文本（atom 占位必须按原顺序保留）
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
      <div className="correction-atoms" role="group" aria-label="原子修正入口">
        {atoms.map((atom) => (
          <div key={atom.id} className="correction-atom-row">
            <span className="correction-atom-placeholder" data-atom-id={atom.id}>
              {atom.kind}：{atomPlaceholder(atom)}
            </span>
            <Button
              type="button"
              disabled={atomEditing !== null && atomEditing !== atom.id}
              onClick={() => {
                const pending = extraEdits.find((op): op is AtomEdit => op.type === "atom" && op.atomId === atom.id);
                updateAtomEditor(atom.id === atomEditing ? null : createAtomEditorDraft(pending ?? atom));
              }}
            >
              {atom.id === atomEditing ? "收起" : "修正原子"}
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
          disabled={atoms.length > 0}
          title={atoms.length > 0 ? "含原子的单元暂不支持拆分" : undefined}
          onClick={() => {
            const parts = text
              .split(/\n{2,}/)
              .map((part) => part.trim())
              .filter(Boolean);
            if (parts.length < 2) {
              setError("拆分需要至少两段：请用空行分隔单元文本。");
              return;
            }
            const next: DocumentCorrection[] = [
              ...extraEdits,
              { type: "unit-split", unitId, expected: original, parts },
            ];
            edit({ operations: next });
          }}
        >
          按空行拆分为多单元
        </Button>
        <Button
          type="button"
          onClick={() => {
            const next: DocumentCorrection[] = [...extraEdits, { type: "unit-delete", unitId, expected: original }];
            edit({ operations: next });
          }}
        >
          删除该单元
        </Button>
        {extraEdits.length > 0 && (
          <Button
            type="button"
            onClick={() => {
              edit({ operations: [] });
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
              待发布结构操作：<code>{edit.type}</code>
              {edit.type === "unit-split" && `（${edit.parts.length} 段）`}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <InlineMessage variant="error" className="correction-error">
          {error}
        </InlineMessage>
      )}
      <div className="correction-actions">
        <Button type="button" variant="primary" disabled={busy || baselineBroken} onClick={() => void runPreview()}>
          预览 changeset
        </Button>
        <Button
          type="button"
          disabled={busy || !preview || baselineBroken || atomEditor !== null}
          onClick={() => void runPublish()}
        >
          确认发布新 revision
        </Button>
      </div>
      {preview && counts && (
        <div className="correction-preview" aria-label="修正预览">
          <h3>
            预览：{preview.revisionId.slice(0, 8)}（基线 {preview.baseRevision.slice(0, 8)}）
          </h3>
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
          {preview.changeset.changes.filter((entry) => entry.status === "removed").length > 0 && (
            <p className="correction-removed-note">
              删除/拆分/合并的旧锚点将退役（tombstone {preview.tombstones.length} 条）；旧精确选区不自动调整偏移。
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
    </section>
  );
}
