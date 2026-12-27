import { createHash } from "node:crypto";
import type { ModelConfig } from "./agent-settings.js";

export function serviceFingerprint(service: ModelConfig["services"][number]) {
  const endpoint = new URL(service.baseUrl).href.replace(/\/$/, "");
  return createHash("sha256")
    .update(JSON.stringify([service.id, service.api, endpoint]))
    .digest("hex");
}

export function modelSnapshot(config: ModelConfig) {
  const selected = config.models.find((model) => model.id === config.selectedModelId);
  const service = config.services.find((entry) => entry.id === selected?.serviceId);
  return {
    selected: selected && structuredClone(selected),
    service: service?.baseUrl ? { ...service, fingerprint: serviceFingerprint(service) } : undefined,
    apiKey: service && config.keys[service.id],
    unreadable: service && config.unreadableKeys.includes(service.id),
    proxy: config.proxy,
    proxyUrl: config.proxyUrl,
  };
}

export type ModelSnapshot = ReturnType<typeof modelSnapshot>;

export function requireModel(snapshot: ModelSnapshot, missing: string) {
  const { selected, service, apiKey, unreadable, proxy, proxyUrl } = snapshot;
  if (unreadable) throw new Error("此服务的 API 密钥无法读取，请在设置中替换或移除。");
  if (!selected?.model || !service?.baseUrl || !apiKey) throw new Error(missing);
  return { selected, service, apiKey, proxy, proxyUrl };
}
