import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

interface MetricRowProps {
  label: string;
  value: string | number | ReactNode;
  sublabel?: string;
  /** Highlight the row (e.g. biggest leak) */
  accent?: boolean;
  className?: string;
}

/**
 * MetricRow — a single label + value pair for structured data display.
 * Used in rep result cards, athlete summaries, scoring breakdowns.
 */
export function MetricRow({
  label,
  value,
  sublabel,
  accent = false,
  className,
}: MetricRowProps) {
  return (
    <div
      className={cn(
        "flex items-start justify-between py-2.5",
        "border-b border-edge/55 last:border-0",
        accent && "-mx-4 bg-signal-red/5 px-4",
        className
      )}
    >
      <div className="flex flex-col">
        <span className="text-xs font-mono uppercase tracking-widest text-fg-muted">
          {label}
        </span>
        {sublabel && (
          <span className="mt-0.5 text-[10px] text-fg-subtle">{sublabel}</span>
        )}
      </div>
      <div
        className={cn(
          "text-sm font-medium text-right max-w-[60%]",
          accent ? "text-signal-red" : "text-fg",
        )}
      >
        {value}
      </div>
    </div>
  );
}

/** MetricGrid — 2-column grid of metrics */
export function MetricGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-2 gap-3.5 md:gap-4", className)}>{children}</div>
  );
}

/** MetricCell — single cell for use inside MetricGrid */
export function MetricCell({
  label,
  value,
  className,
}: {
  label: string;
  value: string | number | ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-sm border border-edge bg-depth/80 p-3 shadow-vanta-inset",
        className
      )}
    >
      <span className="text-[10px] font-mono uppercase tracking-widest text-fg-subtle">
        {label}
      </span>
      <span className="text-lg font-mono font-bold tabular-nums text-fg">
        {value}
      </span>
    </div>
  );
}
