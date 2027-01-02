export type TranslationSentenceStatus = "ready" | "gap" | "stale";

/** 已提交译文的 generator 事实；不含 API key、代理或机器配置。 */
export interface TranslationGenerator {
  provider: string;
  service?: string;
  serviceFingerprint?: string;
  model: string;
  promptVersion: number;
  schemaVersion: number;
  /** crd.7 起记录的规范化版本；旧侧车缺省仍合法。 */
  normalizationVersion?: number;
}
