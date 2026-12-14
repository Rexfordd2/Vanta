"use client";

/**
 * Vanta V2 Phase 7, behind the V2 flag: the correction loop for one stored attempt.
 * What to fix, where it happened, a cue and a drill, then whether the retry changed it
 * beyond measurement uncertainty, and what to do next. Everything is computed on this
 * device from saved pose samples; nothing is stored. A coach's target and decision here
 * are for this session only.
 */

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { pickPreviousAttempt } from "@/lib/ghost";
import type { GhostCandidateList } from "@/lib/rep-analysis/ghost-candidates";
import { fmtValue, type StoredAssessment } from "@/lib/reports/build";
import { planCorrection, progressionModeFor, runCorrectionLoop, type NextAction, type CorrectionVerdict } from "@/lib/progression";
import type { HudMode } from "@/lib/vision/hud";
import type { StoredVision } from "@/lib/vision/stored";
import type { RepVisionFetch } from "@/components/vision/stored-rep-vision";
import { loadStoredAttempt } from "@/components/vision/load-stored-attempt";
import { formatMediaTime } from "@/components/vision/vision-timeline";

type CandidatesFetch = (repCaptureId: string) => Promise<{ ok: true; list: GhostCandidateList } | { ok: false; reason: string }>;

const OUTCOME_TEXT: Record<CorrectionVerdict["outcome"], string> = {
  achieved: "Correction made",
  held: "Still on target",
  improved: "Closer, not there yet",
  within_uncertainty: "No measurable change",
  regressed: "Moved away from the target",
  not_comparable: "Can't be compared",
  not_measured: "Not measured on both attempts",
};

const ACTION_TEXT: Record<NextAction, string> = {
  retry: "Retry",
  review: "Coach review",
  progress: "Progress",
  rest: "Rest",
  recapture: "Film it again",
};

export interface CorrectionLoopCardProps {
  repCaptureId: string;
  athlete: StoredVision;
  movementLabel: string;
  capturedAt: string | null;
  mode: HudMode;
  viewer: "athlete" | "coach";
  rhythm?: boolean;
  tempoBpm?: number | null;
  fetchVision: RepVisionFetch;
  listCandidates: CandidatesFetch;
  onSeek?: (tMs: number) => void;
  /** Opens Vanta Ghost on the correction illustration, when the screen offers it. */
  onShowCorrectionGhost?: () => void;
  /** Injected in tests. */
  loadAttempt?: typeof loadStoredAttempt;
}

export function CorrectionLoopCard({ repCaptureId, athlete, movementLabel, capturedAt, mode, viewer, rhythm, tempoBpm, fetchVision, listCandidates, onSeek, onShowCorrectionGhost, loadAttempt = loadStoredAttempt }: CorrectionLoopCardProps) {
  const [previous, setPrevious] = useState<{ kind: "loading" } | { kind: "none"; why: string } | { kind: "ready"; attempt: StoredAssessment }>({ kind: "loading" });
  const [target, setTarget] = useState<string>("");
  const [override, setOverride] = useState<NextAction | "">("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await listCandidates(repCaptureId);
      if (cancelled) return;
      if (!r.ok) return setPrevious({ kind: "none", why: "Your earlier attempts couldn't be listed." });
      const c = pickPreviousAttempt(r.list.subject, r.list.candidates);
      if (!c) return setPrevious({ kind: "none", why: "No earlier attempt of this movement from the same camera view." });
      const a = await loadAttempt(fetchVision, c, movementLabel);
      if (cancelled) return;
      setPrevious(a ? { kind: "ready", attempt: a } : { kind: "none", why: "The earlier attempt couldn't be measured from its saved samples." });
    })();
    return () => {
      cancelled = true;
    };
  }, [repCaptureId, listCandidates, fetchVision, movementLabel, loadAttempt]);

  const current = useMemo(() => ({ repId: repCaptureId, capturedAt, record: athlete.record, score: athlete.score }), [repCaptureId, capturedAt, athlete]);
  const loop = useMemo(() => {
    const plan = planCorrection(current, target ? { assignedCriterionId: target } : {});
    return runCorrectionLoop({
      mode: progressionModeFor({ hudMode: mode, viewer, rhythm }),
      current,
      previous: previous.kind === "ready" ? previous.attempt : null,
      plan,
      tempoBpm,
      coachOverride: viewer === "coach" && override ? { action: override } : null,
    });
  }, [current, target, mode, viewer, rhythm, previous, tempoBpm, override]);

  if (!athlete.score) return null;
  const plan = "criterionId" in loop.plan ? loop.plan : null;
  const v = loop.verdict;
  const r = loop.recommendation;

  return (
    <section aria-label="Correction and retry" className="space-y-3 rounded-md border border-edge/60 p-3" data-testid="correction-loop">
      <div className="flex items-center justify-between gap-2">
        <p className="label">Correction and retry</p>
        <span className="rounded border border-edge px-2 py-0.5 text-xs" data-testid="correction-next-action" data-action={r.action}>
          Next: {ACTION_TEXT[r.action]}
        </span>
      </div>

      {viewer === "coach" && athlete.score.criteria.length ? (
        <label className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
          Correction target
          <select className="rounded border border-edge bg-transparent px-2 py-1 text-sm" value={target} onChange={(e) => setTarget(e.target.value)} data-testid="correction-target">
            <option value="">Vanta&apos;s pick</option>
            {athlete.score.criteria.map((c) => (
              <option key={c.criterionId} value={c.criterionId}>
                {c.label}
              </option>
            ))}
          </select>
          <span className="text-xs text-fg-subtle">For this session only; it isn&apos;t saved.</span>
        </label>
      ) : null}

      {plan ? (
        <div className="space-y-2 text-sm">
          <p className="font-medium" data-testid="correction-label">
            {plan.label}
          </p>
          <p className="text-fg-muted">{plan.explanation}</p>
          <p>
            <span className="text-fg-muted">Cue: </span>
            {plan.cue}
          </p>
          {plan.moments.length ? (
            <div className="flex flex-wrap items-center gap-1" aria-label="Where it happened">
              <span className="text-xs text-fg-muted">Where it happened:</span>
              {plan.moments.map((m) => (
                <button key={`${m.tMs}-${m.repIndex}`} type="button" className="rounded border border-edge px-2 py-0.5 text-xs" onClick={() => onSeek?.(m.tMs)} data-testid="correction-moment">
                  {formatMediaTime(m.tMs)}
                  {m.repIndex != null ? ` · rep ${m.repIndex + 1}` : ""} · {fmtValue(m.value, m.unit)}
                </button>
              ))}
            </div>
          ) : null}
          {onShowCorrectionGhost ? (
            <Button size="sm" variant="secondary" onClick={onShowCorrectionGhost}>
              Show the correction ghost
            </Button>
          ) : null}
          {plan.drills.length ? (
            <div>
              <p className="text-xs text-fg-muted">Suggested drill{plan.drills.length > 1 ? "s" : ""}</p>
              <ul className="list-disc pl-5 text-sm">
                {plan.drills.map((d) => (
                  <li key={d.name}>
                    {d.name} ({d.dose}): {d.purpose}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-fg-subtle">{plan.drillNote}</p>
            </div>
          ) : null}
          <p className="text-xs text-fg-muted">{plan.retryInstruction}</p>
        </div>
      ) : (
        <p className="text-sm text-fg-muted">{"reason" in loop.plan ? loop.plan.reason : null}</p>
      )}

      <div className="space-y-1 border-t border-edge/60 pt-2 text-sm" data-testid="correction-compare">
        <p className="text-xs text-fg-muted">Compared with your previous attempt</p>
        {previous.kind === "loading" ? (
          <p className="text-fg-muted">Loading your previous attempt…</p>
        ) : previous.kind === "none" ? (
          <p className="text-fg-muted">{previous.why}</p>
        ) : v ? (
          <>
            <p className="font-medium" data-testid="correction-outcome" data-outcome={v.outcome}>
              {OUTCOME_TEXT[v.outcome]}
            </p>
            <p className="text-xs text-fg-muted">Check: {v.label}</p>
            {v.basis === "value" && v.before.value != null && v.after.value != null ? (
              <p className="text-fg-muted">
                Before {fmtValue(v.before.value, v.unit)}, now {fmtValue(v.after.value, v.unit)}
                {v.uncertainty != null ? ` (uncertainty of the change ±${fmtValue(v.uncertainty, v.unit)})` : ""}
              </p>
            ) : null}
            <p className="text-fg-muted">{v.detail}</p>
            {v.cautions.map((c) => (
              <p key={c} className="text-xs text-fg-subtle">
                {c}
              </p>
            ))}
            {loop.regressions.length ? <p className="text-xs">Also worse beyond the uncertainty: {loop.regressions.map((x) => x.label).join(", ")}.</p> : null}
          </>
        ) : (
          <p className="text-fg-muted">There&apos;s no correction to compare.</p>
        )}
      </div>

      <div className="space-y-1 border-t border-edge/60 pt-2 text-sm" data-testid="correction-recommendation">
        <p className="font-medium">{r.headline}</p>
        <p className="text-fg-muted">{r.reason}</p>
        {r.tempoBpm ? <p className="text-fg-muted">Practice tempo: {r.tempoBpm} BPM.</p> : null}
        {r.notCounted ? <p className="text-xs">{r.notCounted}</p> : null}
        {viewer === "coach" ? (
          <label className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
            Your decision
            <select className="rounded border border-edge bg-transparent px-2 py-1 text-sm" value={override} onChange={(e) => setOverride(e.target.value as NextAction | "")} data-testid="correction-override">
              <option value="">Not decided</option>
              {(Object.keys(ACTION_TEXT) as NextAction[]).map((a) => (
                <option key={a} value={a}>
                  {ACTION_TEXT[a]}
                </option>
              ))}
            </select>
            <span className="text-xs text-fg-subtle">Shown here only; it isn&apos;t saved or sent.</span>
          </label>
        ) : null}
        {r.coachDecision ? <p className="text-xs">Coach decision: {ACTION_TEXT[r.coachDecision.action]}.</p> : null}
      </div>

      <ul className="space-y-0.5 text-xs text-fg-subtle">
        {loop.limits.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </section>
  );
}
