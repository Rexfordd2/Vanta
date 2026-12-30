"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, focusRingClass } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { extractClientPoseFromVideoFile } from "@/lib/capture/extract-client-pose-frames";
import { REP_ANALYSIS_LOOP_TIMEOUT_MS, REP_ANALYSIS_SAMPLE_HZ } from "@/lib/capture/pose-stage-budgets";
import { buildRepAnalysis, type RepAnalysis } from "@/lib/rep-analysis/rep-analysis";
import { getRepAnalysisAvailability } from "@/lib/rep-analysis/rep-analysis-exercises";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { ACTIVE_MOVEMENTS } from "@/types/movements";
import type { MovementId } from "@/types/movements";
import type { AnalysisCameraAngle } from "@/types/analysis";
import { RepAnalysisView } from "@/components/rep-analysis/rep-analysis-view";
import { cameraLabel } from "@/components/rep-analysis/rep-analysis-panel";

const ANGLES: AnalysisCameraAngle[] = ["side", "front", "front_45", "rear_45", "rear"];

function pill(active: boolean) {
  return cn(
    focusRingClass,
    "min-h-[2.5rem] rounded-sm border px-3 py-2 text-xs font-mono uppercase tracking-[0.12em]",
    active ? "border-signal-red bg-signal-red/10 text-fg" : "border-edge bg-depth text-fg-subtle"
  );
}

type Stage =
  | { kind: "idle" }
  | { kind: "reading" }
  | { kind: "failed"; message: string }
  | {
      kind: "ready";
      movementId: MovementId;
      cameraAngle: AnalysisCameraAngle;
      frames: LandmarkFrame[];
      url: string;
      size: { width: number; height: number } | null;
      durationMs: number;
    };

export function parseHeightCm(unit: "cm" | "ftin", cm: string, ft: string, inch: string): number | null {
  if (unit === "cm") {
    const v = Number(cm);
    return Number.isFinite(v) && v >= 100 && v <= 250 ? Math.round(v * 10) / 10 : null;
  }
  const f = Number(ft || 0);
  const i = Number(inch || 0);
  if (!Number.isFinite(f) || !Number.isFinite(i) || f < 0 || i < 0 || i >= 12) return null;
  const total = (f * 12 + i) * 2.54;
  return total >= 100 && total <= 250 ? Math.round(total * 10) / 10 : null;
}

/**
 * Rep Analysis entry: pick the exercise, view and height, then a clip. The
 * clip is read on this device with the existing pose extractor and never
 * uploaded or saved.
 */
export function RepAnalysisScreen({
  savedHeightCm,
  experimentalAllowed,
}: {
  savedHeightCm: number | null;
  experimentalAllowed: boolean;
}) {
  const [movementId, setMovementId] = useState<MovementId>("basic-jump-takeoff");
  const [cameraAngle, setCameraAngle] = useState<AnalysisCameraAngle>("side");
  const [unit, setUnit] = useState<"cm" | "ftin">("cm");
  const [cm, setCm] = useState(savedHeightCm ? String(savedHeightCm) : "");
  const [ft, setFt] = useState("");
  const [inch, setInch] = useState("");
  const [stage, setStage] = useState<Stage>({ kind: "idle" });

  const availability = useMemo(
    () => getRepAnalysisAvailability({ movementId, cameraAngle, experimentalAllowed }),
    [movementId, cameraAngle, experimentalAllowed]
  );
  const heightCm = parseHeightCm(unit, cm, ft, inch);
  const readyUrl = stage.kind === "ready" ? stage.url : null;
  // Height can be changed after the clip is read; the analysis follows it.
  const analysis: RepAnalysis | null = useMemo(
    () =>
      stage.kind === "ready"
        ? buildRepAnalysis({
            movementId: stage.movementId,
            cameraAngle: stage.cameraAngle,
            experimentalAllowed,
            frames: stage.frames,
            videoSize: stage.size,
            heightCm,
          })
        : null,
    [stage, experimentalAllowed, heightCm]
  );

  useEffect(() => {
    return () => {
      if (readyUrl) URL.revokeObjectURL(readyUrl);
    };
  }, [readyUrl]);

  const onFile = async (file: File | null) => {
    if (!file || !availability.available) return;
    setStage({ kind: "reading" });
    const result = await extractClientPoseFromVideoFile(file, {
      movementId,
      cameraAngle,
      denseSampleHz: REP_ANALYSIS_SAMPLE_HZ,
      timeoutMs: REP_ANALYSIS_LOOP_TIMEOUT_MS,
    });
    if (!result.ok || result.frames.length === 0) {
      setStage({
        kind: "failed",
        message: "The body couldn't be tracked in this clip. Try one with the whole body in view and steady light.",
      });
      return;
    }
    const size = result.videoWidth > 0 && result.videoHeight > 0 ? { width: result.videoWidth, height: result.videoHeight } : null;
    setStage({ kind: "ready", movementId, cameraAngle, frames: result.frames, url: URL.createObjectURL(file), size, durationMs: result.durationMs });
  };

  if (stage.kind === "ready" && analysis) {
    const exerciseName = ACTIVE_MOVEMENTS.find((m) => m.id === stage.movementId)?.name ?? stage.movementId;
    return (
      <div className="space-y-3" data-testid="rep-analysis-screen">
        <div data-testid="rep-analysis-summary" className="flex items-center justify-between gap-3 rounded-md border border-edge bg-depth px-3 py-2">
          <p className="min-w-0 truncate text-xs text-fg-muted">
            <span className="font-semibold text-fg">{exerciseName}</span> · {cameraLabel(stage.cameraAngle)}
            {heightCm ? ` · ${heightCm} cm` : " · no height"}
          </p>
          <Button size="sm" variant="secondary" onClick={() => setStage({ kind: "idle" })}>
            New clip
          </Button>
        </div>
        <RepAnalysisView analysis={analysis} frames={stage.frames} videoUrl={stage.url} videoSize={stage.size} durationMs={stage.durationMs} />
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="rep-analysis-screen">
      <div className="space-y-3">
        <div role="group" aria-labelledby="ra-exercise">
          <p id="ra-exercise" className="label mb-2">
            Exercise
          </p>
          <div className="flex flex-wrap gap-2">
            {ACTIVE_MOVEMENTS.map((m) => {
              const a = getRepAnalysisAvailability({ movementId: m.id, cameraAngle, experimentalAllowed });
              return (
                <button key={m.id} type="button" aria-pressed={movementId === m.id} onClick={() => setMovementId(m.id)} className={pill(movementId === m.id)}>
                  {m.name}
                  {!a.available && a.reason !== "camera_angle" ? " (unavailable)" : ""}
                </button>
              );
            })}
          </div>
        </div>
        <div role="group" aria-labelledby="ra-view">
          <p id="ra-view" className="label mb-2">
            Camera view
          </p>
          <div className="flex flex-wrap gap-2">
            {ANGLES.map((angle) => (
              <button key={angle} type="button" aria-pressed={cameraAngle === angle} onClick={() => setCameraAngle(angle)} className={pill(cameraAngle === angle)}>
                {cameraLabel(angle)}
              </button>
            ))}
          </div>
        </div>
        <div role="group" aria-labelledby="ra-height">
          <p id="ra-height" className="label mb-2">
            Your height (for centimetres)
          </p>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <button type="button" className={pill(unit === "cm")} aria-pressed={unit === "cm"} onClick={() => setUnit("cm")}>
              cm
            </button>
            <button type="button" className={pill(unit === "ftin")} aria-pressed={unit === "ftin"} onClick={() => setUnit("ftin")}>
              ft in
            </button>
            {unit === "cm" ? (
              <input aria-label="Height in centimetres" inputMode="decimal" value={cm} onChange={(e) => setCm(e.target.value)} className="w-24 rounded-sm border border-edge bg-depth px-2 py-1 text-base" />
            ) : (
              <>
                <input aria-label="Feet" inputMode="numeric" value={ft} onChange={(e) => setFt(e.target.value)} className="w-14 rounded-sm border border-edge bg-depth px-2 py-1 text-base" />
                <input aria-label="Inches" inputMode="numeric" value={inch} onChange={(e) => setInch(e.target.value)} className="w-14 rounded-sm border border-edge bg-depth px-2 py-1 text-base" />
              </>
            )}
            <span className="text-xs text-fg-subtle">{heightCm ? `${heightCm} cm` : "Optional. Without it, distances show as a share of height."}</span>
          </div>
        </div>
      </div>

      {availability.available ? (
        <label
          className={cn(
            focusRingClass,
            "flex min-h-[3.5rem] cursor-pointer flex-col items-center justify-center rounded-md border border-dashed border-edge-strong bg-depth px-4 py-3 text-center active:scale-[0.99]",
            stage.kind === "reading" && "pointer-events-none opacity-60"
          )}
        >
          <span className="text-sm font-semibold text-fg">{stage.kind === "reading" ? "Reading the clip…" : "Choose a clip"}</span>
          <span className="mt-0.5 block text-xs text-fg-subtle">Read on this device. The clip is not uploaded or saved.</span>
          <input
            type="file"
            accept="video/*"
            aria-label="Choose a clip"
            disabled={stage.kind === "reading"}
            onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
            className="sr-only"
          />
        </label>
      ) : (
        <p data-testid="rep-analysis-unavailable" className="rounded-sm border border-edge bg-depth px-3 py-2 text-sm text-fg-muted">
          {availability.message}
        </p>
      )}

      {stage.kind === "reading" ? <p className="text-sm text-fg-muted">Reading the clip on this device…</p> : null}
      {stage.kind === "failed" ? (
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">{stage.message}</p>
          <Button size="sm" variant="secondary" onClick={() => setStage({ kind: "idle" })}>
            Try another clip
          </Button>
        </div>
      ) : null}
    </div>
  );
}
