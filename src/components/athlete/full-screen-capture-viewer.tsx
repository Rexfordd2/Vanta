"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CaptureMetronomeSoundStatus } from "@/lib/capture/capture-metronome";
import { soundStatusLabel } from "@/components/athlete/capture-rhythm-panel";
import type { CaptureMetronomeSoundMode } from "@/lib/capture/capture-metronome";

function soundModeForLabel(status: CaptureMetronomeSoundStatus): CaptureMetronomeSoundMode {
  if (status === "off") return "light";
  return "beep";
}

export interface FullScreenCaptureViewerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  cameraAngleLabel: string;
  soundStatus?: CaptureMetronomeSoundStatus;
  children: React.ReactNode;
}

/**
 * Immersive full-viewport shell for live capture on mobile and desktop.
 */
export function FullScreenCaptureViewer({
  open,
  onClose,
  title,
  subtitle,
  cameraAngleLabel,
  soundStatus = "tap_to_enable",
  children,
}: FullScreenCaptureViewerProps) {
  useEffect(() => {
    if (!open || typeof document === "undefined") return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const soundLabel = soundStatusLabel(soundModeForLabel(soundStatus), soundStatus);

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-black"
      style={{ height: "100dvh" }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <header
        className={cn(
          "absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 px-4",
          "bg-gradient-to-b from-black/80 to-transparent",
          "pt-[max(0.75rem,env(safe-area-inset-top))] pb-3"
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-white hover:bg-white/10"
          onClick={onClose}
          aria-label="Close capture"
        >
          Close
        </Button>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-sm font-semibold text-white">{title}</p>
          {subtitle ? (
            <p className="truncate text-xs text-white/70">{subtitle}</p>
          ) : null}
        </div>
        <div className="flex flex-col items-end text-right">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-white/60">
            {cameraAngleLabel}
          </p>
          <p className="max-w-[7rem] truncate text-[10px] text-white/80" aria-live="polite">
            {soundLabel}
          </p>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
