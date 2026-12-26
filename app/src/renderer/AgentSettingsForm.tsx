import { useEffect, useState } from "react";
import { Check, ChevronDown, KeyRound, Pencil, Plus, Save, SlidersHorizontal, Trash2, Globe } from "lucide-react";
import { Button, IconButton } from "./ui/Button";
import { ChoiceOption } from "./ui/Choice";
import { InlineMessage } from "./ui/Feedback";
import "./settings.css";
import {
  defaultAgentSettings,
  thinkingLevels,
  type AgentApi,
  type AgentSettings,
  type ThinkingLevel,
} from "../shared/contracts";

type Service = AgentSettings["services"][number];
type ModelDraft = Omit<AgentSettings["models"][number], "contextWindow" | "maxTokens"> & {
  contextWindow: string;
  maxTokens: string;
};
type SettingsDraft = Omit<AgentSettings, "models"> & { models: ModelDraft[] };

function newModel(serviceId: string): ModelDraft {
  return {
    id: crypto.randomUUID(),
    serviceId,
    name: "",
    model: "",
    contextWindow: "128000",
    maxTokens: "4096",
    availableThinking: ["off"],
    thinking: "off",
    vision: false,
  };
}

function validAddress(value: string) {
  const url = URL.parse(value);
  return (
    !!url && ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash
  );
}

function invalidBudget(model: ModelDraft) {
  const context = Number(model.contextWindow);
  const output = Number(model.maxTokens);
  if (!Number.isInteger(context) || context < 1024 || context > 2000000) return "contextWindow";
  if (!Number.isInteger(output) || output < 1 || output > context) return "maxTokens";
}

function withLevels(model: ModelDraft, levels: ThinkingLevel[]): ModelDraft {
  const availableThinking: ThinkingLevel[] = levels.length ? levels : ["off"];
  return {
    ...model,
    availableThinking,
    thinking: availableThinking.includes(model.thinking) ? model.thinking : availableThinking[0],
  };
}

export function AgentSettingsForm({
  section,
  onDirty,
}: {
  section: "agent" | "proxy" | "search";
  onDirty: (dirty: boolean) => void;
}) {
  const [catalog, setCatalog] = useState<SettingsDraft>();
  const [baseline, setBaseline] = useState<string>();
  const [serviceId, setServiceId] = useState("default");
  const [apiKeys, setApiKeys] = useState<Record<string, string | null>>({});
  const [exaKey, setExaKey] = useState<string | null>("");
  const [editingServiceName, setEditingServiceName] = useState(false);
  const [expandedModelId, setExpandedModelId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const dirty =
    JSON.stringify(catalog) !== baseline || Object.values(apiKeys).some((value) => value !== "") || exaKey !== "";
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  useEffect(() => {
    let disposed = false;
    void window.desktop
      .agent<AgentSettings>({ type: "settings" })
      .then((s) => {
        if (!disposed) load(s);
      })
      .catch(() => {
        if (!disposed) {
          load(structuredClone(defaultAgentSettings));
          setMessage("模型配置无法读取，请重新填写配置和 API 密钥，或移除旧密钥。");
        }
      });
    return () => {
      disposed = true;
    };
  }, []);
  function load(value: AgentSettings) {
    const first = value.models.find((item) => item.id === value.selectedModelId) ?? value.models[0];
    const draft = {
      ...value,
      models: value.models.map((model) => ({
        ...model,
        contextWindow: String(model.contextWindow),
        maxTokens: String(model.maxTokens),
        vision: model.vision ?? false,
      })),
    };
    setCatalog(draft);
    setBaseline(JSON.stringify(draft));
    setServiceId(first.serviceId);
    setApiKeys({});
    setExaKey("");
    setExpandedModelId(undefined);
    setEditingServiceName(false);
  }

  if (!catalog) return <InlineMessage>{message || "正在读取配置…"}</InlineMessage>;

  const service = catalog.services.find((item) => item.id === serviceId)!;
  const serviceModels = catalog.models.filter((model) => model.serviceId === serviceId);
  const key = apiKeys[serviceId];
  const keyError = service.keyError && key !== null && !key;
  const exaError = catalog.search?.keyError && exaKey === "";
  const invalidEndpoint = !!service.baseUrl && !validAddress(service.baseUrl);
  const invalidProxy = catalog.proxy === "custom" && !validAddress(catalog.proxyUrl);

  const update = (changes: Partial<SettingsDraft>) => {
    setCatalog({ ...catalog, ...changes });
    setMessage("");
  };
  const updateService = (changes: Partial<Service>) => {
    const services = catalog.services.map((item) => (item.id === serviceId ? { ...item, ...changes } : item));
    if (changes.api && changes.api !== "openai-completions") {
      update({
        services,
        models: catalog.models.map((model) =>
          model.serviceId === serviceId
            ? withLevels(
                model,
                model.availableThinking.filter((level) => level !== "ultra"),
              )
            : model,
        ),
      });
    } else update({ services });
  };
  const addModel = (services: Service[], id: string) => {
    const model = newModel(id);
    update({ services, models: [...catalog.models, model], selectedModelId: model.id });
    setServiceId(id);
    setExpandedModelId(model.id);
  };

  const save = async () => {
    if (invalidProxy) return setMessage("请检查代理地址。");
    for (const item of catalog.services) {
      if (!item.name.trim()) return setMessage("请填写服务名称。");
      if (item.baseUrl && !validAddress(item.baseUrl)) return setMessage(`服务「${item.name}」的模型端点无效。`);
    }
    for (const model of catalog.models) {
      const invalid = invalidBudget(model);
      if (invalid)
        return setMessage(
          `模型 ${model.name || model.model || "新模型"} 的预算无效，请检查${invalid === "contextWindow" ? "上下文预算" : "输出上限"}。`,
        );
    }
    setBusy(true);
    setMessage("");
    try {
      const settings: AgentSettings = {
        ...catalog,
        models: catalog.models.map((model) => ({
          ...model,
          contextWindow: Number(model.contextWindow),
          maxTokens: Number(model.maxTokens),
        })),
      };
      const replacements: Record<string, string> = {};
      const clearKeyIds: string[] = [];
      for (const [id, value] of Object.entries(apiKeys)) {
        if (value === null) clearKeyIds.push(id);
        else if (value) replacements[id] = value;
      }
      const saved = await window.desktop.agent<AgentSettings>({
        type: "saveSettings",
        settings,
        apiKeys: replacements,
        clearKeyIds,
        exaApiKey: exaKey ?? "",
        clearExaKey: exaKey === null,
      });
      load(saved);
      setMessage("已保存");
    } catch (e) {
      setMessage((e as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="agent-settings"
      noValidate
      onChange={() => setMessage("")}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p className="settings-intro">
        {section === "agent"
          ? "连接你习惯使用的模型，开始对话。"
          : section === "search"
            ? "为 Agent 的网页搜索配置服务，所有对话共用。"
            : "选择 Agent 访问模型服务时使用的网络连接。"}
      </p>
      <fieldset disabled={busy} className="settings-fields">
        {section === "agent" ? (
          <div className="agent-model-layout">
            <aside className="agent-service-list" aria-label="服务列表">
              <h2>服务</h2>
              <div className="agent-service-options">
                {catalog.services.map((service) => (
                  <button
                    key={service.id}
                    type="button"
                    className="agent-service-choice"
                    aria-current={service.id === serviceId}
                    aria-label={`选择服务 ${service.name || "新服务"}`}
                    onClick={() => {
                      if (service.id === serviceId) return;
                      setServiceId(service.id);
                      setEditingServiceName(false);
                      setExpandedModelId(undefined);
                    }}
                  >
                    <SlidersHorizontal aria-hidden="true" />
                    <span>{service.name || "新服务"}</span>
                    {service.hasKey && apiKeys[service.id] !== null && <KeyRound aria-label="已配置密钥" />}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="agent-add-item"
                onClick={() => {
                  const id = crypto.randomUUID();
                  addModel(
                    [
                      ...catalog.services,
                      { id, name: "新服务", api: "openai-completions", baseUrl: "", hasKey: false },
                    ],
                    id,
                  );
                  setEditingServiceName(true);
                }}
              >
                <Plus /> 添加服务
              </button>
            </aside>
            <div className="agent-service-detail">
              <section className="agent-service-fields">
                <div className="agent-detail-heading">
                  {editingServiceName || !service.name.trim() ? (
                    <input
                      className="ui-input"
                      autoFocus
                      onFocus={() => setEditingServiceName(true)}
                      aria-label="服务名称"
                      aria-invalid={!service.name.trim()}
                      aria-describedby={!service.name.trim() ? "service-name-error" : undefined}
                      maxLength={100}
                      value={service.name}
                      onChange={(e) => updateService({ name: e.target.value })}
                      onBlur={() => setEditingServiceName(false)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          setEditingServiceName(false);
                        }
                      }}
                    />
                  ) : (
                    <h2>{service.name || "新服务"}</h2>
                  )}
                  <IconButton
                    label="编辑服务名称"
                    className="settings-icon"
                    onClick={() => setEditingServiceName(true)}
                  >
                    <Pencil />
                  </IconButton>
                  <IconButton
                    label="删除服务"
                    className="settings-icon"
                    disabled={catalog.services.length < 2}
                    onClick={() => {
                      const services = catalog.services.filter((item) => item.id !== serviceId);
                      const models = catalog.models.filter((item) => item.serviceId !== serviceId);
                      update({
                        services,
                        models,
                        selectedModelId: models.some((model) => model.id === catalog.selectedModelId)
                          ? catalog.selectedModelId
                          : models[0].id,
                      });
                      setServiceId(models[0].serviceId);
                      const keys = { ...apiKeys };
                      delete keys[serviceId];
                      setApiKeys(keys);
                      setEditingServiceName(false);
                      setExpandedModelId(undefined);
                    }}
                  >
                    <Trash2 />
                  </IconButton>
                </div>
                {!service.name.trim() && (
                  <p id="service-name-error" className="ui-field-error">
                    请填写服务名称。
                  </p>
                )}
                <label>
                  接口协议
                  <select
                    className="ui-input"
                    aria-label="接口协议"
                    value={service.api}
                    onChange={(event) => updateService({ api: event.target.value as AgentApi })}
                  >
                    <ChoiceOption icon={Globe} value="openai-completions">
                      OpenAI 兼容 Chat Completions
                    </ChoiceOption>
                    <ChoiceOption icon={Globe} value="openai-responses">
                      OpenAI Responses
                    </ChoiceOption>
                    <ChoiceOption icon={Globe} value="anthropic-messages">
                      Anthropic Messages
                    </ChoiceOption>
                  </select>
                </label>
                <label>
                  模型端点
                  <input
                    className="ui-input"
                    aria-label="模型端点"
                    aria-invalid={invalidEndpoint}
                    aria-describedby={invalidEndpoint ? "endpoint-error" : undefined}
                    type="url"
                    value={service.baseUrl}
                    onChange={(e) => updateService({ baseUrl: e.target.value })}
                    placeholder={
                      service.api === "anthropic-messages" ? "https://api.anthropic.com" : "https://api.example.com/v1"
                    }
                  />
                </label>
                {invalidEndpoint && (
                  <p id="endpoint-error" className="ui-field-error">
                    请填写 HTTP 或 HTTPS 地址，不含凭据、查询参数或片段。
                  </p>
                )}
                <div className="settings-key-heading">
                  <span>
                    <KeyRound /> API 密钥
                  </span>
                  <span className={service.hasKey && key !== null && !keyError ? "key-state configured" : "key-state"}>
                    {key === null
                      ? "待清除"
                      : key
                        ? "待保存"
                        : keyError
                          ? "需要更新"
                          : service.hasKey
                            ? "已配置"
                            : "未配置"}
                  </span>
                </div>
                <label>
                  密钥
                  <input
                    className="ui-input"
                    aria-label="API 密钥"
                    type="password"
                    autoComplete="off"
                    value={key ?? ""}
                    maxLength={8192}
                    aria-describedby="api-key-help"
                    aria-invalid={keyError}
                    onChange={(e) => setApiKeys({ ...apiKeys, [serviceId]: e.target.value })}
                    placeholder={key === null ? "保存后清除" : service.hasKey ? "已保存在本机，留空保留" : "尚未配置"}
                  />
                </label>
                <div className="key-help">
                  <p id="api-key-help" className={keyError ? "ui-field-error" : undefined}>
                    {key === null
                      ? "保存后移除此服务的密钥。"
                      : keyError
                        ? "此密钥无法读取，请替换或移除。"
                        : "此服务的模型共用密钥。留空保留现有密钥。"}
                  </p>
                  <Button
                    variant="danger"
                    className="remove-key"
                    disabled={key === null || (!service.hasKey && !key && !keyError)}
                    onClick={() => {
                      setApiKeys({ ...apiKeys, [serviceId]: null });
                      setMessage("");
                    }}
                  >
                    <Trash2 /> 移除密钥
                  </Button>
                </div>
              </section>
              <section className="agent-model-list">
                <h3>模型列表</h3>
                <div className="agent-model-rows">
                  {serviceModels.map((model) => {
                    const title = model.name || model.model || "新模型";
                    const modelCode = model.model;
                    const invalid = invalidBudget(model);
                    const updateModel = (changes: Partial<ModelDraft>) =>
                      update({
                        models: catalog.models.map((item) => (item.id === model.id ? { ...item, ...changes } : item)),
                      });
                    return (
                      <div className="agent-model-item" key={model.id}>
                        <div className="agent-model-row">
                          <span className="agent-model-label" title={title}>
                            {title}
                          </span>
                          {modelCode !== title && (
                            <span className="agent-model-id" title={modelCode}>
                              {modelCode}
                            </span>
                          )}
                          <IconButton
                            label={`编辑模型 ${title}`}
                            className="settings-icon"
                            title={expandedModelId === model.id ? "收起模型" : "编辑模型"}
                            aria-expanded={expandedModelId === model.id}
                            onClick={() => {
                              setExpandedModelId(expandedModelId === model.id ? undefined : model.id);
                            }}
                          >
                            {expandedModelId === model.id ? <ChevronDown /> : <Pencil />}
                          </IconButton>
                          <IconButton
                            label={`删除模型 ${title}`}
                            className="settings-icon"
                            disabled={serviceModels.length < 2}
                            onClick={() => {
                              const models = catalog.models.filter((item) => item.id !== model.id);
                              update({
                                models,
                                selectedModelId:
                                  catalog.selectedModelId === model.id ? models[0].id : catalog.selectedModelId,
                              });
                              setExpandedModelId(undefined);
                            }}
                          >
                            <Trash2 />
                          </IconButton>
                        </div>
                        {expandedModelId === model.id && (
                          <div className="agent-model-editor">
                            <label>
                              显示名称
                              <input
                                className="ui-input"
                                aria-label="模型显示名称"
                                maxLength={100}
                                value={model.name}
                                onChange={(e) => updateModel({ name: e.target.value })}
                                placeholder="可选，默认使用模型 ID"
                              />
                            </label>
                            <label>
                              模型 ID
                              <input
                                className="ui-input"
                                aria-label="模型名称"
                                maxLength={256}
                                placeholder="填写服务商提供的模型 ID"
                                value={model.model}
                                onChange={(e) => updateModel({ model: e.target.value })}
                              />
                            </label>
                            <label className="settings-checkbox">
                              <input
                                type="checkbox"
                                aria-label="支持视觉输入"
                                checked={model.vision}
                                onChange={(e) => updateModel({ vision: e.target.checked })}
                              />
                              支持视觉输入
                            </label>
                            <div className="settings-grid">
                              <label>
                                上下文预算
                                <input
                                  className="ui-input"
                                  aria-label="上下文预算"
                                  aria-invalid={invalid === "contextWindow"}
                                  aria-describedby="budget-help"
                                  type="number"
                                  required
                                  min="1024"
                                  max="2000000"
                                  value={model.contextWindow}
                                  onChange={(e) => updateModel({ contextWindow: e.target.value })}
                                />
                              </label>
                              <label>
                                输出上限
                                <input
                                  className="ui-input"
                                  aria-label="输出上限"
                                  aria-invalid={invalid === "maxTokens"}
                                  aria-describedby="budget-help"
                                  type="number"
                                  required
                                  min="1"
                                  max={model.contextWindow}
                                  value={model.maxTokens}
                                  onChange={(e) => updateModel({ maxTokens: e.target.value })}
                                />
                              </label>
                            </div>
                            <p id="budget-help" className={invalid ? "ui-field-error" : "field-help"}>
                              {invalid === "contextWindow"
                                ? "上下文预算须为 1024 到 2000000 之间的整数。"
                                : invalid === "maxTokens"
                                  ? "输出上限须为正整数，且不能超过上下文预算。"
                                  : "单位为 token。输出上限不能超过上下文预算。"}
                            </p>
                            <div className="settings-thinking">
                              <span>可用思考等级</span>
                              <div className="thinking-levels">
                                {thinkingLevels
                                  .filter((level) => level !== "ultra" || service.api === "openai-completions")
                                  .map((level) => (
                                    <label key={level}>
                                      <input
                                        type="checkbox"
                                        checked={model.availableThinking.includes(level)}
                                        onChange={(e) => {
                                          const availableThinking = e.target.checked
                                            ? [...model.availableThinking, level]
                                            : model.availableThinking.filter((item) => item !== level);
                                          if (!availableThinking.length) return;
                                          updateModel(withLevels(model, availableThinking));
                                        }}
                                      />
                                      {level === "off" ? "无" : level}
                                    </label>
                                  ))}
                              </div>
                              <p className="field-help">
                                仅勾选该模型与端点实际支持的等级。ultra 仅适用于明确支持它的 Chat Completions 端点。
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <button type="button" className="agent-add-item" onClick={() => addModel(catalog.services, serviceId)}>
                  <Plus /> 添加模型
                </button>
              </section>
            </div>
          </div>
        ) : section === "proxy" ? (
          <section className="settings-group">
            <div className="settings-group-heading">
              <h2>网络连接</h2>
            </div>
            <label>
              连接方式
              <select
                className="ui-input"
                aria-label="连接方式"
                value={catalog.proxy}
                onChange={(e) => update({ proxy: e.target.value as AgentSettings["proxy"] })}
              >
                <ChoiceOption icon={Globe} value="direct">
                  直连
                </ChoiceOption>
                <ChoiceOption icon={Globe} value="environment">
                  环境代理
                </ChoiceOption>
                <ChoiceOption icon={Globe} value="custom">
                  指定 HTTP/HTTPS 代理
                </ChoiceOption>
              </select>
            </label>
            {catalog.proxy === "custom" && (
              <label>
                代理地址
                <input
                  className="ui-input"
                  aria-label="代理地址"
                  aria-invalid={invalidProxy}
                  aria-describedby="proxy-help"
                  type="url"
                  placeholder="http://127.0.0.1:7897"
                  value={catalog.proxyUrl}
                  onChange={(e) => update({ proxyUrl: e.target.value })}
                  required
                />
              </label>
            )}
            <p id="proxy-help" className={invalidProxy ? "ui-field-error" : "field-help"}>
              {invalidProxy
                ? "请填写 HTTP 或 HTTPS 代理地址，不含凭据、查询参数或片段。"
                : catalog.proxy === "direct"
                  ? "直接连接模型服务，不经过代理。"
                  : catalog.proxy === "environment"
                    ? "使用应用启动时的环境代理配置。"
                    : "通过指定的 HTTP 或 HTTPS 代理连接模型服务。"}
            </p>
          </section>
        ) : null}
      </fieldset>
      {section === "search" && (
        <section className="settings-group">
          <div className="settings-group-heading">
            <h2>Exa 网页搜索</h2>
          </div>
          <p id="exa-help" className="field-help">
            默认使用免费搜索服务。也可以填写自己的 Exa 密钥，使用对应账户的额度。
          </p>
          <label>
            Exa API key
            <input
              className="ui-input"
              aria-label="Exa API key"
              type="password"
              autoComplete="off"
              disabled={busy}
              value={exaKey ?? ""}
              maxLength={8192}
              aria-invalid={exaError}
              aria-describedby={exaError ? "exa-error" : "exa-help"}
              placeholder={
                exaKey === null ? "保存后清除" : catalog.search?.hasKey ? "已保存，留空保留" : "未配置，使用免费服务"
              }
              onChange={(e) => {
                setExaKey(e.target.value);
              }}
            />
          </label>
          {exaError && (
            <InlineMessage id="exa-error" className="settings-feedback" variant="error">
              Exa 密钥无法读取，请替换或移除。
            </InlineMessage>
          )}
          {catalog.search?.hasKey && (
            <label className="settings-checkbox">
              <input
                type="checkbox"
                disabled={busy}
                checked={exaKey === null}
                onChange={(e) => {
                  setExaKey(e.target.checked ? null : "");
                }}
              />
              移除 Exa 密钥
            </label>
          )}
        </section>
      )}
      <div className="settings-save-row">
        <Button variant="primary" type="submit" disabled={busy}>
          <Save /> {busy ? "正在保存…" : "保存配置"}
        </Button>
        {dirty && !message && !busy && <InlineMessage role="note">修改未保存，保存配置后生效。</InlineMessage>}
        {message && (
          <InlineMessage
            variant={message === "已保存" ? "success" : "error"}
            className="settings-feedback"
            role="status"
          >
            {message === "已保存" && <Check />}
            {message}
          </InlineMessage>
        )}
      </div>
    </form>
  );
}
