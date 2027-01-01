import { useRef, useState } from "react";
import type { DraftCopy } from "../shared/workspace";
import type { DraftOwner } from "./workspace-drafts";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";

export type CloseChoice = "keep" | "discard" | "cancel";
export interface CloseRequest {
  target: DraftOwner;
  reply: (choice: CloseChoice) => void;
}

export function DraftCloseDialog({ request }: { request: CloseRequest }) {
  const keep = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const { target } = request;
  const markdown = "path" in target;
  const corrections = "sources" in target ? target.size : 0;
  const sources = "sources" in target ? target.sources.size : markdown ? 0 : 1;
  const contents = [
    corrections && corrections + " 份修正草稿",
    sources && sources + " 份来源冲突草稿",
    markdown && "此文件未保存的编辑",
  ]
    .filter(Boolean)
    .join("和");
  function choose(choice: CloseChoice) {
    setBusy(true);
    request.reply(choice);
  }
  return (
    <Dialog
      open
      title={markdown ? "放弃未保存的编辑" : corrections ? "放弃未发布的修正" : "关闭来源冲突"}
      description={`默认保留草稿，重开后可以继续。不会发布或覆盖文件。选择放弃将丢弃 ${contents}。`}
      initialFocus={keep}
      allowDismiss={!busy}
      onClose={() => choose("cancel")}
      footer={
        <>
          <Button disabled={busy} onClick={() => choose("cancel")}>
            继续编辑
          </Button>
          <Button disabled={busy} variant="danger" onClick={() => choose("discard")}>
            {markdown ? "放弃并离开" : "放弃并关闭"}
          </Button>
          <button disabled={busy} ref={keep} className="button primary" type="button" onClick={() => choose("keep")}>
            {busy ? "正在保存…" : "保留并关闭"}
          </button>
        </>
      }
    />
  );
}

export function CopyDraft({ draft }: { draft: DraftCopy }) {
  const [status, setStatus] = useState("");
  const data = draft.kind === "markdown" ? (JSON.parse(draft.payload) as { text?: unknown }) : undefined;
  const content = typeof data?.text === "string" ? data.text : draft.payload;
  return (
    <div className="tw:grid tw:gap-2">
      <label>
        {draft.title}
        <textarea className="ui-input" readOnly value={content} />
      </label>
      <Button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(content);
            setStatus("已复制");
          } catch {
            setStatus("无法写入剪贴板，请选中上方内容复制。");
          }
        }}
      >
        复制草稿
      </Button>
      <span role="status">{status}</span>
    </div>
  );
}
