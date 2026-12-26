import { FolderOpen } from "lucide-react";
import { Button } from "./ui/Button";

export async function chooseProjectPath(kind: "pdf" | "folder", reportError: (message: string) => void) {
  reportError("");
  try {
    return await window.desktop.choose(kind);
  } catch (error) {
    reportError((error as Error).message.replace(/^Error invoking remote method '[^']+': Error: /, ""));
    return null;
  }
}

interface ProjectLocationProps {
  name: string;
  parent: string;
  makeDefault: boolean;
  busy: boolean;
  previewId: string;
  onParentChange?: (path: string) => void;
  onDefaultChange: (checked: boolean) => void;
  onError: (message: string) => void;
}

export function ProjectLocation({
  name,
  parent,
  makeDefault,
  busy,
  previewId,
  onParentChange,
  onDefaultChange,
  onError,
}: ProjectLocationProps) {
  const separator = parent.includes("\\") ? "\\" : "/";
  return (
    <>
      <div role="group" aria-label="保存位置" className="tw:grid tw:gap-2">
        <span className="ui-field-label">保存位置</span>
        <div className="location">
          <span className="path">{parent || "请选择工程文件夹"}</span>
          <Button
            disabled={busy || !onParentChange}
            onClick={async () => {
              const folder = await chooseProjectPath("folder", onError);
              if (folder) onParentChange?.(folder);
            }}
          >
            <FolderOpen /> 选择位置
          </Button>
        </div>
      </div>
      <div className="tw:grid tw:gap-2">
        <span className="ui-field-label">完整工程路径</span>
        <output aria-label="完整工程路径" className="path preview" data-testid={previewId}>
          {parent ? parent.replace(/[\\/]$/, "") + separator + name : "尚未选择保存位置"}
        </output>
      </div>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={makeDefault}
          disabled={busy}
          onChange={(event) => onDefaultChange(event.target.checked)}
        />
        将此位置设为默认工程文件夹
      </label>
    </>
  );
}
