import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Save, RotateCcw, Sparkles } from "lucide-react";
import type { ProductSkill } from "../shared/product-skills";
import { Button, IconButton } from "./ui/Button";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { ChoiceOption } from "./ui/Choice";
import { InlineMessage } from "./ui/Feedback";
import "./settings.css";

export function ProductSkillsForm({ onDirty }: { onDirty: (dirty: boolean) => void }) {
  const [skills, setSkills] = useState<ProductSkill[]>([]);
  const [active, setActive] = useState("");
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmReload, setConfirmReload] = useState(false);
  const reloadTrigger = useRef<HTMLButtonElement | null>(null);
  const current = skills.find((skill) => skill.id === active);
  useEffect(() => {
    let disposed = false;
    void window.desktop
      .agent<ProductSkill[]>({ type: "listSkills" })
      .then((items) => {
        if (disposed) return;
        setSkills(items);
        setActive(items[0].id);
        setContent(items[0].content);
      })
      .catch((error) => {
        if (!disposed) setError(error.message);
      });
    return () => {
      disposed = true;
    };
  }, []);
  const dirty = current && content !== current.content;
  useEffect(() => {
    onDirty(!!dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  async function save() {
    if (!current) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const skill = await window.desktop.agent<ProductSkill>({
        type: "saveSkill",
        id: active,
        content,
        version: current.version,
      });
      setSkills((items) => items.map((item) => (item.id === skill.id ? skill : item)));
      setContent(skill.content);
      setStatus("已保存");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function reload() {
    setBusy(true);
    try {
      const items = await window.desktop.agent<ProductSkill[]>({ type: "listSkills" });
      setSkills(items);
      setContent(items.find((item) => item.id === active)!.content);
      setError("");
      setStatus("");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      flushSync(() => setBusy(false));
      if (reloadTrigger.current?.isConnected) reloadTrigger.current.focus({ preventScroll: true });
    }
  }
  return (
    <div className="product-skills-form">
      <p className="settings-intro">修改提示词只影响之后的调用，已保存的对话保留原版本。</p>
      <section className="settings-group">
        <label htmlFor="product-skill">产品 Skill</label>
        <select
          className="ui-input"
          id="product-skill"
          aria-describedby={dirty ? "skill-dirty" : undefined}
          value={active}
          disabled={busy || !!dirty}
          onChange={(event) => {
            const skill = skills.find((item) => item.id === event.target.value)!;
            setActive(skill.id);
            setContent(skill.content);
            setError("");
            setStatus("");
          }}
        >
          {skills.map((skill) => (
            <ChoiceOption icon={Sparkles} key={skill.id} value={skill.id}>
              {skill.name}
            </ChoiceOption>
          ))}
        </select>
        {dirty && (
          <p id="skill-dirty" className="field-help">
            保存或重新载入提示词后可切换 Skill。
          </p>
        )}
        <label htmlFor="skill-content">提示词</label>
        <textarea
          className="ui-input"
          id="skill-content"
          aria-invalid={!!error}
          aria-describedby={error ? "skill-error" : undefined}
          value={content}
          disabled={busy || !current}
          spellCheck={false}
          onChange={(event) => {
            setContent(event.target.value);
            setError("");
            setStatus("");
          }}
        />
      </section>
      <div className="settings-save-row">
        <Button variant="primary" disabled={busy || !dirty} onClick={() => void save()}>
          <Save /> {busy ? "处理中…" : "保存提示词"}
        </Button>
        <IconButton
          label="重新载入提示词"
          disabled={busy || !current}
          onClick={(event) => {
            reloadTrigger.current = event.currentTarget;
            if (dirty) setConfirmReload(true);
            else void reload();
          }}
        >
          <RotateCcw />
        </IconButton>
        {status && <InlineMessage variant="success">{status}</InlineMessage>}
      </div>
      {error && (
        <InlineMessage className="settings-feedback" id="skill-error" variant="error">
          {error}
        </InlineMessage>
      )}
      {confirmReload && (
        <ConfirmDialog
          title="未保存的提示词"
          description="放弃尚未保存的提示词编辑并重新载入？"
          confirmLabel="放弃并重新载入"
          cancelLabel="继续编辑"
          onClose={() => setConfirmReload(false)}
          onConfirm={() => {
            setConfirmReload(false);
            void reload();
          }}
        />
      )}
    </div>
  );
}
