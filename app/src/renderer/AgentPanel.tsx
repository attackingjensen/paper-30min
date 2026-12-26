import type { SessionDrafts } from "./session-drafts";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  GitBranch,
  Plus,
  Settings2,
  Sparkles,
  Square,
  FileCode,
  Terminal,
  FileOutput,
  Globe,
  Brain,
  Check,
  FileText,
  MessagesSquare,
  Cpu,
} from "lucide-react";
import { AgentMessage } from "./AgentMessage";
import { ChoiceMenu, ChoiceOption } from "./ui/Choice";
import { IconButton } from "./ui/Button";
import { InlineMessage } from "./ui/Feedback";
import type { ChatAttachment } from "../shared/chat-input";
import "./agent.css";
import type {
  AgentCommand,
  AgentSettings,
  ChatSession,
  ChatUpdate,
  ThinkingLevel,
  ChatTool,
} from "../shared/contracts";
import { mergeChatUpdate } from "../shared/chat-updates";

export function AgentPanel({
  root,
  onSettings,
  drafts,
  inputRef,
  onOpenFile,
}: {
  root: string;
  onSettings: () => void;
  drafts: SessionDrafts;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onOpenFile: (path: string) => void;
}) {
  const [listed, setListed] = useState(false);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const latest = useRef(new Map<string, ChatSession>());
  const view = useSyncExternalStore(drafts.subscribe, drafts.snapshot);
  const { active, text, attachments } = view;
  const [materials, setMaterials] = useState<ChatAttachment[]>([]);
  const [attachmentOpen, setAttachmentOpen] = useState(false);
  const [mention, setMention] = useState<{ from: number; to: number; query: string }>();
  const [choice, setChoice] = useState(0);
  const [preview, setPreview] = useState<{ title: string; text: string }>();
  const choices = materials.filter((item) =>
    `${item.label} ${item.value}`.toLowerCase().includes(mention?.query.toLowerCase() ?? ""),
  );
  function attached(item: ChatAttachment) {
    return attachments.find((value) => value.kind === item.kind && value.value === item.value);
  }
  function choose(item: ChatAttachment) {
    if (!mention) return;
    drafts.edit({
      text: text.slice(0, mention.from) + text.slice(mention.to),
      attachments: attached(item) ? attachments : [...attachments, item],
    });
    setMention(undefined);
    inputRef.current?.focus();
  }
  function updateMention(input: HTMLTextAreaElement) {
    const end = input.selectionStart;
    const match = /(?:^|\s)@([^\s@]*)$/.exec(input.value.slice(0, end));
    setMention(match ? { from: end - match[1].length - 1, to: end, query: match[1] } : undefined);
    setChoice(0);
  }
  const materialsOpen = !!mention || attachmentOpen;
  const mentionList = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    mentionList.current?.querySelector("[data-highlighted]")?.scrollIntoView({ block: "nearest" });
  }, [choice, materials, mention]);
  useEffect(() => {
    if (!materialsOpen) {
      setMaterials([]);
      return;
    }
    let disposed = false;
    void window.desktop
      .agent<ChatAttachment[]>({ type: "materials", root })
      .then((items) => {
        if (!disposed) setMaterials(items);
      })
      .catch((error) => {
        if (!disposed) setError(error.message);
      });
    return () => {
      disposed = true;
    };
  }, [root, materialsOpen]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [catalog, setCatalog] = useState<AgentSettings>();
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const update = useCallback(
    (event: ChatUpdate) => {
      if (event.root !== root) return;
      const previous = latest.current.get(event.id);
      const next = mergeChatUpdate(previous, event);
      if (!next || next === previous) return next;
      latest.current.set(next.id, next);
      setSessions([...latest.current.values()]);
      return next;
    },
    [root],
  );
  useEffect(() => {
    let disposed = false;
    const initial = drafts.snapshot();
    const recovering = new Map<string, ChatUpdate>();
    function receive(event: ChatUpdate) {
      if (disposed || event.root !== root || update(event)) return;
      const { id } = event;
      const pending = recovering.get(id);
      if (!pending || pending.revision < event.revision) recovering.set(id, event);
      if (pending) return;
      void window.desktop
        .agent<ChatSession>({ type: "open", root, id })
        .then((snapshot) => {
          if (disposed) return;
          update(snapshot);
          const latestEvent = recovering.get(id)!;
          recovering.delete(id);
          update(latestEvent);
        })
        .catch((e) => {
          recovering.delete(id);
          if (!disposed) setError(e.message);
        });
    }
    const unsubscribe = window.desktop.watchAgent(receive);
    void window.desktop
      .agent<ChatSession[]>({ type: "list", root })
      .then((items) => {
        if (disposed) return;
        for (const item of items) update(item);
        setListed(true);
        const selected = drafts.snapshot();
        if (
          !selected.text &&
          !selected.attachments.length &&
          !items.some((item) => item.id === selected.active) &&
          selected === initial
        )
          drafts.select(items[0]?.id ?? "");
      })
      .catch((e) => {
        if (!disposed) setError(e.message);
      });
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [root, update, drafts]);
  useEffect(() => {
    let disposed = false;
    void window.desktop
      .agent<AgentSettings>({ type: "settings" })
      .then((value) => {
        if (!disposed) setCatalog(value);
      })
      .catch((e) => {
        if (!disposed) setError(e.message);
      });
    return () => {
      disposed = true;
    };
  }, []);
  const current = sessions.find((s) => s.id === active);
  const detached = listed ? drafts.detached(sessions) : [];
  const restoring = !listed && !!active && !current;
  const selectedModel = catalog?.models.find((model) => model.id === catalog.selectedModelId);
  async function selectModel(modelId: string, thinking?: ThinkingLevel) {
    try {
      setCatalog(
        await window.desktop.agent<AgentSettings>({
          type: "selectModel",
          modelId,
          thinking,
        }),
      );
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useLayoutEffect(() => {
    const el = scroll.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [active, current?.revision]);
  async function command(command: AgentCommand, select = false) {
    setPending(true);
    setError("");
    try {
      const state = await window.desktop.agent<ChatSession>(command);
      update(state);
      if (select) {
        follow.current = true;
        setAwayFromBottom(false);
        drafts.select(state.id);
      }
      return state;
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
    } finally {
      setPending(false);
    }
  }
  async function send() {
    if ((!text.trim() && !attachments.length) || pending) return;
    follow.current = true;
    setAwayFromBottom(false);
    let submitted = view;
    if (restoring) return;
    if (!current) {
      const created = await command({ type: "create", root });
      if (!created) return;
      const bound = drafts.bind(created.id, view);
      if (!bound) return;
      submitted = bound;
    }
    if (
      await command({
        type: "send",
        root,
        id: submitted.active,
        text,
        attachments,
      })
    ) {
      drafts.sent(submitted);
      setPreview(undefined);
    }
  }
  return (
    <aside className="right">
      <div className="agent-head">
        <Sparkles />
        <span>Agent</span>
        <div className="session-switch">
          {(sessions.length > 0 || detached.length > 0) && (
            <select
              aria-label="会话"
              value={active}
              onChange={(e) => {
                follow.current = true;
                setAwayFromBottom(false);
                drafts.select(e.target.value);
                setPreview(undefined);
                setMention(undefined);
                setError("");
              }}
            >
              {!active && !detached.includes("") && (
                <ChoiceOption icon={MessagesSquare} value="">
                  选择会话
                </ChoiceOption>
              )}
              {detached.map((id) => (
                <ChoiceOption icon={MessagesSquare} key={id} value={id}>
                  未发送的草稿 {id.slice(0, 8)}
                </ChoiceOption>
              ))}
              {sessions.map((s) => (
                <ChoiceOption icon={MessagesSquare} key={s.id} value={s.id}>
                  {s.title}
                  {s.busy ? " · 运行中" : ""}
                </ChoiceOption>
              ))}
            </select>
          )}
        </div>
        <IconButton
          label="新会话"
          disabled={pending}
          onClick={async () => {
            if (!(await command({ type: "create", root }, true))) return;
            setPreview(undefined);
            setMention(undefined);
          }}
        >
          <Plus />
        </IconButton>
      </div>
      <div
        className="chat"
        ref={scroll}
        onScroll={() => {
          const el = scroll.current;
          if (!el) return;
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
          setAwayFromBottom(!follow.current);
        }}
      >
        {!current?.messages.length && (
          <div className="agent-welcome">
            <div className="agent-welcome-mark">
              <Sparkles />
            </div>
            <h3>从一个问题开始</h3>
            <p>聊聊你的想法，或继续探索阅读中遇到的问题。</p>
          </div>
        )}
        {/* A conversation is append-only. Keep each row mounted when its provisional
            message ID is replaced by Pi's persisted ID (including open details). */}
        {current?.messages.map((m, index) => (
          <div className={`chat-message ${m.role}`} key={`${current.id}:${index}`}>
            <div className="message-head">
              <span>
                {m.role === "user" ? (
                  "你"
                ) : (
                  <>
                    <Sparkles /> Agent
                  </>
                )}
              </span>
              {m.id !== "streaming" && m.id !== "pending-user" && !current.busy && (
                <IconButton
                  label="从此消息分支"
                  disabled={pending}
                  onClick={() =>
                    void command(
                      {
                        type: "branch",
                        root,
                        id: current.id,
                        messageId: m.id,
                      },
                      true,
                    )
                  }
                >
                  <GitBranch />
                </IconButton>
              )}
            </div>
            {m.role === "assistant" && m.thinking && (
              <details className="process-card thinking-card">
                <summary>
                  <Brain />
                  <span className="process-title">思考过程</span>
                  <ChevronDown className="process-chevron" />
                </summary>
                <div className="thinking-content">{m.thinking}</div>
              </details>
            )}
            <AgentMessage text={m.text} role={m.role} onError={setError} />
            {m.tools?.map((tool) => (
              <ToolProcess key={tool.id} tool={tool} onOpenFile={onOpenFile} />
            ))}
            {m.status && <small>{m.status === "aborted" ? "已停止" : "请求失败"}</small>}
          </div>
        ))}
        {current?.queued.map((message, i) => (
          <div className="queued-message" key={i}>
            待补充：
            <AgentMessage text={message} role="user" onError={setError} />
          </div>
        ))}
        {(error || current?.error) && (
          <InlineMessage variant="error" className="agent-error">
            {error || current?.error}
          </InlineMessage>
        )}
      </div>
      <div className="composer-wrap">
        {awayFromBottom && (
          <button
            className="latest-message"
            onClick={() => {
              follow.current = true;
              setAwayFromBottom(false);
              if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
            }}
          >
            <ArrowDown /> 回到最新消息
          </button>
        )}
        <div className={`agent-activity ${current?.busy ? "active" : ""}`} role={current?.busy ? "status" : undefined}>
          {current?.busy ? (
            <>
              <span />
              {current.stopping ? "正在停止…" : current.compacting ? "正在压缩上下文…" : "正在处理…"}
            </>
          ) : (
            "Enter 发送 · Ctrl+Enter 换行"
          )}
        </div>
        <div className="composer">
          <div className="chat-attachments">
            {attachments.map((item) => (
              <span key={`${item.kind}:${item.value}`}>
                <button title={item.value} onClick={() => setPreview({ title: item.label, text: item.value })}>
                  {item.kind === "skill" ? "Skill" : "文档"} · {item.label}
                </button>
                <button
                  aria-label={`移除 ${item.label}`}
                  onClick={() => {
                    drafts.edit({ attachments: attachments.filter((value) => value !== item) });
                    setPreview(undefined);
                  }}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          {preview && (
            <section className="chat-source-preview" aria-label="附件预览">
              <button onClick={() => setPreview(undefined)}>关闭预览</button>
              <pre>{preview.text}</pre>
            </section>
          )}
          {mention && (
            <div
              ref={mentionList}
              className="mention-menu"
              role="listbox"
              aria-multiselectable="true"
              aria-label="选择文档或 Skill"
            >
              {(["document", "skill"] as const).map((kind) => (
                <section key={kind}>
                  <strong>{kind === "document" ? "工程文档" : "产品 Skills"}</strong>
                  {choices
                    .filter((item) => item.kind === kind)
                    .map((item) => (
                      <button
                        role="option"
                        className="choice-row"
                        data-highlighted={choices[choice] === item || undefined}
                        aria-selected={!!attached(item)}
                        key={item.value}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => choose(item)}
                      >
                        {kind === "document" ? <FileText aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
                        <span>{item.label}</span>
                        {item.value !== item.label && <small>{item.value}</small>}
                        {attached(item) && <Check aria-hidden="true" />}
                      </button>
                    ))}
                </section>
              ))}
              {!choices.length && <p>没有匹配材料</p>}
            </div>
          )}
          <textarea
            ref={inputRef}
            aria-label="Agent 消息"
            placeholder="有什么想聊的？"
            title="Enter 发送，Ctrl+Enter 换行"
            value={text}
            maxLength={100000}
            onChange={(e) => {
              drafts.edit({ text: e.target.value });
              updateMention(e.target);
            }}
            onBlur={() => setMention(undefined)}
            onSelect={(event) => updateMention(event.currentTarget)}
            onKeyDown={(event) => {
              if (mention && !event.nativeEvent.isComposing) {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setMention(undefined);
                  return;
                }
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setChoice(
                    (value) =>
                      (value + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % Math.max(1, choices.length),
                  );
                  return;
                }
                if ((event.key === "Enter" || event.key === "Tab") && choices[choice]) {
                  event.preventDefault();
                  choose(choices[choice]);
                  return;
                }
              }
              if (event.key !== "Enter" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              event.preventDefault();
              if (event.ctrlKey) {
                const input = event.currentTarget;
                input.setRangeText("\n", input.selectionStart, input.selectionEnd, "end");
                drafts.edit({ text: input.value });
              } else if (!event.repeat) {
                void send();
              }
            }}
            disabled={pending || current?.stopping}
          />
          <div className="composer-foot">
            <div className="composer-config">
              <ChoiceMenu
                label="附件"
                text="附件"
                search="搜索附件"
                multiple
                onOpenChange={(open) => {
                  setAttachmentOpen(open);
                  if (open) setMention(undefined);
                }}
                items={
                  attachmentOpen
                    ? materials.map((item) => ({
                        id: `${item.kind}:${item.value}`,
                        value: item,
                        icon: item.kind === "document" ? FileText : Sparkles,
                        label: item.kind === "document" ? item.label.split("/").at(-1)! : item.label,
                        detail: item.kind === "document" ? "文档" : "Skill",
                        keywords: item.value,
                        selected: !!attached(item),
                      }))
                    : []
                }
                onChoose={(item) => {
                  const existing = attached(item);
                  drafts.edit({
                    attachments: existing ? attachments.filter((value) => value !== existing) : [...attachments, item],
                  });
                  setPreview(undefined);
                }}
              />
              <ChoiceMenu
                className="model-picker-trigger"
                label="选择模型"
                text={selectedModel?.name || selectedModel?.model || "选择模型"}
                search="搜索模型"
                items={
                  catalog?.models.map((model) => ({
                    id: model.id,
                    value: model.id,
                    icon: Cpu,
                    label: model.name || model.model || "未命名模型",
                    detail: catalog.services.find((item) => item.id === model.serviceId)?.name,
                    keywords: model.model,
                    selected: model.id === catalog.selectedModelId,
                  })) ?? []
                }
                onChoose={(id) => void selectModel(id)}
              />
              {selectedModel && (
                <select
                  aria-label="思考等级"
                  value={selectedModel.thinking}
                  onChange={(e) => void selectModel(selectedModel.id, e.target.value as ThinkingLevel)}
                >
                  {selectedModel.availableThinking.map((level) => (
                    <ChoiceOption icon={Brain} key={level} value={level}>
                      {level === "off" ? "不思考" : level}
                    </ChoiceOption>
                  ))}
                </select>
              )}
              <IconButton label="模型设置" className="model-settings-link" onClick={onSettings}>
                <Settings2 />
              </IconButton>
            </div>
            <div className="row">
              {current?.busy && (
                <IconButton
                  label="停止回复"
                  className="stop-response"
                  disabled={current.stopping}
                  onClick={() => void command({ type: "stop", root, id: current.id })}
                >
                  <Square />
                </IconButton>
              )}
              <IconButton
                label={current?.busy ? "补充消息" : "发送消息"}
                disabled={restoring || pending || (!text.trim() && !attachments.length) || current?.stopping}
                onClick={() => void send()}
              >
                <ArrowUp />
              </IconButton>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

function ToolProcess({ tool, onOpenFile }: { tool: ChatTool; onOpenFile: (path: string) => void }) {
  const details = tool.details as
    | {
        artifacts?: string[];
        change?: { path: string; patch: string };
        conflict?: {
          base: string | null;
          current: string | null;
          proposed: string;
        };
      }
    | undefined;
  const args = tool.arguments as
    | {
        path?: string;
        command?: string;
        query?: string;
        url?: string;
        responseId?: string;
      }
    | undefined;
  return (
    <details className="process-card tool-process" data-tool={tool.name} data-status={tool.status}>
      <summary>
        {["web_search", "fetch_content", "get_search_content"].includes(tool.name) ? (
          <Globe />
        ) : tool.name === "bash" ? (
          <Terminal />
        ) : (
          <FileCode />
        )}
        <span className="process-title">
          <span className="process-name">
            {{
              read: "读取文件",
              read_pdf: "读取 PDF 原文",
              write: "写入文件",
              edit: "编辑文件",
              bash: "运行命令",
              web_search: "搜索网页",
              fetch_content: "读取网页",
              get_search_content: "继续查阅",
            }[tool.name] ?? tool.name}
          </span>
          <span className="process-subject" title={args?.path ?? args?.query ?? args?.url ?? args?.responseId}>
            {args?.query ??
              args?.url ??
              args?.path?.replace(/\\/g, "/").split("/").at(-1) ??
              (tool.name === "bash" ? "PowerShell" : args?.responseId)}
          </span>
        </span>
        <small className="process-status">
          {
            {
              running: "运行中",
              done: "完成",
              error: "失败",
              aborted: "已停止",
            }[tool.status]
          }
        </small>
        <ChevronDown className="process-chevron" />
      </summary>
      <div className="process-body">
        <div className="process-label">参数 · {tool.name}</div>
        <pre className="tool-arguments">{args?.command ?? JSON.stringify(tool.arguments, null, 2)}</pre>
        {tool.output && (
          <>
            <div className="process-label">结果</div>
            <pre className="tool-output">{tool.output}</pre>
          </>
        )}
        {details?.change && (
          <>
            <button className="tool-file" onClick={() => onOpenFile(details.change!.path)}>
              <FileOutput />
              {details.change.path}
            </button>
            <pre className="tool-diff">{details.change.patch || "内容未改变"}</pre>
          </>
        )}
        {details?.artifacts?.map((file) => (
          <button key={file} className="tool-file" onClick={() => onOpenFile(file)}>
            <FileOutput />
            {file}
          </button>
        ))}
        {details?.conflict && (
          <div className="tool-conflict">
            <strong>写入冲突</strong>
            <label>读取基线</label>
            <pre>{details.conflict.base ?? "新文件"}</pre>
            <label>磁盘内容</label>
            <pre>{details.conflict.current ?? "文件已删除"}</pre>
            <label>本次内容</label>
            <pre>{details.conflict.proposed}</pre>
          </div>
        )}
      </div>
    </details>
  );
}
