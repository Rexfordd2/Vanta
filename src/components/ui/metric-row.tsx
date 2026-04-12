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
        "border-b border-vanta-steel/50 last:border-0",
        accent && "bg-signal-red/5 -mx-4 px-4",
        className
      )}
    >
      <div className="flex flex-col">
        <span className="text-xs font-mono uppercase tracking-widest text-vanta-ash">
          {label}
        </span>
        {sublabel && (
          <span className="text-[10px] text-vanta-smoke mt-0.5">{sublabel}</span>
        )}
      </div>
      <div
        className={cn(
          "text-sm font-medium text-right max-w-[60%]",
          accent ? "text-signal-red" : "text-vanta-white"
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
    <div className={cn("grid grid-cols-2 gap-3", className)}>{children}</div>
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
        "flex flex-col gap-1 p-3 bg-vanta-obsidian border border-vanta-steel rounded-sm",
        className
      )}
    >
      <span className="text-[10px] font-mono uppercase tracking-widest text-vanta-ash">
        {label}
      </span>
      <span className="text-lg font-bold font-mono text-vanta-white tabular-nums">
        {value}
      </span>
    </div>
  );
}
