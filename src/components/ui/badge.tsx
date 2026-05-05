import { cn } from "@/lib/utils";
import type { HTMLAttributes } from "react";

export type BadgeVariant =
  | "default"
  | "fault"
  | "success"
  | "warning"
  | "info"
  | "coach"
  | "demo"
  | "pending"
  | "low-confidence";

const variantStyles: Record<BadgeVariant, string> = {
  default:
    "border-edge/90 bg-depth/92 text-fg-muted shadow-vanta-inset ring-1 ring-inset ring-white/[0.035]",
  fault:
    "border-signal-red/34 bg-signal-red/[0.09] text-signal-red shadow-[inset_0_1px_0_rgb(245_245_245/0.05)] ring-1 ring-inset ring-white/[0.04]",
  success:
    "border-signal-green/34 bg-signal-green/[0.09] text-signal-green ring-1 ring-inset ring-white/[0.03]",
  warning:
    "border-signal-amber/36 bg-signal-amber/[0.09] text-signal-amber ring-1 ring-inset ring-white/[0.03]",
  info:
    "border-signal-blue/34 bg-signal-blue/[0.09] text-signal-blue ring-1 ring-inset ring-white/[0.03]",
  coach:
    "border-signal-blue/38 bg-signal-blue/[0.1] text-signal-blue ring-1 ring-inset ring-white/[0.035]",
  demo:
    "border-signal-amber/44 bg-signal-amber/[0.14] text-signal-amber ring-1 ring-inset ring-white/[0.05]",
  pending:
    "border-edge/85 bg-raised text-fg-muted shadow-vanta-inset ring-1 ring-inset ring-white/[0.03]",
  "low-confidence":
    "border-signal-red/44 bg-signal-red/[0.11] text-signal-red ring-1 ring-inset ring-white/[0.04]",
};

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

/**
 * Badge — compact semantic label.
 * Monospace, uppercase, high-contrast, no rounded corners.
 */
export function Badge({
  variant = "default",
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center",
        "px-2 py-0.5",
        "text-[11px] leading-tight font-mono uppercase tracking-[0.12em]",
        "border rounded-sm",
        variantStyles[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/** Pre-built confidence badge — picks variant automatically */
export function ConfidenceBadge({
  confidence,
}: {
  confidence: "high" | "medium" | "low" | "unknown";
}) {
  if (confidence === "unknown") {
    return <Badge variant="pending">Confidence unavailable</Badge>;
  }
  const map: Record<"high" | "medium" | "low", BadgeVariant> = {
    high: "success",
    medium: "warning",
    low: "low-confidence",
  };
  const label: Record<"high" | "medium" | "low", string> = {
    high: "High confidence",
    medium: "Medium confidence",
    low: "Low confidence",
  };
  return <Badge variant={map[confidence]}>{label[confidence]}</Badge>;
}
