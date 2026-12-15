import { useId, type ReactNode } from "react";
import { cn } from "./cn";

/** Accessible tabs (arrow keys move between tabs). */
export function Tabs<K extends string>({
  tabs,
  value,
  onChange,
  children,
}: {
  tabs: { key: K; label: ReactNode }[];
  value: K;
  onChange: (k: K) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-surface-line">
        {tabs.map((tab, i) => (
          <button
            key={tab.key}
            role="tab"
            id={`${id}-${tab.key}`}
            aria-selected={value === tab.key}
            aria-controls={`${id}-panel`}
            tabIndex={value === tab.key ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") onChange(tabs[(i + 1) % tabs.length]!.key);
              if (e.key === "ArrowLeft") onChange(tabs[(i - 1 + tabs.length) % tabs.length]!.key);
            }}
            className={cn(
              "whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors",
              value === tab.key
                ? "border-brand text-brand"
                : "border-transparent text-ink-soft hover:text-ink",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`} className="pt-4">
        {children}
      </div>
    </div>
  );
}
