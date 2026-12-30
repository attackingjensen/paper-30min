import { Code } from "lucide-react";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DocumentTree } from "../../shared/document/tree";
import {
  atomPlaceholderToken,
  unitEditText,
  summarizeCorrectionChangeset,
  type AtomEdit,
} from "../../shared/document/correction";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import {
  draftCorrections,
  draftPreview,
  type CorrectionDrafts,
  type CorrectionDraft,
  type CorrectionAtomEditorDraft,
  type CorrectionTarget,
} from "./correction-draft";
import { CorrectionStructure, FigureComparison } from "./CorrectionStructure";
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
  targetId,
  targets,
  onPublished,
}: {
  root: string;
  drafts: CorrectionDrafts;
  tree: DocumentTree;
  baseRevision: string;
  targetId: string;
  targets: CorrectionTarget[];
  onPublished: (revisionId: string) => void;
}) {
  const unit = tree.units[targetId];
  const figure = useMemo(
    () => (unit ? undefined : tree.blocks.find((block) => block.kind === "figure" && block.id === targetId)),
    [tree, targetId, unit],
  );
  const saved = useSyncExternalStore(drafts.subscribe, () => drafts.get(targetId));
  const original = useMemo(() => (unit ? unitEditText(tree, targetId) : ""), [unit, tree, targetId]);
  const draft: CorrectionDraft = saved ?? {
    baseRevision,
    text: original,
    atoms: [],
    operation: null,
    atomEditor: null,
    preview: null,
  };
  const { text, atoms: savedAtoms, operation, atomEditor } = draft;
  const file = operation?.type === "figure-asset" ? operation.file : null;
  const picker = useRef<HTMLInputElement>(null);
  const atomEditing = atomEditor?.atomId ?? null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [discarding, setDiscarding] = useState(false);
  const [conflict, setConflict] = useState(false);
  const baselineBroken = conflict || draft.baseRevision !== baseRevision;
  const preview = baselineBroken ? null : draft.preview;
  const checked = preview !== null && !Object.values(preview.impact).includes(null);
  function edit(changes: Partial<Pick<CorrectionDraft, "text" | "operation" | "atoms" | "atomEditor">>) {
    drafts.save(targetId, { ...draft, preview: null, ...changes });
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
          title={file ? "丢弃换图草稿？" : "丢弃本段草稿？"}
          description="这会清除当前草稿中的所有修正。要保留草稿，请选择返回阅读。"
          confirmLabel="丢弃草稿"
          cancelLabel="继续编辑"
          onConfirm={() => drafts.discard(targetId)}
          onClose={() => setDiscarding(false)}
        />
      )}
    </>
  );
  if (!unit && !figure) {
    return (
      <section className="correction-host" role="alert">
        {file ? (
          <>
            <p>原图片已删除。换图草稿已保留 · {file.name}</p>
            <FigureComparison root={root} revisionId={baseRevision} recoveryFile={file} />
          </>
        ) : (
          <>
            <p>原段落已删除。请复制需要保留的内容。</p>
            <textarea className="ui-input correction-text" aria-label="原段落草稿" readOnly value={text} />
            {recovery}
            {savedAtoms.map((op) => (
              <textarea
                key={op.atomId}
                aria-label="已保存的行内修正"
                readOnly
                value={[op.text, createAtomEditorDraft(op).value].join("\n")}
              />
            ))}
          </>
        )}
        {cancel}
      </section>
    );
  }

  function updateAtomEditor(next: CorrectionAtomEditorDraft | null) {
    drafts.save(targetId, { ...draft, atomEditor: next });
  }

  function failure(error: unknown) {
    if (drafts.get(targetId) !== saved) return;
    const message = (error as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, "");
    if (draft.preview) drafts.save(targetId, { ...draft, preview: null });
    setError(message);
    if (/baseRevision/.test(message)) setConflict(true);
  }

  async function runPreview() {
    setBusy(true);
    setError("");
    try {
      const edits = await draftCorrections(tree, targetId, draft);
      if (!edits.length) throw new Error("内容与原文一致，没有需要发布的修正。");
      const result = await desktop.query({
        type: "coreCorrectionPreview",
        root,
        baseRevision,
        corrections: edits,
      });
      const preview = draftPreview(result, edits, targetId);
      const replacement = edits.find((edit) => edit.type === "figure-asset");
      if (replacement) {
        preview.image = new Blob([new Uint8Array(replacement.bytes)], { type: replacement.mime });
        const decoded = await createImageBitmap(preview.image).catch(() => null);
        if (!decoded) throw new Error("图片无法显示，请选择其他 PNG 或 JPEG 图片。");
        decoded.close();
      }
      if (drafts.get(targetId) === saved) drafts.save(targetId, { ...draft, preview });
    } catch (error) {
      failure(error);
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
      if (drafts.get(targetId) === saved) drafts.discard(targetId);
      onPublished(revision.revisionId);
    } catch (error) {
      failure(error);
    } finally {
      setBusy(false);
    }
  }

  const incomplete = figure ? !file : operation?.type === "unit-move" && !operation.position;
  const counts = preview ? summarizeCorrectionChangeset(preview.changeset) : null;

  return (
    <section className="correction-host" aria-label="原文修正">
      <header className="correction-header">
        <h2>{figure ? "替换图片" : "编辑原文"}</h2>
        {cancel}
      </header>
      {baselineBroken && (
        <InlineMessage variant="error" className="correction-error">
          原文基线已变化，草稿已保留。
          {operation && "target" in operation && !tree.units[operation.target.id] && "目标段落已删除。"}
          请对照新版本重新修正。
          {unit && (
            <label>
              当前正文
              <textarea className="ui-input" readOnly value={original} />
            </label>
          )}
          {savedAtoms.map((op) => (
            <p key={op.atomId}>
              草稿中的行内修正　{op.text} {createAtomEditorDraft(op).value}
            </p>
          ))}
        </InlineMessage>
      )}
      {figure?.kind === "figure" ? (
        <>
          {!preview && (
            <FigureComparison
              root={root}
              revisionId={baseRevision}
              figure={figure}
              recoveryFile={baselineBroken && file ? file : undefined}
            />
          )}
          <div className="correction-actions">
            <Button disabled={busy || baselineBroken} onClick={() => picker.current?.click()}>
              选择替换图片
            </Button>
            <input
              ref={picker}
              hidden
              aria-label="选择替换图片"
              type="file"
              accept="image/png,image/jpeg"
              disabled={busy || baselineBroken}
              onChange={(event) => {
                const selected = event.target.files?.[0];
                if (!selected) return;
                event.currentTarget.value = "";
                edit({ operation: { type: "figure-asset", file: selected } });
              }}
            />
            {file && (
              <span role="status">
                已选择 {file.name} · {file.size} 字节
              </span>
            )}
          </div>
          <p className="tw:text-muted">支持 PNG、JPEG。单张最多 32 MiB、1600 万像素。图注保持不变。</p>
        </>
      ) : (
        <>
          <label className="correction-text-label">
            段落文字{atoms.length > 0 && "（按原顺序保留行内元素占位符）"}
            <textarea
              className="ui-input correction-text"
              value={text}
              rows={5}
              onChange={(e) =>
                edit({ text: e.target.value, operation: operation?.type === "unit-split" ? null : operation })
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
                    const pending = savedAtoms.find((op) => op.atomId === atom.id);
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
                      const next = [...savedAtoms.filter((entry) => entry.atomId !== atomEdit.atomId), atomEdit];
                      edit({ atoms: next, atomEditor: null });
                    }}
                  />
                )}
              </div>
            ))}
          </div>
          <CorrectionStructure
            tree={tree}
            targets={targets}
            targetId={targetId}
            text={text}
            hasAtoms={atoms.length > 0}
            operation={operation}
            onChange={(operation) => edit({ operation })}
            onError={setError}
          />
          {savedAtoms.length > 0 && (
            <ul className="correction-pending">
              {savedAtoms.map((atom) => (
                <li key={atom.atomId}>已修改{atomNames[atom.kind]}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {error && (
        <InlineMessage variant="error" className="correction-error">
          {error}
        </InlineMessage>
      )}
      {preview && counts && (
        <div className="correction-preview" aria-label="修正预览">
          <h3>修正预览</h3>
          {figure?.kind === "figure" ? (
            <FigureComparison root={root} revisionId={baseRevision} figure={figure} replacement={preview.image} />
          ) : (
            !preview.order && <p className="tw:my-2 tw:whitespace-pre-wrap">{preview.revisedText ?? "将删除本段。"}</p>
          )}
          {preview.order && (
            <>
              <h4>修正后的阅读顺序</h4>
              <ol className="correction-order">
                {preview.order.map(({ label, text, current }) => (
                  <li key={label} aria-current={current}>
                    <span>{label}</span>
                    <span>{text}</span>
                  </li>
                ))}
              </ol>
              {operation?.type === "unit-move" && (
                <p>内容未变的单段批注和译文随原句移动。跨段选区若不再连续，需重新定位。</p>
              )}
            </>
          )}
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
            {preview.impact.removedTitleTranslations === null && <li>章节标题译文无法核对</li>}
            <li>
              核验记录 {preview.impact.verifications === null ? "无法核对" : preview.impact.verifications + " 条"}
            </li>
          </ul>
          {preview.impact.removedTitleTranslations?.map(({ sectionId, language, title }) => (
            <p key={`${sectionId}-${language}`} className="tw:wrap-anywhere">
              {`空章节「${tree.sections[sectionId].title}」及其${language === "zh" ? "中文" : "英文"}标题译文「${title}」将被移除。`}
            </p>
          ))}
          {preview.impact.redirectedReferences?.map(({ id, kind, text }) => (
            <p key={id} className="tw:wrap-anywhere">
              {atomNames[kind]}「{text}」将指向合并后的段落。
            </p>
          ))}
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
              {operation?.type === "unit-merge" ? "合并后旧段落的身份将退役。" : null}
              保留 {counts.removed} 条旧锚点记录，原选区不会自动移到新段落。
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
          disabled={busy || baselineBroken || incomplete || !!atomEditor}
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
