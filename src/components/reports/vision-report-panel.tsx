"use client";

/**
 * Performance reports for one stored rep, under Vanta Vision. The report is built on
 * this device from the saved pose samples (re-measured by the named engine version),
 * the athlete's own earlier attempts of the same movement, and the stored review.
 * Coach notes go in only when the viewer ticks the box. Nothing is saved or uploaded.
 */

import { useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { getAthleteReportNameAction } from "@/app/app/report-actions";
import { pickPersonalBest, pickPreviousAttempt, type GhostCandidate } from "@/lib/ghost";
import type { GhostCandidateList } from "@/lib/rep-analysis/ghost-candidates";
import { buildAssessmentReport, buildBeforeAfterReport, type GhostReportInput, type ReviewInput, type StoredAssessment } from "@/lib/reports/build";
import { captureReportFrames, omittedFrames } from "@/lib/reports/frames";
import { REPORT_FORMAT_LABELS, type ReportFormat, type ReportFrameImage, type ReportFrameSlot, type ReportModel } from "@/lib/reports/types";
import type { HudInput, HudMode } from "@/lib/vision/hud";
import type { AngleId } from "@/lib/vision/readings";
import { DEFAULT_LAYERS, type SceneGhostInput } from "@/lib/vision/scene";
import { buildStoredVision, STORED_PROVENANCE, type StoredVision } from "@/lib/vision/stored";
import type { RepVisionFetch } from "@/components/vision/stored-rep-vision";
import { ReportView } from "./report-view";

export interface VisionReportContext {
  /** The authorized display name, when the caller already has it (coach view). Otherwise it's read for the signed-in athlete. */
  athleteName?: string | null;
  movementLabel: string;
  capturedAt: string | null;
  objective?: string | null;
  review: Omit<ReviewInput, "coachNote">;
  /** A stored coach note; printed only when the viewer opts in. */
  coachNote?: string | null;
}

type CandidatesFetch = (repCaptureId: string) => Promise<{ ok: true; list: GhostCandidateList } | { ok: false; reason: string }>;

function videoMeta(url: string): Promise<{ w: number; h: number; durationMs: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.playsInline = true;
    v.onloadedmetadata = () => {
      resolve({ w: v.videoWidth, h: v.videoHeight, durationMs: v.duration * 1000 });
      v.removeAttribute("src");
      v.load();
    };
    v.onerror = () => reject(new Error("unreadable"));
    v.src = url;
  });
}

/** Rebuilds one of the athlete's own stored attempts. Null when it can't be measured here. */
async function loadAttempt(fetchVision: RepVisionFetch, c: GhostCandidate, movementLabel: string): Promise<StoredAssessment | null> {
  const r = await fetchVision(c.repId);
  if (!r.ok || !r.poseFrames?.length) return null;
  try {
    const m = await videoMeta(r.signedUrl);
    const v = buildStoredVision(
      { frames: r.poseFrames, cameraAngle: c.cameraAngle, challengeId: c.challengeId, arenaGame: c.arenaGame, movementId: c.movementId },
      { displayWidth: m.w, displayHeight: m.h, durationMs: m.durationMs, sourceFrameRateHz: null },
    );
    return { repId: c.repId, capturedAt: c.capturedAt, movementLabel, record: v.record, score: v.score };
  } catch {
    return null;
  }
}

const framesOf = (m: ReportModel): ReportFrameSlot[] => m.sections.flatMap((s) => s.blocks).flatMap((b) => (b.kind === "frames" ? b.frames : []));

export function VisionReportPanel({
  repCaptureId,
  url,
  athlete,
  mode,
  hudExtras,
  angleIds,
  ghost,
  ghostReport,
  fetchVision,
  listCandidates,
  context,
  viewer,
}: {
  repCaptureId: string;
  /** The clip's signed URL once Vanta Vision has opened it. */
  url: string | null;
  athlete: StoredVision;
  mode: HudMode;
  hudExtras?: Omit<HudInput, "mode" | "tMs" | "record" | "score" | "deviations">;
  angleIds: readonly AngleId[];
  ghost: SceneGhostInput | null;
  ghostReport: GhostReportInput | null;
  fetchVision: RepVisionFetch;
  listCandidates: CandidatesFetch;
  context: VisionReportContext;
  viewer: "athlete" | "coach";
}) {
  const trials = mode === "athletic-trials" || mode === "vanta-trials";
  const formats: ReportFormat[] = ["athlete_one_page", "coach_breakdown", "before_after", ...(trials ? (["trials_benchmark"] as const) : [])];
  const [format, setFormat] = useState<ReportFormat>(viewer === "coach" ? "coach_breakdown" : trials ? "trials_benchmark" : "athlete_one_page");
  const [withStills, setWithStills] = useState(true);
  const [withNote, setWithNote] = useState(false);
  const [state, setState] = useState<{ kind: "idle" } | { kind: "building"; step: string } | { kind: "error"; message: string } | { kind: "ready"; model: ReportModel; frames: ReportFrameImage[] }>({ kind: "idle" });
  const earlierRef = useRef<{ previous: StoredAssessment | null; best: StoredAssessment | null } | null>(null);
  const nameRef = useRef<string | null>(context.athleteName ?? null);
  const abortRef = useRef<AbortController | null>(null);

  const build = useCallback(async () => {
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      setState({ kind: "building", step: "Reading your saved results…" });
      if (!nameRef.current) {
        const n = await getAthleteReportNameAction();
        nameRef.current = n.ok ? n.name : "Athlete";
      }
      if (!earlierRef.current) {
        const r = await listCandidates(repCaptureId);
        let previous: StoredAssessment | null = null;
        let best: StoredAssessment | null = null;
        if (r.ok) {
          const prev = pickPreviousAttempt(r.list.subject, r.list.candidates);
          const pb = pickPersonalBest(r.list.subject, r.list.candidates);
          if (prev) previous = await loadAttempt(fetchVision, prev, context.movementLabel);
          if (pb && pb.repId !== prev?.repId) best = await loadAttempt(fetchVision, pb, context.movementLabel);
        }
        earlierRef.current = { previous, best };
      }
      if (abort.signal.aborted) return;
      const { previous, best } = earlierRef.current;
      const current: StoredAssessment = { repId: repCaptureId, capturedAt: context.capturedAt, movementLabel: context.movementLabel, record: athlete.record, score: athlete.score };
      const review: ReviewInput = { ...context.review, coachNote: withNote ? context.coachNote ?? null : null };
      const generatedAt = new Date().toISOString();
      const athleteName = nameRef.current ?? "Athlete";
      let model: ReportModel;
      if (format === "before_after") {
        if (!previous) {
          setState({ kind: "error", message: "There's no earlier attempt of this movement from the same camera view that could be measured, so there's nothing to compare before and after." });
          return;
        }
        model = buildBeforeAfterReport({ generatedAt, athleteName, mode, before: previous, after: current, review, sourceNote: STORED_PROVENANCE });
      } else {
        model = buildAssessmentReport({
          format: format as "athlete_one_page" | "coach_breakdown" | "trials_benchmark",
          generatedAt,
          athleteName,
          mode,
          objective: context.objective ?? null,
          current,
          previous,
          earlier: [previous, best].filter((x): x is StoredAssessment => x != null),
          hudExtras,
          ghost: ghostReport,
          review,
          sourceNote: STORED_PROVENANCE,
        });
      }
      const slots = framesOf(model);
      let frames: ReportFrameImage[] = [];
      if (!withStills) frames = omittedFrames(slots);
      else if (slots.length && url) {
        setState({ kind: "building", step: "Capturing stills on this device…" });
        frames = await captureReportFrames({
          src: url,
          scene: { source: athlete.source, record: athlete.record, score: athlete.score, mode, hudExtras, layers: DEFAULT_LAYERS, angleIds, ghost },
          slots,
          signal: abort.signal,
        });
      }
      if (!abort.signal.aborted) setState({ kind: "ready", model, frames });
    } catch (e) {
      if (!abort.signal.aborted) setState({ kind: "error", message: e instanceof Error && e.message ? "The report couldn't be built on this device." : "The report couldn't be built." });
    }
  }, [format, withStills, withNote, listCandidates, fetchVision, repCaptureId, context, athlete, mode, hudExtras, angleIds, ghost, ghostReport, url]);

  return (
    <section aria-label="Performance report" className="space-y-3 rounded-md border border-edge/60 p-3" data-testid="vision-report-panel">
      <p className="label">Performance report</p>
      <div className="flex flex-wrap items-center gap-3 text-sm text-fg-muted">
        <label className="flex items-center gap-1">
          Report
          <select value={format} onChange={(e) => setFormat(e.target.value as ReportFormat)} className="rounded border border-edge bg-raised px-1 py-0.5 text-fg">
            {formats.map((f) => (
              <option key={f} value={f}>
                {f === "athlete_one_page" ? "One-page report" : REPORT_FORMAT_LABELS[f]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={withStills} onChange={(e) => setWithStills(e.target.checked)} />
          Include stills from the clip
        </label>
        {context.coachNote ? (
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={withNote} onChange={(e) => setWithNote(e.target.checked)} />
            Include the coach&apos;s note
          </label>
        ) : null}
        <Button size="sm" variant="secondary" onClick={build} disabled={state.kind === "building"}>
          {state.kind === "building" ? state.step : state.kind === "ready" ? "Build again" : "Build report"}
        </Button>
      </div>
      {!url && withStills ? <p className="text-xs text-fg-subtle">Open the breakdown above first to include stills.</p> : null}
      {state.kind === "error" ? <p className="text-sm text-fg-muted">{state.message}</p> : null}
      {state.kind === "ready" ? <ReportView model={state.model} frames={state.frames} /> : null}
    </section>
  );
}
