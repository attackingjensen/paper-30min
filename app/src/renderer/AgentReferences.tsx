import { useEffect, useState } from "react";
import { FileText, Quote, Sparkles, X } from "lucide-react";
import type { ChatAttachment } from "../shared/chat-input";
import type { ProductSkill } from "../shared/product-skills";
import type { SelectionRange, SessionDrafts } from "./session-drafts";
import { Button, IconButton } from "./ui/Button";
import { InlineMessage } from "./ui/Feedback";

export function AgentReferences({
  root,
  drafts,
  view,
  onOpenFile,
}: {
  root: string;
  drafts: SessionDrafts;
  view: ReturnType<SessionDrafts["snapshot"]>;
  onOpenFile: (path: string) => void;
}) {
  const { text, attachments, selections } = view;
  const [preview, setPreview] = useState<ChatAttachment | SelectionRange>();
  const items = [...selections, ...attachments];
  return (
    <>
      <div className="chat-attachments">
        {items.map((item, index) => {
          const selection = "from" in item;
          const label = selection ? "选区" : item.label;
          const Icon = selection ? Quote : item.kind === "skill" ? Sparkles : FileText;
          return (
            <span key={selection ? item.from : `${item.kind}:${item.value}`}>
              <button
                aria-expanded={item === preview}
                aria-label={selection ? "预览选区" : undefined}
                title={selection ? text.slice(item.from, item.to) : item.value}
                onClick={() => setPreview(item === preview ? undefined : item)}
              >
                <Icon aria-hidden="true" />
                <span>
                  {selection ? `选区 ${index + 1}` : `${item.kind === "skill" ? "Skill" : "文档"} · ${label}`}
                </span>
              </button>
              <IconButton
                label={selection ? "移除选区" : `移除 ${label}`}
                onClick={() => {
                  if (selection) drafts.removeSelection(item);
                  else drafts.edit({ attachments: attachments.filter((value) => value !== item) });
                  if (preview === item) setPreview(undefined);
                }}
              >
                <X />
              </IconButton>
            </span>
          );
        })}
      </div>
      {preview && items.includes(preview) && (
        <section className="chat-source-preview" aria-label={"from" in preview ? "选区预览" : "附件预览"}>
          <div>
            <strong>{"from" in preview ? "选区预览" : preview.label}</strong>
            <IconButton label="关闭预览" onClick={() => setPreview(undefined)}>
              <X />
            </IconButton>
          </div>
          {"from" in preview ? (
            <pre>{text.slice(preview.from, preview.to).trim()}</pre>
          ) : (
            <>
              {preview.kind === "document" && <p>发送时只提供文档路径和版本，Agent 按需读取。</p>}
              {preview.kind === "document" && /\.pdf$/i.test(preview.value) ? (
                <Button variant="ghost" onClick={() => onOpenFile(preview.value)}>
                  打开 PDF
                </Button>
              ) : (
                <AttachmentContent key={`${preview.kind}:${preview.value}`} root={root} item={preview} />
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}

function AttachmentContent({ root, item }: { root: string; item: ChatAttachment }) {
  const [content, setContent] = useState<string>();
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false;
    const request =
      item.kind === "document"
        ? window.desktop.query({ type: "read", root, path: item.value })
        : window.desktop
            .agent<ProductSkill[]>({ type: "listSkills" })
            .then((items) => items.find((skill) => skill.id === item.value)?.content);
    void request
      .then((text) => {
        if (!disposed) setContent(text ?? "无法预览，请检查附件是否仍然可用。");
      })
      .catch((e) => {
        if (!disposed) setError(e.message);
      });
    return () => {
      disposed = true;
    };
  }, [root, item]);
  return error ? <InlineMessage variant="error">{error}</InlineMessage> : <pre>{content ?? "正在读取…"}</pre>;
}
