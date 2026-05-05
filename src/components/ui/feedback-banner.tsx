import { cn } from "@/lib/utils";
import type { HTMLAttributes } from "react";

type FeedbackTone = "neutral" | "success" | "warning" | "error" | "info";

const tones: Record<FeedbackTone, string> = {
  neutral:
    "border-edge/72 bg-raised/58 text-fg-muted shadow-[inset_0_1px_0_rgb(245_245_245/0.045)]",
  success:
    "border-signal-green/32 bg-signal-green/[0.09] text-signal-green shadow-[inset_0_1px_0_rgb(245_245_245/0.04)]",
  warning:
    "border-signal-amber/42 bg-signal-amber/[0.1] text-signal-amber shadow-[inset_0_1px_0_rgb(245_245_245/0.035)]",
  error:
    "border-signal-red/32 bg-signal-red/[0.09] text-signal-red shadow-[inset_0_1px_0_rgb(245_245_245/0.035)]",
  info:
    "border-signal-blue/34 bg-signal-blue/[0.08] text-signal-blue shadow-[inset_0_1px_0_rgb(245_245_245/0.035)]",
};

/**
 * Inline status / validation / alerts — consistent padding, radius, typography.
 */
export function FeedbackBanner({
  tone = "neutral",
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { tone?: FeedbackTone }) {
  return (
    <div
      className={cn(
        "rounded-sm border px-4 py-3 text-sm leading-relaxed",
        tone !== "neutral" && "font-medium",
        tones[tone],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
