import { KeyRound } from "lucide-react";
import type { AgentSettings } from "../../shared/contracts";

interface CredentialHeadingProps {
  label: string;
  saved: Pick<AgentSettings["services"][number], "hasKey" | "keyError">;
  pending?: "clear" | "save";
}

const labels = {
  clear: "待清除",
  save: "待保存",
  invalid: "需要更新",
  configured: "已配置",
  missing: "未配置",
};

export function CredentialHeading({ label, saved, pending }: CredentialHeadingProps) {
  const state = pending ?? (saved.keyError ? "invalid" : saved.hasKey ? "configured" : "missing");
  return (
    <div className="settings-key-heading">
      <span>
        <KeyRound /> {label}
      </span>
      <span className="key-state" data-state={state}>
        {labels[state]}
      </span>
    </div>
  );
}
