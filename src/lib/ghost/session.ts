/**
 * Puts one Vanta Ghost together: the alignment, the drawn track, the comparison and
 * the provenance, for whichever kind of reference was chosen. Pure: the UI loads the
 * attempts and passes them in.
 */

import type { MeasurementRecord } from "@/lib/measurement/types";
import type { MeasurementProfile } from "@/lib/measurement/profile-types";
import type { ScoreInputs, V2ScoreResult } from "@/lib/scoring-v2/types";
import type { HudMode } from "@/lib/vision/hud";
import type { AngleId } from "@/lib/vision/readings";
import type { VisionSource } from "@/lib/vision/source";
import { alignAttempts, beatAlignment, type AlignmentMethod, type GhostAlignment } from "./align";
import { compareToReference, type GhostComparison } from "./compare";
import { buildCorrectionGhost, type CorrectionGhost } from "./correction";
import { GHOST_LIMITATIONS, provenanceLine, provenanceShort, type GhostKind, type GhostPermission, type GhostProvenance } from "./references";
import { mostOnBeatRep } from "./rhythm-react";
import { buildCorrectionTrack, buildReferenceTrack, type GhostAnchor, type GhostTrack } from "./track";

export interface GhostAttempt {
  source: VisionSource;
  record: MeasurementRecord | null;
  score: V2ScoreResult | null;
  profile: MeasurementProfile | null;
}

export interface GhostReferenceMeta {
  repId: string;
  capturedAt: string | null;
  permission: GhostPermission;
}

export interface GhostSessionInput {
  kind: GhostKind;
  athlete: GhostAttempt;
  /** The loaded reference attempt, for personal best, previous attempt and coach pick. */
  reference?: { attempt: GhostAttempt; meta: GhostReferenceMeta } | null;
  method: AlignmentMethod;
  anchor: GhostAnchor;
  angleIds: readonly AngleId[];
  /** Beat Drop: beat times on the athlete video's clock. */
  beats?: readonly number[];
  /** Cyclic movements: compare every rep with this reference rep (0-based). */
  referenceRep?: number | null;
  scoreInputs?: ScoreInputs;
}

export interface GhostSession {
  available: true;
  kind: GhostKind;
  track: GhostTrack;
  alignment: GhostAlignment | null;
  comparison: GhostComparison | null;
  correction: CorrectionGhost | null;
  provenance: GhostProvenance;
  /** One line for the breakdown. */
  provenanceText: string;
  /** Short form drawn in the video readout and exports. */
  provenanceShort: string;
}

export type GhostSessionResult = GhostSession | { available: false; reason: string };

const viewOf = (r: MeasurementRecord | null): string | null => (r && r.source.view !== "unknown" ? r.source.view : null);

function engineText(r: MeasurementRecord | null): { poseModel: string | null; measurementEngine: string | null } {
  if (!r) return { poseModel: null, measurementEngine: null };
  const p = r.source.provider;
  return { poseModel: `${p.model} ${p.modelVersion}`.trim(), measurementEngine: `${r.engineVersion} · ${r.profileId}@${r.profileVersion}` };
}

/** The reference kind each mode starts on, following the Phase 5 plan. */
export function defaultGhostKind(mode: HudMode, opts: { viewer: "athlete" | "coach"; hasBeats: boolean }): GhostKind | null {
  switch (mode) {
    case "react":
      return null;
    case "beat-drop":
      return opts.hasBeats ? "rhythm" : "personal_best";
    case "perfect-rep":
      return opts.viewer === "coach" ? "coach" : "personal_best";
    case "apocalyptic":
    case "athletic-trials":
    case "vanta-trials":
      return "previous_attempt";
    default:
      return "personal_best";
  }
}

/** Kinds offered for a mode. React compares round timings instead. */
export function ghostKindsFor(mode: HudMode): GhostKind[] {
  if (mode === "react") return [];
  const kinds: GhostKind[] = ["personal_best", "previous_attempt", "coach", "correction"];
  if (mode === "beat-drop") kinds.unshift("rhythm");
  kinds.push("benchmark");
  return kinds;
}

export function buildGhostSession(input: GhostSessionInput): GhostSessionResult {
  const { athlete } = input;
  const family = athlete.profile?.family ?? null;
  const sideOn = viewOf(athlete.record) === "sagittal";

  if (input.kind === "benchmark") return { available: false, reason: "There's no licensed, protocol-matched reference footage in Vanta yet." };

  if (input.kind === "correction") {
    const c = buildCorrectionGhost({ source: athlete.source, record: athlete.record, score: athlete.score, profile: athlete.profile, inputs: input.scoreInputs });
    if (!c.available) return { available: false, reason: c.reason };
    const provenance: GhostProvenance = {
      kind: "correction",
      referenceRepId: null,
      referenceCapturedAt: null,
      referenceRepNumber: null,
      permission: "illustration_from_own_attempt",
      ...engineText(athlete.record),
      alignment: "Still at the moment measured",
      mirrored: false,
      limitations: [GHOST_LIMITATIONS.illustration, GHOST_LIMITATIONS.proportions],
    };
    return { available: true, kind: "correction", track: buildCorrectionTrack(c), alignment: null, comparison: null, correction: c, provenance, provenanceText: provenanceLine(provenance), provenanceShort: provenanceShort(provenance) };
  }

  if (!athlete.record) return { available: false, reason: "This attempt has no measurement to line a reference up with." };

  let ref: GhostAttempt;
  let meta: GhostReferenceMeta;
  let alignment: GhostAlignment;
  let referenceRepNumber: number | null = null;

  if (input.kind === "rhythm") {
    if (!input.beats?.length) return { available: false, reason: "No beat times were recorded with this attempt." };
    const best = mostOnBeatRep(athlete.record, input.beats);
    if (!best) return { available: false, reason: "No rep bottom was found near a beat." };
    ref = athlete;
    meta = { repId: "", capturedAt: null, permission: "own_attempt" };
    alignment = beatAlignment(athlete.record, athlete.record, best.repIndex, input.beats);
    referenceRepNumber = best.repIndex + 1;
  } else {
    if (!input.reference) return { available: false, reason: "Pick an attempt to compare with." };
    ref = input.reference.attempt;
    meta = input.reference.meta;
    if (!ref.record) return { available: false, reason: "The reference attempt has no measurement to line up with." };
    alignment = alignAttempts(athlete.record, ref.record, { method: input.method, family, referenceRep: input.referenceRep ?? null });
    if (input.referenceRep != null) referenceRepNumber = input.referenceRep + 1;
  }
  if (alignment.unavailable) return { available: false, reason: alignment.unavailable };

  const track = buildReferenceTrack({ athlete: { source: athlete.source, record: athlete.record }, reference: { source: ref.source, record: ref.record }, alignment, anchor: input.anchor, sideOn });
  const comparison = compareToReference({
    athlete: { source: athlete.source, record: athlete.record, score: athlete.score, view: viewOf(athlete.record) },
    reference: { source: ref.source, record: ref.record!, score: ref.score, view: viewOf(ref.record) },
    alignment,
    angleIds: input.angleIds,
    profile: athlete.profile,
  });

  const limitations: string[] = [GHOST_LIMITATIONS.proportions];
  if (input.anchor === "hips") limitations.push(GHOST_LIMITATIONS.anchoredHips);
  if (alignment.method === "phase") limitations.push(GHOST_LIMITATIONS.phaseAligned);
  if (track.mirrored) limitations.push(GHOST_LIMITATIONS.mirrored);
  limitations.push(GHOST_LIMITATIONS.variation);

  const provenance: GhostProvenance = {
    kind: input.kind,
    referenceRepId: meta.repId || null,
    referenceCapturedAt: meta.capturedAt,
    referenceRepNumber,
    permission: meta.permission,
    ...engineText(ref.record),
    alignment: `${alignment.method === "phase" ? "Phase-matched" : "Real time"} from ${alignment.anchorLabel.toLowerCase()}`,
    mirrored: track.mirrored,
    limitations,
  };
  return { available: true, kind: input.kind, track, alignment, comparison, correction: null, provenance, provenanceText: provenanceLine(provenance), provenanceShort: provenanceShort(provenance) };
}
