import {
  isTranslationLanguage,
  type TranslationGenerator,
  type TranslationLanguage,
  type TranslationProjection,
} from "../shared/translation/contracts";
import { Button } from "./ui/Button";
import { serviceTag, useModelCatalog } from "./useModelCatalog";

export type TranslationTarget = TranslationLanguage | null;

export function translationModelLabel({
  service,
  serviceFingerprint,
  model,
}: Pick<TranslationGenerator, "service" | "serviceFingerprint" | "model">) {
  const id = serviceFingerprint ? `服务标识 ${serviceTag(serviceFingerprint)}` : "未记录服务标识";
  return `${service ?? "旧译文未记录服务名"} · ${model} · ${id}`;
}

export function TranslationService({
  activeModel,
  onSettings,
}: {
  activeModel?: TranslationProjection["activeModel"];
  onSettings?: () => void;
}) {
  if (activeModel) return <span>本次 · {translationModelLabel(activeModel)}</span>;
  return <ConfiguredModel onSettings={onSettings} />;
}

function ConfiguredModel({ onSettings }: { onSettings?: () => void }) {
  const settings = useModelCatalog();
  if (settings === undefined) return <>正在读取模型设置…</>;
  const model = settings?.models.find((entry) => entry.id === settings.selectedModelId);
  const service = settings?.services.find((entry) => entry.id === model?.serviceId);
  if (!model?.model || !service?.baseUrl || !service.hasKey || service.keyError)
    return (
      <>
        暂无可用模型，可先读原文，配置后补译。
        {onSettings && (
          <Button variant="ghost" onClick={onSettings}>
            前往模型设置
          </Button>
        )}
      </>
    );
  return (
    <span>
      当前设置 ·{" "}
      {translationModelLabel({ service: service.name, serviceFingerprint: service.fingerprint, model: model.model })}
    </span>
  );
}

export function TranslationTargetField({
  value,
  disabled,
  onChange,
}: {
  value: TranslationTarget;
  disabled: boolean;
  onChange: (value: TranslationTarget) => void;
}) {
  return (
    <div className="ui-field">
      <label className="ui-field-label" htmlFor="initial-language">
        新建后阅读
      </label>
      <select
        id="initial-language"
        className="ui-input"
        aria-describedby="initial-language-hint"
        disabled={disabled}
        value={value ?? "source"}
        onChange={({ target }) => onChange(isTranslationLanguage(target.value) ? target.value : null)}
      >
        <option value="source">只读原文</option>
        <option value="zh">翻译为中文</option>
        <option value="en">翻译为英文</option>
      </select>
      <div className="ui-field-description tw:wrap-anywhere" id="initial-language-hint">
        {value ? (
          <>
            正文可读后才将内容发送给模型，可能产生费用。
            <TranslationService />
          </>
        ) : (
          "只打开原文，不发送翻译请求。"
        )}
      </div>
    </div>
  );
}
