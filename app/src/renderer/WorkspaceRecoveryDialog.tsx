import type { WorkspaceRecovery } from "../shared/workspace";
import { CopyDraft } from "./DraftDialogs";
import { Button } from "./ui/Button";
import { Dialog } from "./ui/Dialog";

interface Props {
  recovery: Extract<WorkspaceRecovery, { status: "choose" }>;
  error: string;
  busy: boolean;
  onClose: () => void;
  onChoose: (id: string | null) => void;
}

export function WorkspaceRecoveryDialog({ recovery, error, busy, onClose, onChoose }: Props) {
  return (
    <Dialog
      open
      title="选择要恢复的工作区"
      description={recovery.message}
      error={error}
      onClose={onClose}
      allowDismiss={!busy}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            取消
          </Button>
          {!recovery.options.length && (
            <Button disabled={busy} onClick={() => onChoose(null)}>
              重新开始工作区
            </Button>
          )}
        </>
      }
    >
      <div className="tw:grid tw:max-h-[50vh] tw:gap-3 tw:overflow-auto">
        {recovery.recoverable?.map((item, index) => (
          <CopyDraft key={item.id + index} draft={item} />
        ))}
        {recovery.options.map(({ id, tabs, titles, savedAt, drafts }) => (
          <div className="tw:grid tw:min-w-0 tw:gap-1" key={id}>
            <strong>
              {new Date(savedAt).toLocaleString()} · {tabs ? `${tabs} 个页签` : "空工作区"}
              {drafts && ` · ${drafts} 份草稿`}
            </strong>
            <span className="tw:wrap-anywhere">{titles.join("、")}</span>
            <Button disabled={busy} onClick={() => onChoose(id)}>
              恢复这份现场 · {id.slice(0, 8)}
            </Button>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
