import { useEffect, useState } from "react";
import { FileSearch, KeyRound, Save, Trash2 } from "lucide-react";
import { defaultParsingSettings, type ParsingSettings } from "../shared/parsing";
import { Button } from "./ui/Button";
import { ChoiceOption } from "./ui/Choice";
import { InlineMessage } from "./ui/Feedback";
import "./parsing.css";
import "./settings.css";

function isTaskEndpoint(value: string) {
  const url = URL.parse(value);
  return (
    !!url &&
    (url.protocol === "https:" ||
      (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    !url.pathname.endsWith("/")
  );
}

export function ParsingSettingsForm({ onDirty }: { onDirty: (dirty: boolean) => void }) {
  const [settings, setSettings] = useState<ParsingSettings>();
  const [endpoint, setEndpoint] = useState("");
  const [token, setToken] = useState("");
  const [clearKey, setClearKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let disposed = false;
    void window.desktop
      .parsing<ParsingSettings>({ type: "settings" })
      .then((value) => {
        if (disposed) return;
        setSettings(value);
        setEndpoint(value.endpoint);
      })
      .catch((error) => {
        if (disposed) return;
        setSettings(defaultParsingSettings);
        setEndpoint(defaultParsingSettings.endpoint);
        setMessage(error.message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
      });
    return () => {
      disposed = true;
    };
  }, []);
  const dirty = !!settings && (settings.endpoint !== endpoint || !!token || clearKey);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  if (!settings) return <InlineMessage>正在读取配置…</InlineMessage>;
  const invalidEndpoint = !isTaskEndpoint(endpoint);
  const invalidToken = settings.keyError && !clearKey && !token;
  return (
    <form
      noValidate
      onChange={() => setMessage("")}
      className="agent-settings parsing-settings"
      onSubmit={(event) => {
        event.preventDefault();
        if (invalidEndpoint) {
          setMessage("百度任务地址无效，请检查服务地址。");
          return;
        }
        setBusy(true);
        setMessage("");
        void window.desktop
          .parsing<ParsingSettings>({
            type: "saveSettings",
            settings: { ...settings, endpoint },
            apiKey: token,
            clearKey,
          })
          .then((value) => {
            setSettings(value);
            setEndpoint(value.endpoint);
            setToken("");
            setClearKey(false);
            setMessage("解析配置已保存。");
          })
          .catch((error) => setMessage(error.message.replace(/^Error invoking remote method '[^']+': Error: /, "")))
          .finally(() => setBusy(false));
      }}
    >
      <p className="settings-intro">配置 PDF 云端解析服务，供导入与原页核对使用。</p>
      <fieldset className="settings-fields" disabled={busy}>
        <section className="settings-group">
          <div className="settings-group-heading">
            <h2>
              <FileSearch /> 百度文档解析
            </h2>
            <span>所有工程共用</span>
          </div>
          <label htmlFor="parsing-model">
            解析模型
            <select className="ui-input" id="parsing-model" defaultValue={settings.model}>
              <ChoiceOption icon={FileSearch} value="PaddleOCR-VL-1.6">
                PaddleOCR-VL-1.6
              </ChoiceOption>
            </select>
          </label>
          <label htmlFor="parsing-endpoint">
            百度任务地址
            <input
              className="ui-input"
              id="parsing-endpoint"
              aria-invalid={invalidEndpoint}
              aria-describedby={invalidEndpoint ? "endpoint-error" : undefined}
              type="url"
              value={endpoint}
              onChange={(event) => setEndpoint(event.target.value)}
              required
            />
          </label>
          {invalidEndpoint && (
            <p id="endpoint-error" className="ui-field-error">
              请填写完整的 HTTPS 任务地址，不含凭据、查询参数、片段或末尾斜线。本机服务可用 HTTP。
            </p>
          )}
          <div className="settings-key-heading">
            <span>
              <KeyRound /> 服务凭据
            </span>
            <span className={`key-state ${settings.hasKey && !clearKey && !settings.keyError ? "configured" : ""}`}>
              {clearKey
                ? "待清除"
                : token
                  ? "待保存"
                  : settings.keyError
                    ? "需要更新"
                    : settings.hasKey
                      ? "已配置"
                      : "未配置"}
            </span>
          </div>
          <label htmlFor="parsing-token">
            百度 Token
            <input
              className="ui-input"
              id="parsing-token"
              maxLength={8192}
              aria-invalid={invalidToken}
              aria-describedby={invalidToken ? "token-error" : "token-help"}
              type="password"
              autoComplete="off"
              value={token}
              placeholder={
                clearKey
                  ? "保存后清除"
                  : settings.keyError
                    ? "凭据无法解密，请重新填写"
                    : settings.hasKey
                      ? "已保存，留空保留"
                      : "填写百度解析服务的 Token"
              }
              onChange={(event) => {
                setToken(event.target.value);
                setClearKey(false);
              }}
            />
          </label>
          <div className="key-help">
            <p id="token-help">凭据加密保存在本机，不随论文工程保存。</p>
            <Button
              variant="danger"
              className="remove-key"
              aria-label="清除百度 Token"
              disabled={clearKey}
              onClick={() => {
                setToken("");
                setMessage("");
                setClearKey(true);
              }}
            >
              <Trash2 /> 清除 Token
            </Button>
          </div>
          {invalidToken && (
            <InlineMessage id="token-error" variant="error" className="settings-feedback">
              已保存的凭据无法读取，请重新填写或清除。
            </InlineMessage>
          )}
        </section>
      </fieldset>
      <div className="settings-save-row">
        <Button variant="primary" type="submit" disabled={busy}>
          <Save /> {busy ? "正在保存…" : "保存解析配置"}
        </Button>
        {message && (
          <InlineMessage
            variant={message === "解析配置已保存。" ? "success" : "error"}
            className="settings-feedback"
            role="status"
          >
            {message}
          </InlineMessage>
        )}
      </div>
    </form>
  );
}
