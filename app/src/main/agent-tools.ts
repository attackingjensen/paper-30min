export function redact(value: string, secrets: string[]) {
  for (const secret of secrets.filter(Boolean)) value = value.split(secret).join("[已隐藏凭据]");
  return value;
}
export function redactData<T>(value: T, secrets: string[]): T {
  if (typeof value === "string") return redact(value, secrets) as T;
  if (Array.isArray(value)) return value.map((item) => redactData(item, secrets)) as T;
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactData(item, secrets)])) as T;
  return value;
}
