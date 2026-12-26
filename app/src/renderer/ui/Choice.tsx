import { Check, ChevronDown, X, type LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { IconButton } from "./Button";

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

interface ChoiceItem<T> {
  id: string;
  value: T;
  icon: LucideIcon;
  label: string;
  detail?: string;
  keywords?: string;
  selected: boolean;
}

interface ChoiceMenuProps<T> {
  label: string;
  text: string;
  search: string;
  className?: string;
  items: ChoiceItem<T>[];
  multiple?: boolean;
  onChoose: (value: T) => void;
  onOpenChange?: (open: boolean) => void;
}

export function ChoiceMenu<T>({
  label,
  text,
  search,
  className = "",
  items,
  multiple,
  onChoose,
  onOpenChange,
}: ChoiceMenuProps<T>) {
  const id = useId();
  const [query, setQuery] = useState<string | null>(null);
  const needle = query?.trim().toLowerCase() ?? "";
  const matches =
    query === null
      ? []
      : items.filter(({ label, detail, keywords }) =>
          [label, detail, keywords].some((value) => value?.toLowerCase().includes(needle)),
        );
  return (
    <>
      <button
        type="button"
        className={`choice-trigger ${className}`}
        title={text}
        aria-label={label}
        aria-haspopup="dialog"
        popoverTarget={id}
      >
        <span>{text}</span>
        <ChevronDown aria-hidden="true" />
      </button>
      <div
        id={id}
        popover="auto"
        className="choice-menu"
        role="dialog"
        aria-label={label}
        onToggle={(event) => {
          const open = event.newState === "open";
          if (open) event.currentTarget.querySelector("input")?.focus();
          setQuery(open ? "" : null);
          onOpenChange?.(open);
        }}
        onBlur={(event) => {
          const target = event.relatedTarget;
          if (target instanceof HTMLButtonElement && target.popoverTargetElement === event.currentTarget) return;
          if (target && !event.currentTarget.contains(target)) event.currentTarget.hidePopover();
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || !["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
          const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button[aria-pressed]"));
          if (event.key === "Enter") {
            if (event.target instanceof HTMLInputElement) {
              event.preventDefault();
              options[0]?.click();
            }
            return;
          }
          if (!options.length) return;
          event.preventDefault();
          const index = options.findIndex((item) => item === event.target);
          const next = event.key === "ArrowDown" ? index + 1 : index <= 0 ? options.length - 1 : index - 1;
          options[next % options.length].focus();
        }}
      >
        <div className="choice-search">
          <input
            className="ui-input"
            aria-label={search}
            placeholder={search}
            value={query ?? ""}
            onChange={(event) => setQuery(event.target.value)}
          />
          <IconButton label={`关闭${label}`} popoverTarget={id} popoverTargetAction="hide">
            <X />
          </IconButton>
        </div>
        <div className="choice-options">
          {matches.map(({ id, value, label, detail, keywords, selected, icon: Icon }) => (
            <button
              key={id}
              type="button"
              tabIndex={-1}
              aria-pressed={selected}
              className="choice-row"
              title={keywords || label}
              onClick={(event) => {
                if (!multiple) event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
                onChoose(value);
              }}
            >
              <Icon aria-hidden="true" />
              <span>{label}</span>
              {detail && <small>{detail}</small>}
              {selected && <Check aria-hidden="true" />}
            </button>
          ))}
          {!matches.length && <p role="status">没有匹配项</p>}
        </div>
      </div>
    </>
  );
}
