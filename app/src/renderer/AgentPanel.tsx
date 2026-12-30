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
  CircleAlert,
  CircleStop,
  Clock3,
} from "lucide-react";
import { CorrectionCard } from "./reader/CorrectionCard";
import { AgentMessage } from "./AgentMessage";
import { AgentReferences } from "./AgentReferences";
import { modelServiceLabel, selectConfiguredModel, useModelCatalog } from "./useModelCatalog";
import { ChoiceMenu, ChoiceOption } from "./ui/Choice";
import { Button, IconButton } from "./ui/Button";
import { InlineMessage } from "./ui/Feedback";
import type { ChatAttachment } from "../shared/chat-input";
import "./agent.css";
import type {
  AgentCommand,
  AgentIntent,
  ChatSession,
  ChatUpdate,
  DocumentTab,
  ThinkingLevel,
  ChatTool,
} from "../shared/contracts";
import { resultKind } from "../shared/results";
import { mergeChatUpdate } from "../shared/chat-updates";

function operation(value: string): AgentIntent | undefined {
  switch (value) {
    case "correction":
    case "source-correction":
      return { kind: "correction", basis: value === "source-correction" ? "source" : "local" };
    case "result":
      return { kind: "result", format: "note", path: "" };
    case "annotation":
      return { kind: "annotation" };
  }
}

function TurnAction({
  drafts,
  view,
  pending,
}: {
  drafts: SessionDrafts;
  view: ReturnType<SessionDrafts["snapshot"]>;
  pending: boolean;
}) {
  const { intent, selections } = view;
  if (!selections.length) return null;
  if (selections.some(({ reference }) => reference.blockTranslation)) {
    return <small>整块译文不支持精确回链，目前仅可讨论。请重新选取译句。</small>;
  }
  const sourceOnly = selections.every(({ reference }) => reference.selection.view.kind === "source");
  const choice =
    intent?.kind === "correction" && intent.basis === "source" ? "source-correction" : (intent?.kind ?? "discussion");
  return (
    <div className="turn-action">
      <select
        aria-label="本轮操作"
        disabled={pending}
        value={choice}
        onChange={(e) => drafts.edit({ intent: operation(e.target.value) })}
      >
        <option value="discussion">仅讨论</option>
        {sourceOnly && <option value="correction">修正原文 · 本地建议</option>}
        {sourceOnly && <option value="source-correction">修正原文 · 核对来源</option>}
        <option value="result">保存成果</option>
        <option value="annotation" disabled={selections.length !== 1}>
          创建批注
        </option>
      </select>
      {intent?.kind === "result" && (
        <>
          <select
            aria-label="成果类型"
            disabled={pending}
            value={intent.format}
            onChange={(e) => drafts.edit({ intent: { ...intent, format: e.target.value as typeof intent.format } })}
          >
            <option value="note">笔记</option>
            <option value="explanation">精解</option>
            <option value="memory">记忆卡片</option>
          </select>
          <input
            className="ui-input"
            aria-label="成果路径"
            disabled={pending}
            placeholder={
              { note: "notes/笔记.md", explanation: "explanations/精解.md", memory: "memories/卡片.md" }[intent.format]
            }
            value={intent.path}
            onChange={(e) => drafts.edit({ intent: { ...intent, path: e.target.value } })}
          />
        </>
      )}
      {intent && (
        <small>
          仅本轮 · {view.selections.length} 个选区
          {intent.kind === "result" &&
            intent.path &&
            (/^tmp\//i.test(intent.path)
              ? " · 临时文件不生成成果卡"
              : " · 按路径归为" +
                { note: "笔记", explanation: "精解", memory: "记忆卡片", markdown: "普通 Markdown" }[
                  resultKind(intent.path)
                ])}
        </small>
      )}
    </div>
  );
}

const actionLabels = {
  write: "写入工程文件",
  edit: "修改工程文件",
  shell: "运行 Windows PowerShell",
  search: "向 Exa 发送搜索请求",
  fetch: "通过 Exa 读取外部网页",
  verify: "登记 Agent 的 PDF 核验",
  correction: "提交修正候选（不会发布）",
  result: "保存成果",
  annotation: "创建批注",
};

export function AgentPanel({
  root,
  tab,
  onSettings,
  drafts,
  inputRef,
  onOpenFile,
}: {
  root: string;
  tab?: DocumentTab;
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
  const choices = materials.filter((item) =>
    `${item.label} ${item.value}`.toLowerCase().includes(mention?.query.toLowerCase() ?? ""),
  );
  function attached(item: ChatAttachment) {
    return attachments.find((value) => value.kind === item.kind && value.value === item.value);
  }
  function choose(item: ChatAttachment) {
    const input = inputRef.current;
    if (!mention || !input) return;
    input.setRangeText("", mention.from, mention.to, "start");
    drafts.edit(
      {
        text: input.value,
        attachments: attached(item) ? attachments : [...attachments, item],
      },
      mention,
    );
    setMention(undefined);
    input.focus();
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
  const catalog = useModelCatalog(setError);
  const scroll = useRef<HTMLDivElement>(null);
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
  const current = sessions.find((s) => s.id === active);
  const detached = listed ? drafts.detached(sessions) : [];
  const sessionOptions = [
    ...detached.map((id) => ({ id, label: id ? `未发送的草稿 ${id.slice(0, 8)}` : "未发送的草稿" })),
    ...sessions.map(({ id, title, busy }) => ({ id, label: busy ? `${title} · 运行中` : title })),
  ];
  if (sessionOptions.length && !active && !detached.includes("")) {
    sessionOptions.unshift({ id: "", label: "选择会话" });
  }
  const sessionLabel = sessionOptions.find(({ id }) => id === active)?.label;
  const restoring = !listed && !!active && !current;
  const models = catalog?.models.filter((model) => model.model) ?? [];
  const selectedModel = models.find((model) => model.id === catalog?.selectedModelId);
  async function selectModel(modelId: string, thinking?: ThinkingLevel) {
    try {
      await selectConfiguredModel(modelId, thinking);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useLayoutEffect(() => {
    const el = scroll.current;
    if (el && !awayFromBottom) el.scrollTop = el.scrollHeight;
  }, [active, current?.revision, awayFromBottom, error]);
  function switchSession(id: string) {
    setAwayFromBottom(false);
    setMention(undefined);
    setError("");
    drafts.select(id);
  }
  async function command(command: AgentCommand, select = false) {
    setPending(true);
    setError("");
    try {
      const state = await window.desktop.agent<ChatSession>(command);
      update(state);
      if (select) switchSession(state.id);
      return state;
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
    } finally {
      setPending(false);
    }
  }
  async function decide(allow: boolean) {
    if (!current?.approval) return;
    await command({
      type: "decide",
      root,
      id: current.id,
      requestId: current.approval.id,
      allow,
      reservedPath: current.approval.kind === "result" ? current.approval.target : undefined,
    });
  }
  async function send() {
    if ((!text.trim() && !attachments.length) || pending || restoring || current?.stopping) return;
    let submitted = view;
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
        tab: tab?.path || tab?.title || "未打开页签",
        intent: submitted.intent,
        selections: submitted.selections.map(({ reference }) => reference),
        attachments,
      })
    ) {
      drafts.sent(submitted);
    }
  }
  return (
    <aside className="right">
      <div className="agent-head">
        <Sparkles />
        <span>Agent</span>
        <div className="session-switch">
          {sessionOptions.length > 0 && (
            <select
              aria-label="会话"
              title={sessionLabel}
              value={active}
              onChange={(e) => switchSession(e.target.value)}
            >
              <button type="button" aria-hidden="true">
                {sessionLabel}
              </button>
              {sessionOptions.map(({ id, label }) => (
                <ChoiceOption icon={MessagesSquare} key={id} value={id}>
                  {label}
                </ChoiceOption>
              ))}
            </select>
          )}
        </div>
        <IconButton label="新会话" disabled={pending} onClick={() => void command({ type: "create", root }, true)}>
          <Plus />
        </IconButton>
      </div>
      <div
        className="chat"
        ref={scroll}
        onScroll={({ currentTarget: el }) => {
          setAwayFromBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 2);
        }}
      >
        {!current?.messages.length && (
          <div className="agent-welcome">
            <div className="agent-welcome-mark">
              <Sparkles />
            </div>
            <h3>从一个问题开始</h3>
            <p>选中论文中的一段文字提问，或输入 @ 引用工程文档和 Skill。</p>
            {catalog && !selectedModel?.model && (
              <Button variant="ghost" className="tw:mt-3" onClick={onSettings}>
                配置模型 <Settings2 />
              </Button>
            )}
          </div>
        )}
        {current?.messages.map((m, index) => (
          <div className={`chat-message ${m.role}`} data-status={m.status} key={`${current.id}:${index}`}>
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
              {m.status !== "unsent" && m.id !== "streaming" && m.id !== "pending-user" && !current.busy && (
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
            <AgentMessage text={m.text} preview={m.preview} role={m.role} onError={setError} />
            {m.tools?.map((tool) => (
              <ToolProcess key={tool.id} root={root} tool={tool} onOpenFile={onOpenFile} />
            ))}
            {m.status === "error" && (
              <small>
                <CircleAlert /> 请求失败
              </small>
            )}
            {m.status === "aborted" && (
              <small>
                <CircleStop /> 已停止
              </small>
            )}
            {m.status === "unsent" && (
              <small>
                <CircleStop /> 未执行 · 未发送给模型
              </small>
            )}
          </div>
        ))}
        {current?.queued.map((message, i) => (
          <div className="queued-message" key={i}>
            <span>
              <Clock3 /> 待补充
            </span>
            <AgentMessage
              {...(typeof message === "string" ? { text: message } : message)}
              role="user"
              onError={setError}
            />
          </div>
        ))}
        {(error || current?.error) && (
          <InlineMessage variant="error" className="agent-error">
            {error || current?.error}
          </InlineMessage>
        )}
      </div>
      {current?.approval && (
        <section className="agent-approval" aria-label="确认本次操作" data-operation={current.approval.kind}>
          <strong>{actionLabels[current.approval.kind]}</strong>
          <div className="approval-detail" key={current.approval.id}>
            <div className="approval-target">{current.approval.target}</div>
            {current.approval.kind === "shell" && (
              <p>以本机权限执行，没有文件沙箱。仅支持本地计算、绘图和新建输出。下载、解析和翻译请用专门界面。</p>
            )}
            <pre dir="auto">{current.approval.preview}</pre>
          </div>
          <div className="approval-actions">
            <Button variant="ghost" disabled={pending} onClick={() => void decide(false)}>
              拒绝并停止
            </Button>
            <Button disabled={pending} onClick={() => void decide(true)}>
              仅允许这一次
            </Button>
          </div>
        </section>
      )}
      <div className="composer-wrap">
        {awayFromBottom && (
          <Button className="latest-message" onClick={() => setAwayFromBottom(false)}>
            <ArrowDown /> 回到最新消息
          </Button>
        )}
        <div className="agent-activity" role={current?.busy ? "status" : undefined}>
          {current?.busy ? (
            <>
              <span />
              {current.stopping
                ? "正在停止…"
                : current.approval
                  ? "等待确认"
                  : current.compacting
                    ? "正在压缩上下文…"
                    : "正在回复…"}
              {!!current.queued.length && !current.stopping && ` · ${current.queued.length} 条待补充`}
            </>
          ) : (
            "Enter 发送 · Ctrl+Enter 换行"
          )}
        </div>
        <div className="composer">
          <AgentReferences key={active} root={root} drafts={drafts} view={view} onOpenFile={onOpenFile} />
          <TurnAction drafts={drafts} view={view} pending={pending || !!current?.stopping} />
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
            placeholder="输入问题，@ 引用材料"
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
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (mention && !event.ctrlKey) {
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
                if (event.key === "Enter" || (event.key === "Tab" && choices[choice])) {
                  event.preventDefault();
                  if (choices[choice]) choose(choices[choice]);
                  return;
                }
              }
              if (event.key !== "Enter") return;
              event.preventDefault();
              if (event.ctrlKey) {
                const input = event.currentTarget;
                input.setRangeText("\n", input.selectionStart, input.selectionEnd, "end");
                drafts.edit({ text: input.value });
                setMention(undefined);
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
                }}
              />
              <ChoiceMenu
                className="model-picker-trigger"
                label="选择模型"
                text={selectedModel?.name || selectedModel?.model || "选择模型"}
                search="搜索模型"
                items={models.map((model) => ({
                  id: model.id,
                  value: model.id,
                  icon: Cpu,
                  label: model.name || model.model,
                  detail: modelServiceLabel(catalog, model.serviceId),
                  keywords: model.model,
                  selected: model === selectedModel,
                }))}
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
            <div className="composer-actions">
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

function ToolProcess({ root, tool, onOpenFile }: { root: string; tool: ChatTool; onOpenFile: (path: string) => void }) {
  const details = tool.details as
    | {
        candidateId?: string;
        artifacts?: string[];
        pdf?: { path: string; page: number; pageCount: number };
        sourceReport?: { checked: string[]; unchecked: string[] };
        change?: { path: string; patch: string };
        conflict?: {
          base: string | null;
          current: string | null;
          proposed: string;
        };
      }
    | undefined;
  if (tool.name === "propose_correction" && tool.status === "done" && details?.candidateId)
    return <CorrectionCard root={root} candidateId={details.candidateId} tool={tool} />;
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
              read_document: "读取当前正文",
              read_source_html: "查阅固定 HTML 来源",
              read_source_asset: "查阅来源原始图片",
              read_source_pdf: "查阅固定 PDF 原页",
              verify_source_pdf: "登记 PDF 核验",
              propose_correction: "提交修正候选",
              save_result: "保存成果",
              create_annotation: "创建批注",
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
        {tool.status === "done" && details?.pdf && (
          <div className="tool-source">
            <FileText /> 来源 · {details.pdf.path} · 第 {details.pdf.page} 页，共 {details.pdf.pageCount} 页
          </div>
        )}
        {details?.sourceReport && (
          <div className="tool-source-report">
            <div className="process-label">已查范围</div>
            <div>{details.sourceReport.checked.join("；") || "无"}</div>
            <div className="process-label">未查范围</div>
            <div>{details.sourceReport.unchecked.join("；") || "无"}</div>
          </div>
        )}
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
            <Button variant="ghost" className="tool-file" onClick={() => onOpenFile(details.change!.path)}>
              <FileOutput />
              {details.change.path}
            </Button>
            <pre className="tool-diff">{details.change.patch || "内容未改变"}</pre>
          </>
        )}
        {details?.artifacts?.map((file) => (
          <Button variant="ghost" key={file} className="tool-file" onClick={() => onOpenFile(file)}>
            <FileOutput />
            {file}
          </Button>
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
