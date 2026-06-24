"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  CaptureMetronomeSoundMode,
  CaptureMetronomeSoundStatus,
} from "@/lib/capture/capture-metronome";
import { compactSoundStatusLabel } from "@/components/athlete/capture-sound-settings-sheet";

export interface FullScreenCaptureViewerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  cameraAngleLabel: string;
  captureTag?: string | null;
  soundStatus?: CaptureMetronomeSoundStatus;
  soundMode?: CaptureMetronomeSoundMode;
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
  captureTag,
  soundStatus = "tap_to_enable",
  soundMode = "beep",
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

  const soundLabel = compactSoundStatusLabel(soundMode, soundStatus);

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

      {captureTag ? (
        <div
          className="absolute inset-x-0 top-[calc(max(3.5rem,env(safe-area-inset-top))+2.75rem)] z-20 flex justify-center px-4"
          data-testid="vanta-capture-tag"
        >
          <span className="max-w-full truncate rounded-full border border-white/15 bg-black/55 px-2.5 py-1 font-mono text-[10px] text-white/80 backdrop-blur-sm">
            {captureTag}
          </span>
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
