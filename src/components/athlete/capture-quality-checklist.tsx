"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  CaptureReadinessSnapshot,
  ReadinessIndicator,
  ReadinessStatus,
} from "@/lib/capture/capture-readiness";

const STATUS_ICON: Record<ReadinessStatus, string> = {
  good: "✓",
  warning: "!",
  bad: "✕",
  checking: "…",
};

const STATUS_ROW: Record<ReadinessStatus, string> = {
  good: "text-signal-green",
  warning: "text-signal-amber",
  bad: "text-signal-red",
  checking: "text-white/50",
};

export interface CaptureQualityChecklistProps {
  open: boolean;
  onClose: () => void;
  snapshot: CaptureReadinessSnapshot | null;
  captureQualityScore?: number | null;
  qualityBandLabel?: string | null;
  warnings?: string[];
  /** Side drawer on desktop, bottom sheet on mobile. */
  variant?: "sheet" | "drawer";
}

function ChecklistRow({ indicator }: { indicator: ReadinessIndicator }) {
  const fix = indicator.helperText ?? (indicator.status === "good" ? "Looks good." : "Adjust setup.");
  return (
    <tr className="border-b border-white/10 last:border-0" data-testid={`quality-row-${indicator.id}`}>
      <td className="py-2 pr-2 align-top">
        <span
          className={cn(
            "inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold",
            STATUS_ROW[indicator.status]
          )}
          aria-hidden
        >
          {STATUS_ICON[indicator.status]}
        </span>
      </td>
      <td className="py-2 pr-2 align-top text-xs font-medium text-white">{indicator.label}</td>
      <td className="py-2 align-top text-[11px] text-white/60">{fix}</td>
    </tr>
  );
}

/**
 * Retractable "Good Quality Take" checklist panel for fullscreen capture.
 */
export function CaptureQualityChecklist({
  open,
  onClose,
  snapshot,
  captureQualityScore,
  qualityBandLabel,
  warnings = [],
  variant = "sheet",
}: CaptureQualityChecklistProps) {
  if (!open) return null;

  const indicators = snapshot?.indicators ?? [];
  const isDrawer = variant === "drawer";

  return (
    <>
      <button
        type="button"
        className="absolute inset-0 z-40 bg-black/40"
        aria-label="Close quality checklist"
        onClick={onClose}
      />
      <div
        className={cn(
          "absolute z-50 flex flex-col gap-3 border border-white/10 bg-black/92 backdrop-blur-md",
          isDrawer
            ? "inset-y-0 right-0 w-[min(100%,20rem)] border-l px-4 py-4 pt-[max(1rem,env(safe-area-inset-top))]"
            : "inset-x-0 bottom-0 max-h-[55dvh] rounded-t-xl px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
        )}
        role="dialog"
        aria-label="Good Quality Take"
        data-testid="capture-quality-checklist"
      >
        {!isDrawer ? (
          <div className="mx-auto h-1 w-10 rounded-full bg-white/30" aria-hidden />
        ) : null}
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.12em] text-white/60">
              Setup Checklist
            </p>
            <p className="text-sm font-semibold text-white">Good Quality Take</p>
            <p className="mt-0.5 text-[10px] text-white/50">
              Joint map detects pose · updates live
            </p>
            {captureQualityScore != null ? (
              <p
                className="mt-2 font-mono text-xs text-white"
                data-testid="capture-quality-score"
              >
                Capture quality: {captureQualityScore}/100
                {qualityBandLabel ? ` · ${qualityBandLabel}` : ""}
              </p>
            ) : null}
          </div>
          <Button type="button" variant="ghost" size="sm" className="text-white" onClick={onClose}>
            Done
          </Button>
        </div>
        {warnings.length > 0 ? (
          <ul className="space-y-1 text-[11px] text-signal-amber">
            {warnings.slice(0, 4).map((warning) => (
              <li key={warning}>• {warning}</li>
            ))}
          </ul>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <table className="w-full border-collapse">
            <tbody>
              {indicators.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-4 text-xs text-white/50">
                    Sampling camera…
                  </td>
                </tr>
              ) : (
                indicators.map((indicator) => (
                  <ChecklistRow key={indicator.id} indicator={indicator} />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

/** Compact badge when major checklist items are bad during recording. */
export function CaptureQualityWarningBadge({
  snapshot,
}: {
  snapshot: CaptureReadinessSnapshot | null;
}) {
  if (!snapshot) return null;
  const majorBad = snapshot.indicators.some(
    (i) =>
      i.status === "bad" &&
      ["full_body", "shoulders_hips", "lighting", "stable", "distance"].includes(i.id)
  );
  if (!majorBad) return null;

  return (
    <div
      className="pointer-events-none rounded-full border border-signal-amber/50 bg-signal-amber/15 px-2.5 py-1 text-[10px] font-medium text-signal-amber backdrop-blur-sm"
      data-testid="capture-quality-warning-badge"
    >
      Setup quality low
    </div>
  );
}

export function hasMajorQualityIssues(snapshot: CaptureReadinessSnapshot | null): boolean {
  if (!snapshot) return false;
  return snapshot.indicators.some(
    (i) =>
      i.status === "bad" &&
      ["full_body", "shoulders_hips", "lighting", "stable", "distance"].includes(i.id)
  );
}
