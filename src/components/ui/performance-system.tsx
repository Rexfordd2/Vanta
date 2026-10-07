import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type VantaSignalTone =
  | "neutral"
  | "info"
  | "verified"
  | "stable"
  | "positive"
  | "warning"
  | "critical";

const toneStyles: Record<VantaSignalTone, string> = {
  neutral: "border-edge/90 bg-depth/70 text-fg-muted",
  info: "border-signal-blue/35 bg-signal-blue/10 text-signal-blue",
  verified: "border-signal-verified/35 bg-signal-verified/10 text-signal-verified",
  stable: "border-signal-stable/35 bg-signal-stable/10 text-signal-stable",
  positive: "border-signal-green/35 bg-signal-green/10 text-signal-green",
  warning: "border-signal-amber/35 bg-signal-amber/10 text-signal-amber",
  critical: "border-signal-red/40 bg-signal-red/10 text-signal-red",
};

export function SignalState({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: VantaSignalTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-h-6 max-w-full items-center rounded-sm border px-2 py-1 text-center font-mono text-[10px] font-medium uppercase leading-tight tracking-[0.14em]",
        toneStyles[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

type InstrumentPanelTone = "neutral" | "command" | "info" | "success";

const panelToneStyles: Record<InstrumentPanelTone, string> = {
  neutral: "border-edge/90 bg-raised",
  command:
    "border-edge-strong/90 bg-[linear-gradient(145deg,var(--vanta-depth),var(--vanta-raised)_60%,rgb(230_57_70_/_0.035))]",
  info:
    "border-signal-blue/25 bg-[linear-gradient(145deg,var(--vanta-depth),var(--vanta-raised)_62%,rgb(69_123_157_/_0.04))]",
  success:
    "border-signal-green/25 bg-[linear-gradient(145deg,var(--vanta-depth),var(--vanta-raised)_62%,rgb(42_157_143_/_0.04))]",
};

export function InstrumentPanel({
  eyebrow,
  title,
  description,
  status,
  tone = "neutral",
  children,
  className,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  eyebrow?: string;
  title?: string;
  description?: string;
  status?: ReactNode;
  tone?: InstrumentPanelTone;
}) {
  return (
    <section
      {...props}
      className={cn(
        "relative overflow-hidden rounded-sm border shadow-vanta-sm ring-1 ring-inset ring-white/[0.045]",
        panelToneStyles[tone],
        className
      )}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent"
        aria-hidden
      />
      {(eyebrow || title || description || status) ? (
        <div className="border-b border-edge/55 px-4 py-4 sm:px-5">
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:justify-between sm:gap-4">
            <div className="min-w-0 w-full">
              {eyebrow ? <p className="label mb-1">{eyebrow}</p> : null}
              {title ? <h2 className="text-lg font-semibold leading-tight text-fg">{title}</h2> : null}
              {description ? (
                <p className="mt-1.5 text-sm leading-relaxed text-fg-subtle">{description}</p>
              ) : null}
            </div>
            {status ? <div className="max-w-full sm:shrink-0">{status}</div> : null}
          </div>
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function MetricReadout({
  label,
  value,
  detail,
  emphasis = false,
  className,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  emphasis?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-sm border border-edge/55 bg-depth/45 px-3 py-3 shadow-vanta-inset",
        emphasis && "border-edge-strong/80 bg-depth/80",
        className
      )}
    >
      <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-fg-subtle">{label}</p>
      <div className="mt-1 break-words font-mono text-xl font-semibold tabular-nums text-fg">{value}</div>
      {detail ? <div className="mt-1 text-[11px] leading-snug text-fg-subtle">{detail}</div> : null}
    </div>
  );
}

export type EvidenceRailState =
  | "complete"
  | "active"
  | "review"
  | "pending"
  | "gated";

const evidenceDotStyles: Record<EvidenceRailState, string> = {
  complete: "border-signal-verified bg-signal-verified shadow-[0_0_12px_rgb(92_158_207_/_0.22)]",
  active: "border-signal-blue bg-signal-blue shadow-[0_0_12px_rgb(69_123_157_/_0.22)]",
  review: "border-signal-amber bg-signal-amber shadow-[0_0_12px_rgb(244_162_97_/_0.18)]",
  pending: "border-edge-strong bg-depth",
  gated: "border-edge-strong bg-canvas",
};

const evidenceLabelStyles: Record<EvidenceRailState, string> = {
  complete: "text-fg",
  active: "text-signal-blue",
  review: "text-signal-amber",
  pending: "text-fg-muted",
  gated: "text-fg-subtle",
};

export function EvidenceRail({
  steps,
  className,
}: {
  steps: Array<{
    label: string;
    state: EvidenceRailState;
    detail?: string;
  }>;
  className?: string;
}) {
  return (
    <ol className={cn("space-y-0", className)}>
      {steps.map((step, index) => (
        <li key={`${step.label}-${index}`} className="relative flex gap-3 pb-4 last:pb-0">
          {index < steps.length - 1 ? (
            <span
              className="absolute left-[5px] top-3 h-[calc(100%-0.25rem)] w-px bg-edge/70"
              aria-hidden
            />
          ) : null}
          <span
            className={cn(
              "relative mt-1.5 size-[11px] shrink-0 rounded-full border",
              evidenceDotStyles[step.state]
            )}
            aria-hidden
          />
          <div className="min-w-0">
            <p
              className={cn(
                "font-mono text-[10px] font-medium uppercase tracking-[0.13em]",
                evidenceLabelStyles[step.state]
              )}
            >
              {step.label}
            </p>
            {step.detail ? (
              <p className="mt-1 text-xs leading-relaxed text-fg-subtle">{step.detail}</p>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function PrimaryReadout({
  value,
  label,
  support,
  status,
}: {
  value: ReactNode;
  label: string;
  support?: ReactNode;
  status?: ReactNode;
}) {
  return (
    <div className="relative overflow-hidden rounded-sm border border-edge-strong/80 bg-depth px-4 py-5 shadow-vanta-md">
      <div
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,transparent_0%,rgb(245_245_245_/_0.025)_50%,transparent_100%)]"
        aria-hidden
      />
      <div className="relative">
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-fg-subtle">{label}</p>
          {status ? <div className="max-w-full sm:shrink-0">{status}</div> : null}
        </div>
        <div className="mt-2 font-mono text-5xl font-semibold leading-none tracking-[-0.05em] tabular-nums text-fg">
          {value}
        </div>
        {support ? <div className="mt-3 text-sm text-fg-muted">{support}</div> : null}
      </div>
    </div>
  );
}
