import { useEffect, useState } from "react";
import type { AgentSettings, ThinkingLevel } from "../shared/contracts";

const listeners = new Set<(settings: AgentSettings) => void>();

export async function selectConfiguredModel(modelId: string, thinking?: ThinkingLevel) {
  const settings = await window.desktop.agent<AgentSettings>({ type: "selectModel", modelId, thinking });
  for (const receive of listeners) receive(settings);
}

export function useModelCatalog(onError?: (reason: string) => void) {
  const [catalog, setCatalog] = useState<AgentSettings | null>();
  useEffect(() => {
    let loading = true;
    function receive(settings: AgentSettings) {
      loading = false;
      setCatalog(settings);
    }
    listeners.add(receive);
    void window.desktop.agent<AgentSettings>({ type: "settings" }).then(
      (settings) => {
        if (loading) receive(settings);
      },
      (error: Error) => {
        if (!loading) return;
        setCatalog(null);
        onError?.(error.message);
      },
    );
    return () => {
      loading = false;
      listeners.delete(receive);
    };
  }, [onError]);
  return catalog;
}
