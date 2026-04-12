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
    "bg-vanta-steel/50 text-vanta-ash border-vanta-iron/50",
  fault:
    "bg-signal-red/10 text-signal-red border-signal-red/30",
  success:
    "bg-signal-green/10 text-signal-green border-signal-green/30",
  warning:
    "bg-signal-amber/10 text-signal-amber border-signal-amber/30",
  info:
    "bg-signal-blue/10 text-signal-blue border-signal-blue/30",
  coach:
    "bg-signal-blue/10 text-signal-blue border-signal-blue/30",
  demo:
    "bg-signal-amber/20 text-signal-amber border-signal-amber/40",
  pending:
    "bg-vanta-charcoal text-vanta-smoke border-vanta-steel",
  "low-confidence":
    "bg-signal-red/10 text-signal-red border-signal-red/40",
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
        "px-1.5 py-0.5",
        "text-[10px] font-mono uppercase tracking-widest",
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
    high: "High Confidence",
    medium: "Medium confidence",
    low: "Low confidence",
  };
  return <Badge variant={map[confidence]}>{label[confidence]}</Badge>;
}
