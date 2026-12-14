/**
 * Athlete vs reference at matched movement events: the largest joint-angle
 * difference per rep or phase that is beyond measurement tolerance, with
 * comparisons that can't be trusted set aside and said why.
 *
 * A difference from the reference is not an error by default. It is called a
 * correction only when the related scoring criterion is missed by the athlete and
 * met by the reference; otherwise it is reported as a neutral difference.
 */

import type { MeasurementRecord } from "@/lib/measurement/types";
import type { MeasurementProfile } from "@/lib/measurement/profile-types";
import type { V2ScoreResult } from "@/lib/scoring-v2/types";
import { SCORING_PROFILES_BY_ID } from "@/lib/scoring-v2/profiles";
import { ELBOW, KNEE } from "@/lib/measurement/posture";
import { poseAt, type VisionSource } from "@/lib/vision/source";
import { ANGLE_LABELS, readAngles, type AngleId } from "@/lib/vision/readings";
import type { AlignAnchor, GhostAlignment } from "./align";
import { referenceTimeAt } from "./align";

/** Two-dimensional pose angles carry roughly ±10° of error each (matches the scorer's tolerance). */
export const GHOST_ANGLE_TOLERANCE_DEG = 10;
/** Anchors less certain than this aren't used to compare poses. */
export const GHOST_MAX_ANCHOR_UNCERTAINTY_MS = 40;

export type SuppressReason =
  | "view_mismatch"
  | "uncertain_registration"
  | "no_observed_frame"
  | "partial_framing"
  | "landmarks_missing";

export const SUPPRESS_TEXT: Record<SuppressReason, string> = {
  view_mismatch: "The two clips were filmed from different camera views, so their angles aren't comparable.",
  uncertain_registration: "This moment's timing is an estimate, so the two poses may not be the same moment.",
  no_observed_frame: "No pose was observed at this moment in one of the clips.",
  partial_framing: "Part of the body was out of frame in one of the clips.",
  landmarks_missing: "The joints needed for this angle weren't clearly seen in both clips.",
};

export interface GhostCriterionLink {
  criterionId: string;
  label: string;
  athleteStatus: string | null;
  referenceStatus: string | null;
  cue: string;
}

export interface GhostDeviation {
  pairIndex: number;
  repNumber: number | null;
  anchorKey: string;
  anchorLabel: string;
  /** Athlete media time. */
  tMs: number;
  /** Reference media time shown at that moment. */
  referenceTMs: number;
  angle: AngleId;
  athleteDeg: number;
  referenceDeg: number;
  /** athlete − reference. */
  diffDeg: number;
  toleranceDeg: number;
  kind: "correction" | "difference";
  criterion: GhostCriterionLink | null;
  /** A few words for the video. */
  label: string;
  /** One or two sentences for the breakdown. */
  explanation: string;
}

export interface SetAside {
  pairIndex: number;
  anchorKey: string;
  tMs: number;
  reason: SuppressReason;
}

export interface GhostComparison {
  /** Largest trusted deviation for each rep or phase pair, or null when none was beyond tolerance. */
  largest: Array<GhostDeviation | null>;
  all: GhostDeviation[];
  setAside: SetAside[];
}

/** Scoring metrics that read the same joint, so a deviation can name its criterion. */
export function relatedMetricIds(angle: AngleId, profile: Pick<MeasurementProfile, "cyclic"> | null): string[] {
  const joint = profile?.cyclic?.joint?.join(",");
  const jointMetrics = ["rep_min_joint_angle", "top_joint_angle_deg"];
  switch (angle) {
    case "knee":
      return ["knee_flexion_at_contact_deg", "knee_flexion_displacement_deg", ...(joint === KNEE.join(",") ? jointMetrics : [])];
    case "elbow":
      return joint === ELBOW.join(",") ? jointMetrics : [];
    case "hip":
      return ["thigh_angle_at_bottom_deg"];
    case "trunk":
      return ["trunk_inclination_at_onset_deg", "trunk_flexion_displacement_deg", "trunk_lateral_lean_median_deg"];
    case "shin":
      return ["shin_angle_at_onset_deg"];
    case "body_line":
      return ["body_line_min_deg"];
  }
}

function criterionLink(angle: AngleId, profile: MeasurementProfile | null, athleteScore: V2ScoreResult | null, referenceScore: V2ScoreResult | null): GhostCriterionLink | null {
  if (!profile) return null;
  const sp = SCORING_PROFILES_BY_ID.get(profile.id);
  if (!sp) return null;
  const metrics = relatedMetricIds(angle, profile);
  const c = sp.criteria.find((x) => metrics.includes(x.metricId));
  if (!c) return null;
  const st = (s: V2ScoreResult | null) => s?.criteria.find((x) => x.criterionId === c.id)?.status ?? null;
  return { criterionId: c.id, label: c.label, athleteStatus: st(athleteScore), referenceStatus: st(referenceScore), cue: c.coaching.cue };
}

function repNumberOf(anchor: AlignAnchor): number | null {
  const m = /^rep(\d+)\./.exec(anchor.key);
  return m ? Number(m[1]) : null;
}

function describe(angle: AngleId, diff: number): string {
  const n = Math.round(Math.abs(diff));
  const more = diff > 0;
  switch (angle) {
    case "knee":
    case "hip":
    case "elbow":
      // Interior angle: smaller = more bent.
      return `${ANGLE_LABELS[angle]} ${n}° ${more ? "straighter" : "more bent"} than the reference`;
    case "trunk":
      return `Trunk ${n}° ${more ? "more" : "less"} lean than the reference`;
    case "shin":
      return `Shin ${n}° ${more ? "more" : "less"} angled than the reference`;
    case "body_line":
      return `Body line ${n}° ${more ? "straighter" : "more bent"} than the reference`;
  }
}

function statusWord(s: string | null): string {
  return s === "met" ? "met" : s === "not_met" ? "missed" : "not judged";
}

/** Corrections outrank neutral differences; then the larger difference wins. */
function rank(d: GhostDeviation): number {
  return (d.kind === "correction" ? 1000 : 0) + Math.abs(d.diffDeg);
}

export interface CompareInput {
  athlete: { source: VisionSource; record: MeasurementRecord; score: V2ScoreResult | null; view: string | null };
  reference: { source: VisionSource; record: MeasurementRecord; score: V2ScoreResult | null; view: string | null };
  alignment: GhostAlignment;
  angleIds: readonly AngleId[];
  profile: MeasurementProfile | null;
}

export function compareToReference(input: CompareInput): GhostComparison {
  const { athlete, reference, alignment } = input;
  const largest: Array<GhostDeviation | null> = [];
  const all: GhostDeviation[] = [];
  const setAside: SetAside[] = [];
  const viewMismatch = !athlete.view || !reference.view || athlete.view !== reference.view;
  const aSize = { width: athlete.source.video.displayWidth, height: athlete.source.video.displayHeight };
  const rSize = { width: reference.source.video.displayWidth, height: reference.source.video.displayHeight };

  alignment.pairs.forEach((pair, pairIndex) => {
    let best: GhostDeviation | null = null;
    pair.athlete.forEach((a, i) => {
      const r = pair.reference[i];
      if (a.compare === false) return;
      const aside = (reason: SuppressReason) => setAside.push({ pairIndex, anchorKey: a.key, tMs: a.tMs, reason });
      if (viewMismatch) return aside("view_mismatch");
      if (a.estimate || r.estimate || a.uncertaintyMs > GHOST_MAX_ANCHOR_UNCERTAINTY_MS || r.uncertaintyMs > GHOST_MAX_ANCHOR_UNCERTAINTY_MS) return aside("uncertain_registration");
      const refT = referenceTimeAt(alignment, a.tMs) ?? r.tMs;
      const am = poseAt(athlete.source, a.tMs);
      const rm = poseAt(reference.source, refT);
      if (am.kind !== "exact" || rm.kind !== "exact") return aside("no_observed_frame");
      if (am.frame.framing !== "full" || rm.frame.framing !== "full") return aside("partial_framing");
      const aAngles = readAngles(am.frame, aSize, input.angleIds);
      const rAngles = readAngles(rm.frame, rSize, input.angleIds);
      let compared = 0;
      for (const aa of aAngles) {
        const ra = rAngles.find((x) => x.id === aa.id);
        if (!ra) continue;
        compared++;
        const diff = aa.deg - ra.deg;
        if (Math.abs(diff) < GHOST_ANGLE_TOLERANCE_DEG) continue;
        const link = criterionLink(aa.id, input.profile, athlete.score, reference.score);
        const isCorrection = !!link && link.athleteStatus === "not_met" && link.referenceStatus === "met";
        const label = describe(aa.id, diff);
        const dev: GhostDeviation = {
          pairIndex,
          repNumber: repNumberOf(a),
          anchorKey: a.key,
          anchorLabel: a.label,
          tMs: a.tMs,
          referenceTMs: refT,
          angle: aa.id,
          athleteDeg: aa.deg,
          referenceDeg: ra.deg,
          diffDeg: diff,
          toleranceDeg: GHOST_ANGLE_TOLERANCE_DEG,
          kind: isCorrection ? "correction" : "difference",
          criterion: link,
          label: `${a.label}: ${label}`,
          explanation: isCorrection
            ? `${label}. "${link!.label}" was missed here and met in the reference. ${link!.cue}`
            : `${label}. This is a difference, not marked as an error: ${link ? `"${link.label}" was ${statusWord(link.athleteStatus)} for you and ${statusWord(link.referenceStatus)} for the reference` : "no scoring criterion covers this angle"}.`,
        };
        all.push(dev);
        if (!best || rank(dev) > rank(best)) best = dev;
      }
      if (compared === 0) aside("landmarks_missing");
    });
    largest.push(best);
  });
  return { largest, all, setAside };
}
