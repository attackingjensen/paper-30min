import { useMemo, useRef, useState } from "react";
import {
  isTranslationLanguage,
  type TranslationLanguage,
  type TranslationSource,
  type TranslationProjection,
} from "../../shared/translation/contracts";
import { TranslationService } from "../TranslationTarget";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { InlineMessage } from "../ui/Feedback";
import type { TranslationSession } from "./translation-session";

type TranslationState = ReturnType<TranslationSession["snapshot"]>;
const names = { zh: "中文", en: "英文" };

export function ReadingLanguage({
  language,
  busy,
  onSwitch,
}: {
  language: TranslationLanguage | null;
  busy: boolean;
  onSwitch: (target: TranslationLanguage | null) => void;
}) {
  return (
    <div className="reader-language" role="group" aria-label="阅读语言">
      <Button
        variant="ghost"
        className="reader-language-option"
        aria-pressed={language === null}
        onClick={() => onSwitch(null)}
      >
        原文
      </Button>
      <Button
        variant="ghost"
        className="reader-language-option"
        aria-pressed={language === "zh"}
        disabled={busy && language === "zh"}
        onClick={() => onSwitch("zh")}
      >
        中文
      </Button>
      <Button
        variant="ghost"
        className="reader-language-option"
        aria-pressed={language === "en"}
        disabled={busy && language === "en"}
        onClick={() => onSwitch("en")}
      >
        English
      </Button>
    </div>
  );
}

export function TranslationControls({
  state,
  onSourceChange,
  confirmingFullRetranslate,
  onAction,
  onRetranslateFull,
  onConfirmFullRetranslate,
  onCancelFullRetranslate,
}: {
  state: TranslationState;
  onSourceChange: (language?: TranslationSource) => void;
  /** 全文重译单独确认态（SPEC §8.4）：确认前不发起命令。 */
  confirmingFullRetranslate: boolean;
  onAction: (action: "fill-gaps" | "update-stale") => void;
  onRetranslateFull: () => void;
  onConfirmFullRetranslate: () => void;
  onCancelFullRetranslate: () => void;
}) {
  const { language, sourceLanguage, detectedLanguage, view, canTranslate } = state;
  const busy = state.waiting || state.running;
  const [showSources, setShowSources] = useState(false);
  return (
    <>
      <div className="reader-translation-actions" role="group" aria-label="译文维护">
        <label className="tw:inline-flex tw:max-w-full tw:items-center tw:gap-2 tw:text-control tw:text-muted tw:whitespace-nowrap">
          原文语言
          <select
            className="ui-input tw:w-auto"
            aria-label="原文语言"
            value={sourceLanguage ?? "auto"}
            disabled={busy}
            onChange={({ target: { value } }) =>
              onSourceChange(isTranslationLanguage(value) || value === "other" ? value : undefined)
            }
          >
            <option value="auto">自动识别（{detectedLanguage ? names[detectedLanguage] : "未知"}）</option>
            <option value="en">英文</option>
            <option value="zh">中文</option>
            <option value="other">其他语言</option>
          </select>
        </label>
        {language && view && canTranslate && (
          <>
            {view.gaps > 0 && (
              <Button className="reader-translation-action" disabled={busy} onClick={() => onAction("fill-gaps")}>
                补译缺口（{view.gaps} 项）
              </Button>
            )}
            {view.stale > 0 && (
              <Button className="reader-translation-action" disabled={busy} onClick={() => onAction("update-stale")}>
                更新过期译文（{view.stale} 项）
              </Button>
            )}
            <Button className="reader-translation-action" disabled={busy} onClick={onRetranslateFull}>
              重译全文
            </Button>
          </>
        )}
        {view?.projection.translationRevision && (
          <Button onClick={() => setShowSources(true)} aria-haspopup="dialog">
            查看译文来源
          </Button>
        )}
      </div>
      {showSources && view && <TranslationSources projection={view.projection} onClose={() => setShowSources(false)} />}
      {language !== null && confirmingFullRetranslate && (
        <InlineMessage
          variant="warning"
          className="reader-retranslate-confirm"
          role="alertdialog"
          aria-label="全文重译确认"
        >
          <p>
            全文重译将重新生成全部单元与标题译文（含已完成内容），可能产生较高模型费用；失败单元保留旧译文。确定继续吗？
            <TranslationService />
          </p>
          <div className="reader-retranslate-confirm-actions">
            <Button variant="primary" className="reader-retranslate-confirm-ok" onClick={onConfirmFullRetranslate}>
              确认全文重译
            </Button>
            <Button onClick={onCancelFullRetranslate}>取消</Button>
          </div>
        </InlineMessage>
      )}
    </>
  );
}

export function TranslationFeedback({
  state,
  onSettings,
  onStop,
}: {
  state: TranslationState;
  onSettings: () => void;
  onStop: () => void;
}) {
  const { language, view, status, running, waiting } = state;
  if (!language) return null;
  return (
    <InlineMessage className="reader-translation-status">
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-x-2 tw:wrap-anywhere">
        <strong>{names[language]}译文</strong>
        {view && (
          <span>
            已译 {view.total - view.gaps}/{view.total} 项
          </span>
        )}
        <TranslationService activeModel={view?.projection.activeModel} onSettings={onSettings} />
        {!waiting && !running && state.canTranslate && <span>生成或补译可能产生模型费用。</span>}
      </div>
      {status}
      {(running || waiting) && (
        <Button className="tw:ml-2" onClick={onStop}>
          停止翻译
        </Button>
      )}
    </InlineMessage>
  );
}

function translatedItems(projection: TranslationProjection) {
  return [
    ...(projection.paperTitle ? [projection.paperTitle] : []),
    ...(projection.sections ?? []),
    ...(projection.rawBlocks ?? []),
    ...projection.units.flatMap((unit) =>
      unit.sentences.map((sentence) => ({
        generator: sentence.generator,
        content: sentence.content?.map((part) => (part.kind === "text" ? part.text : "〔行内元素〕")).join(""),
      })),
    ),
  ].filter((item) => item.generator);
}

function TranslationSources({ projection, onClose }: { projection: TranslationProjection; onClose: () => void }) {
  const items = useMemo(() => translatedItems(projection), [projection]);
  const searchInput = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(30);
  const query = search.trim().toLowerCase();
  const matches = query ? items.filter((item) => item.content?.toLowerCase().includes(query)) : items;
  return (
    <Dialog
      open
      title="译文来源"
      initialFocus={searchInput}
      description="按已保存的译文列出生成服务、模型和版本。未译内容不在此列。"
      onClose={onClose}
    >
      <div className="tw:mx-5 tw:mt-2 tw:mb-4 tw:grid tw:gap-3 tw:text-control">
        <input
          ref={searchInput}
          className="ui-input"
          role="searchbox"
          aria-label="搜索译文来源"
          placeholder="输入译文片段查找来源"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setLimit(30);
          }}
        />
        {matches.length === 0 && <span role="status">没有匹配的译文。</span>}
        <ul className="tw:m-0 tw:grid tw:max-h-[50vh] tw:list-none tw:gap-3 tw:overflow-y-auto tw:p-0 tw:wrap-anywhere">
          {matches.slice(0, limit).map(
            ({ generator, content }, index) =>
              generator && (
                <li key={index} className="tw:rounded-control tw:bg-surface-subtle tw:p-3">
                  <p>{content}</p>
                  <strong>
                    {generator.service ?? "旧译文未记录服务名"} · {generator.model}
                  </strong>
                  <div className="tw:text-muted">
                    {generator.provider} · 提示词 v{generator.promptVersion} · 协议 v{generator.schemaVersion}
                    {generator.normalizationVersion && <> · 规范化 v{generator.normalizationVersion}</>}
                  </div>
                </li>
              ),
          )}
        </ul>
        {matches.length > limit && (
          <Button onClick={() => setLimit(limit + 30)}>显示更多（共 {matches.length} 项）</Button>
        )}
      </div>
    </Dialog>
  );
}
