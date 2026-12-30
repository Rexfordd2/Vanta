"use client";

import { useEffect, useRef, useState } from "react";
import {
  MOVEMENT_DIAGNOSTICS_LATENCY_NOTE,
  createDiagnosticsSessionLog,
  formatMovementDiagnosticsReport,
  getMovementRuntimeCounts,
  readDiagnosticsDeviceInfo,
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
  feature = "Movement game",
}: {
  read: () => MovementDiagnosticsSnapshot;
  active: boolean;
  /** Names the game in the copied report. */
  feature?: string;
}) {
  const [allowed, setAllowed] = useState(false);
  const [snap, setSnap] = useState<MovementDiagnosticsSnapshot | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "select">("idle");
  const log = useRef(createDiagnosticsSessionLog());

  useEffect(() => {
    setAllowed(isMovementDiagnosticsAllowed());
  }, []);

  useEffect(() => {
    if (!allowed || !active) return;
    // A new camera session starts a new report.
    log.current.reset();
    // Once a second, not per frame, so the panel itself doesn't slow the game.
    const id = setInterval(() => {
      const next = read();
      log.current.add(next);
      setSnap(next);
    }, 1000);
    return () => clearInterval(id);
  }, [allowed, active, read]);

  const copyReport = async () => {
    const text = formatMovementDiagnosticsReport({
      app: "Vanta",
      feature,
      generatedAt: new Date(),
      device: readDiagnosticsDeviceInfo(),
      summary: log.current.summary(),
    });
    setReport(text);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("no clipboard");
      await navigator.clipboard.writeText(text);
      setCopyState("copied");
    } catch {
      setCopyState("select");
    }
  };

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
      <button
        type="button"
        onClick={() => void copyReport()}
        style={{ marginTop: 6, padding: "4px 8px", border: "1px solid currentColor", borderRadius: 6 }}
      >
        Copy report
      </button>
      {copyState === "copied" && <p role="status">Report copied. Paste it into your message.</p>}
      {copyState === "select" && <p role="status">Copying isn&apos;t allowed here. Select the text below and copy it.</p>}
      {report !== null && (
        <textarea
          readOnly
          aria-label="Diagnostics report"
          value={report}
          rows={8}
          style={{ marginTop: 4, width: "100%", fontSize: 10, background: "transparent", color: "inherit" }}
        />
      )}
    </div>
  );
}
