import type { TextAnnotation } from "./records.js";

export type AnnotationMutation =
  | { action: "create"; selection: unknown; kind: TextAnnotation["kind"]; comment: string }
  | { action: "edit"; id: string; expectedUpdatedAt: string; comment: string }
  | { action: "delete"; id: string; expectedUpdatedAt: string };
