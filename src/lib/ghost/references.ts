/**
 * Reference choices for Vanta Ghost and the record of where each reference came
 * from. References are only ever the same athlete's own attempts (or an
 * illustration built from one), so no other athlete's footage or likeness is used.
 */

export type GhostKind = "personal_best" | "coach" | "correction" | "rhythm" | "benchmark" | "previous_attempt";

export const GHOST_KIND_LABELS: Record<GhostKind, string> = {
  personal_best: "Personal best",
  previous_attempt: "Previous attempt",
  coach: "Coach pick",
  correction: "Correction",
  rhythm: "Rhythm",
  benchmark: "Benchmark",
};

export const GHOST_KIND_DESCRIPTIONS: Record<GhostKind, string> = {
  personal_best: "Your highest-scored stored attempt of this movement, filmed from the same camera view.",
  previous_attempt: "The attempt you retried, or your last one of this movement.",
  coach: "An attempt of yours your coach picked as the target.",
  correction: "Your own pose with one change that meets the assigned correction.",
  rhythm: "Your most on-beat rep, placed so its bottom lands on each beat.",
  benchmark: "A licensed, protocol-matched reference performance.",
};

/** One of the athlete's stored attempts, as listed for choosing a reference. */
export interface GhostCandidate {
  repId: string;
  capturedAt: string;
  sessionId: string | null;
  movementId: string | null;
  challengeId: string | null;
  arenaGame: string | null;
  cameraAngle: string | null;
  hasVideo: boolean;
  /** The stored grade (V1) used to shortlist; the V2 measurement is rebuilt on open. */
  storedScore: number | null;
  confidenceLevel: string | null;
  requiresCoachReview: boolean;
  retryOfRepId: string | null;
}

/** The attempt being looked at. */
export interface GhostSubject {
  repId: string;
  capturedAt: string;
  sessionId: string | null;
  movementId: string | null;
  challengeId: string | null;
  arenaGame: string | null;
  cameraAngle: string | null;
  retryOfRepId: string | null;
}

/** Same movement, game and camera view, with video: the only attempts a skeleton can be compared with. */
export function isComparable(subject: GhostSubject, c: GhostCandidate): boolean {
  return (
    c.repId !== subject.repId &&
    c.hasVideo &&
    (c.movementId ?? null) === (subject.movementId ?? null) &&
    (c.challengeId ?? null) === (subject.challengeId ?? null) &&
    (c.arenaGame ?? null) === (subject.arenaGame ?? null) &&
    (c.cameraAngle ?? "side") === (subject.cameraAngle ?? "side")
  );
}

/**
 * The best validated comparable attempt: graded, not waiting on coach review, not
 * low confidence. Ties go to the most recent.
 */
export function pickPersonalBest(subject: GhostSubject, candidates: readonly GhostCandidate[]): GhostCandidate | null {
  const ok = candidates.filter((c) => isComparable(subject, c) && c.storedScore != null && !c.requiresCoachReview && c.confidenceLevel !== "low");
  if (!ok.length) return null;
  return ok.reduce((a, b) => (b.storedScore! > a.storedScore! || (b.storedScore === a.storedScore && b.capturedAt > a.capturedAt) ? b : a));
}

/** The attempt this one retried, else the last comparable one before it (same session first). */
export function pickPreviousAttempt(subject: GhostSubject, candidates: readonly GhostCandidate[]): GhostCandidate | null {
  if (subject.retryOfRepId) {
    const r = candidates.find((c) => c.repId === subject.retryOfRepId && isComparable(subject, c));
    if (r) return r;
  }
  const earlier = candidates.filter((c) => isComparable(subject, c) && c.capturedAt < subject.capturedAt).sort((a, b) => (a.capturedAt < b.capturedAt ? 1 : -1));
  return earlier.find((c) => c.sessionId != null && c.sessionId === subject.sessionId) ?? earlier[0] ?? null;
}

export const BENCHMARK_UNAVAILABLE =
  "There's no licensed, protocol-matched reference footage in Vanta yet, so a benchmark ghost isn't offered.";

export type GhostPermission = "own_attempt" | "coach_selected_own_attempt" | "illustration_from_own_attempt";

/** What the ghost is, where it came from and what it can't show. Shown beside the ghost and on exports. */
export interface GhostProvenance {
  kind: GhostKind;
  referenceRepId: string | null;
  referenceCapturedAt: string | null;
  referenceRepNumber: number | null;
  permission: GhostPermission;
  poseModel: string | null;
  measurementEngine: string | null;
  alignment: string;
  mirrored: boolean;
  limitations: string[];
}

export const PERMISSION_TEXT: Record<GhostPermission, string> = {
  own_attempt: "Your own attempt",
  coach_selected_own_attempt: "Your own attempt, picked by your coach",
  illustration_from_own_attempt: "Drawn from your own pose",
};

export const GHOST_LIMITATIONS = {
  proportions: "Body proportions come from one uncalibrated camera, so they're approximate.",
  anchoredHips: "Anchored at your hips each frame: it compares body position, not distance travelled.",
  phaseAligned: "Phase-matched: the reference is stretched to your timing, so compare the real timings listed.",
  variation: "A difference from the reference isn't automatically an error.",
  mirrored: "The reference was filmed facing the other way and is shown mirrored.",
  illustration: "An illustration of one change, not a recorded or predicted movement.",
} as const;

export function provenanceLine(p: GhostProvenance): string {
  const date = p.referenceCapturedAt ? new Date(p.referenceCapturedAt).toISOString().slice(0, 10) : null;
  const parts = [`Ghost: ${GHOST_KIND_LABELS[p.kind]}`, PERMISSION_TEXT[p.permission]];
  if (date) parts.push(date);
  if (p.referenceRepNumber != null) parts.push(`rep ${p.referenceRepNumber}`);
  parts.push(p.alignment);
  if (p.mirrored) parts.push("mirrored");
  return parts.join(" · ");
}

/** A short form for the video readout, where space is tight. */
export function provenanceShort(p: GhostProvenance): string {
  const parts: string[] = [GHOST_KIND_LABELS[p.kind]];
  if (p.referenceCapturedAt) parts.push(new Date(p.referenceCapturedAt).toISOString().slice(0, 10));
  if (p.referenceRepNumber != null) parts.push(`rep ${p.referenceRepNumber}`);
  if (p.kind !== "correction") parts.push(p.alignment.startsWith("Phase") ? "phase-matched" : "real time");
  if (p.mirrored) parts.push("mirrored");
  return parts.join(" · ");
}
