import { createHash } from "node:crypto";
import type { ModelConfig } from "./agent-settings.js";

export function serviceFingerprint(service: ModelConfig["services"][number]) {
  const endpoint = new URL(service.baseUrl).href.replace(/\/$/, "");
  return createHash("sha256")
    .update(JSON.stringify([service.id, service.api, endpoint]))
    .digest("hex");
}
