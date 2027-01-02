import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
export function ChoiceOption({
  value,
  icon: Icon,
  children,
}: {
  value: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <option value={value}>
      <Icon aria-hidden="true" />
      <span>{children}</span>
    </option>
  );
}
