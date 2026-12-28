"use client";

import { useEffect, useState } from "react";
import {
  MOVEMENT_DIAGNOSTICS_LATENCY_NOTE,
  getMovementRuntimeCounts,
  type MovementDiagnosticsSnapshot,
} from "@/lib/capture/movement-diagnostics";

/**
 * Movement diagnostics are for builders, never for players. They show only in
 * a local dev build or a preview deployment, and only when the page address
 * has ?movementDiagnostics=1. Everything stays in this browser tab: nothing is
 * sent anywhere and no body points are kept.
 */
export function isMovementDiagnosticsAllowed(): boolean {
  if (!(process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_VERCEL_ENV === "preview")) return false;
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("movementDiagnostics") === "1";
  } catch {
    return false;
  }
}

function fmt(value: number, digits = 0): string {
  return Number.isFinite(value) ? value.toFixed(digits) : "-";
}

export function MovementDiagnosticsPanel({
  read,
  active,
}: {
  read: () => MovementDiagnosticsSnapshot;
  active: boolean;
}) {
  const [allowed, setAllowed] = useState(false);
  const [snap, setSnap] = useState<MovementDiagnosticsSnapshot | null>(null);

  useEffect(() => {
    setAllowed(isMovementDiagnosticsAllowed());
  }, []);

  useEffect(() => {
    if (!allowed || !active) return;
    // Once a second, not per frame, so the panel itself doesn't slow the game.
    const id = setInterval(() => setSnap(read()), 1000);
    return () => clearInterval(id);
  }, [allowed, active, read]);

  if (!allowed) return null;
  const counts = getMovementRuntimeCounts();
  const rows: Array<[string, string]> = snap
    ? [
        ["Camera frames/s", fmt(snap.cameraFps, 1)],
        ["Tracker runs/s", fmt(snap.inferenceFps, 1)],
        ["Tracker ms (mean / p95)", `${fmt(snap.inferenceMeanMs, 1)} / ${fmt(snap.inferenceP95Ms, 1)}`],
        ["Read every (ms)", fmt(snap.detectIntervalMs)],
        [
          "Skipped (stale / hidden / not ready / error)",
          `${snap.skippedFrames.stale} / ${snap.skippedFrames.hidden} / ${snap.skippedFrames.notReady} / ${snap.skippedFrames.error}`,
        ],
        ["Tracking loops / camera tracks", `${counts.trackingLoops} / ${counts.cameraTracks}`],
        ["Calibration failures", String(snap.calibrationFailures)],
        ["Tracking confidence (mean)", fmt(snap.meanTrackingConfidence, 2)],
        [
          "Browser processing ms (mean / p95)",
          `${fmt(snap.processingLatencyMeanMs, 1)} / ${fmt(snap.processingLatencyP95Ms, 1)}`,
        ],
        ["Moves / duplicates held back", `${snap.eventsEmitted} / ${snap.duplicateEvents}`],
        ["Time out of frame (s)", fmt(snap.outOfFrameMs / 1000, 1)],
      ]
    : [["Tracking loops / camera tracks", `${counts.trackingLoops} / ${counts.cameraTracks}`]];

  return (
    <div
      data-testid="movement-diagnostics"
      style={{
        fontFamily: "ui-monospace, monospace",
        fontSize: 11,
        lineHeight: 1.4,
        padding: 8,
        border: "1px dashed currentColor",
        opacity: 0.85,
      }}
    >
      <p style={{ fontWeight: 700, marginBottom: 4 }}>Movement diagnostics (preview only, stays on this device)</p>
      {rows.map(([label, value]) => (
        <p key={label}>
          {label}: {value}
        </p>
      ))}
      <p style={{ marginTop: 4, opacity: 0.75 }}>{MOVEMENT_DIAGNOSTICS_LATENCY_NOTE}</p>
    </div>
  );
}
