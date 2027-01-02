import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  FileText,
  FileSearch,
  Folder,
  FolderOpen,
  Network,
  Search,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import type { OpenResult, Preferences } from "../shared/contracts";
import type { ResultOpenPosition } from "../shared/results";
import { AgentSettingsForm } from "./AgentSettingsForm";
import { ProductSkillsForm } from "./ProductSkillsForm";
import { ParsingSettingsForm } from "./ParsingSettingsForm";
import { Button, IconButton } from "./ui/Button";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { Field } from "./ui/Field";
import { EmptyState, InlineMessage } from "./ui/Feedback";
import "./home.css";

const desktop = window.desktop;
const settingsPages = [
  { id: "projects", title: "论文库文件夹", icon: Folder },
  { id: "results", title: "成果打开位置", icon: BookOpen },
  { id: "agent", title: "Agent 模型", icon: Sparkles },
  { id: "search", title: "Agent 网络搜索", icon: Search },
  { id: "skills", title: "产品 Skill", icon: FileText },
  { id: "parsing", title: "解析模型", icon: FileSearch },
  { id: "proxy", title: "代理配置", icon: Network },
] as const;
type SettingsPage = (typeof settingsPages)[number]["id"];
export function App() {
  const [preferences, setPreferences] = useState<Preferences>({
    defaultFolder: null,
    recent: [],
  });
  const [settings, setSettingsState] = useState<SettingsPage | null>(null);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [destination, setDestination] = useState<SettingsPage | null>();
  const [paper, setPaper] = useState<OpenResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const subject = settings === "skills" ? "提示词" : "设置";

  function setSettings(value: SettingsPage | null) {
    if (value === settings) return;
    if (settingsDirty) setDestination(value);
    else setSettingsState(value);
  }
  useEffect(() => {
    const protect = (event: BeforeUnloadEvent) => {
      if (settingsDirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [settingsDirty]);
  const run = useCallback(
    async <T,>(operation: () => Promise<T>): Promise<T | undefined> => {
      setError("");
      setBusy(true);
      try {
        return await operation();
      } catch (e) {
        setError((e as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
      } finally {
        setBusy(false);
      }
    },
    [setError],
  );
  const reloadPreferences = () => desktop.query({ type: "preferences" }).then(setPreferences);
  useEffect(() => {
    void run(reloadPreferences);
  }, [run]);
  function openProject(folder?: string) {
    return run(async () => {
      const root = folder ?? (await desktop.choose("folder"));
      if (!root) return;
      const result = await desktop.invoke<OpenResult>({ type: "open", root });
      setPaper(result);
      if (result.kind === "current") await reloadPreferences();
    });
  }
  return (
    <>
      <header className="top">
        <BookOpen className="tw:text-accent-ink" />
        <span className="tw:font-semibold tw:text-text">Paper30Min</span>
        <span className="tw:text-muted">/</span>
        <span>{settings ? "设置" : paper ? "论文" : "论文库"}</span>
      </header>
      {error && (
        <InlineMessage variant="error" className="notice">
          <span className="tw:min-w-0 tw:flex-1 tw:py-1">{error}</span>
          <IconButton label="关闭错误提示" className="tw:sticky tw:top-0" onClick={() => setError("")}>
            <X />
          </IconButton>
        </InlineMessage>
      )}
      {settings ? (
        <section className="settings-workspace">
          <aside className="settings-nav">
            <button className="nav" onClick={() => setSettings(null)}>
              <ArrowLeft /> 返回论文库
            </button>
            <div className="section-label">设置</div>
            {settingsPages.map(({ id, title, icon: Icon }) => (
              <button
                key={id}
                className="nav"
                aria-current={settings === id ? "page" : undefined}
                onClick={() => setSettings(id)}
              >
                <Icon />
                <span>{title}</span>
              </button>
            ))}
          </aside>
          <main className="settings-canvas" key={settings}>
            <article className="settings-content">
              <h1>{settingsPages.find((page) => page.id === settings)?.title}</h1>
              {settings === "projects" ? (
                <>
                  <p>默认论文库文件夹</p>
                  <div className="setting-value path">{preferences.defaultFolder ?? "尚未设置"}</div>
                  <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const folder = await desktop.choose("folder");
                          if (folder)
                            setPreferences(
                              await desktop.invoke<Preferences>({
                                type: "setDefault",
                                folder,
                              }),
                            );
                        })
                      }
                    >
                      <FolderOpen /> 选择文件夹
                    </Button>
                    {preferences.defaultFolder && (
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void run(async () =>
                            setPreferences(
                              await desktop.invoke<Preferences>({
                                type: "setDefault",
                                folder: null,
                              }),
                            ),
                          )
                        }
                      >
                        清除默认位置
                      </Button>
                    )}
                  </div>
                </>
              ) : settings === "results" ? (
                <div className="tw:grid tw:gap-4">
                  {(
                    [
                      ["note", "笔记默认打开位置"],
                      ["explanation", "精解默认打开位置"],
                    ] as const
                  ).map(([kind, label]) => (
                    <Field.Root key={kind}>
                      <Field.Label htmlFor={`result-open-${kind}`}>{label}</Field.Label>
                      <select
                        className="ui-input"
                        id={`result-open-${kind}`}
                        disabled={busy}
                        value={preferences.resultOpen?.[kind] ?? "current"}
                        onChange={(event) => {
                          const position = event.currentTarget.value as ResultOpenPosition;
                          void run(async () =>
                            setPreferences(
                              await desktop.invoke<Preferences>({ type: "setResultOpen", kind, position }),
                            ),
                          );
                        }}
                      >
                        <option value="current">当前栏</option>
                        <option value="side">侧栏</option>
                      </select>
                    </Field.Root>
                  ))}
                </div>
              ) : settings === "skills" ? (
                <ProductSkillsForm onDirty={setSettingsDirty} />
              ) : settings === "parsing" ? (
                <ParsingSettingsForm onDirty={setSettingsDirty} />
              ) : (
                <AgentSettingsForm section={settings} onDirty={setSettingsDirty} />
              )}
            </article>
          </main>
        </section>
      ) : paper ? (
        <main className="home">
          <div>
            <Button variant="ghost" onClick={() => setPaper(undefined)}>
              <ArrowLeft /> 返回论文库
            </Button>
          </div>
          {paper.kind === "legacy" ? (
            <InlineMessage variant="warning">
              旧版论文（v{paper.version}）已启用只读保护。本版本无法打开正文，未修改任何文件。
            </InlineMessage>
          ) : (
            <section>
              <h1 className="tw:wrap-anywhere">{paper.manifest.name}</h1>
              <p>{paper.manifest.source.kind === "arxiv" ? `arXiv · ${paper.manifest.source.id}` : "PDF"}</p>
            </section>
          )}
          <p className="tw:wrap-anywhere tw:text-muted">{paper.root}</p>
        </main>
      ) : (
        <main className="home">
          <div className="home-heading">
            <span>
              <BookOpen />
            </span>
            <h1>论文库</h1>
            <IconButton label="设置" onClick={() => setSettings("projects")}>
              <Settings />
            </IconButton>
          </div>
          <div>
            <Button variant="primary" disabled={busy} onClick={() => void openProject()}>
              <FolderOpen /> 打开论文文件夹
            </Button>
          </div>
          <section aria-label="最近论文">
            <h2>最近论文</h2>
            <div className="recent-projects">
              {preferences.recent.length ? (
                preferences.recent.map(({ name, root, legacyVersion }) => (
                  <Button
                    variant="ghost"
                    key={root}
                    title={root}
                    onClick={() => void openProject(root)}
                    disabled={busy}
                  >
                    <Folder />
                    <span>
                      <strong title={name}>{name}</strong>
                      <small>{root}</small>
                    </span>
                    {legacyVersion && <small>旧版 v{legacyVersion} · 只读保护</small>}
                    <ChevronRight />
                  </Button>
                ))
              ) : (
                <EmptyState>
                  <FolderOpen />
                  <strong>尚无最近论文</strong>
                  <p>打开本地论文后，可以在这里找到它。</p>
                </EmptyState>
              )}
            </div>
          </section>
        </main>
      )}
      {destination !== undefined && (
        <ConfirmDialog
          title={"未保存的" + subject}
          description={`离开后会丢弃尚未保存的${subject}修改。确定离开吗？`}
          confirmLabel="放弃并离开"
          cancelLabel="继续编辑"
          onConfirm={() => {
            setSettingsState(destination);
            setDestination(undefined);
          }}
          onClose={() => setDestination(undefined)}
        />
      )}
    </>
  );
}
