"use client";

import { cn } from "@/lib/utils";
import { focusRingClass } from "./button";

export type SegmentedTabOption = {
  id: string;
  label: string;
  disabled?: boolean;
};

type SegmentedTabsProps = {
  options: SegmentedTabOption[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
  /** Accessible name for the tablist */
  "aria-label": string;
};

/**
 * SegmentedTabs — sharp toggle strip for 2–5 mutually exclusive modes.
 * Use for in-card filters or compact hub switches (not browser tabs).
 */
export function SegmentedTabs({
  options,
  value,
  onChange,
  className,
  "aria-label": ariaLabel,
}: SegmentedTabsProps) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "inline-flex max-w-full rounded-sm border border-edge/90 bg-depth/55 p-0.5 shadow-vanta-inset ring-1 ring-inset ring-white/[0.03]",
        className
      )}
    >
      {options.map((opt) => {
        const selected = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-disabled={opt.disabled}
            disabled={opt.disabled}
            onClick={() => !opt.disabled && onChange(opt.id)}
            className={cn(
              focusRingClass,
              "min-h-[2.75rem] min-w-0 flex-1 whitespace-nowrap px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] transition-[color,background-color,box-shadow,transform] duration-vanta ease-vanta sm:px-4 sm:text-[11px]",
              selected
                ? "rounded-[calc(var(--radius-sm)-2px)] bg-raised text-fg shadow-vanta-sm ring-1 ring-inset ring-white/[0.055]"
                : "rounded-sm text-fg-subtle hover:bg-raised/40 hover:text-fg-muted active:scale-[0.99]",
              opt.disabled &&
                "cursor-not-allowed opacity-40 hover:bg-transparent active:scale-100"
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
