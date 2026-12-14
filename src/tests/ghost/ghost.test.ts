import { describe, expect, it } from "vitest";
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
import { scoreMeasurement } from "@/lib/scoring-v2";
import type { MeasurementRecord } from "@/lib/measurement/types";
import {
  ALIGN_PAD_MS,
  GHOST_DRAW_LINES,
  GHOST_SEGMENTS,
  HIP_CENTRE,
  alignAttempts,
  beatAlignment,
  bodyScale,
  buildCorrectionGhost,
  buildCorrectionTrack,
  buildGhostSession,
  buildReferenceTrack,
  compareReactAttempts,
  compareToReference,
  defaultGhostKind,
  estimateSegmentLengths,
  facingDirection,
  framePoints,
  ghostKindsFor,
  isComparable,
  mostOnBeatRep,
  pickPersonalBest,
  pickPreviousAttempt,
  provenanceLine,
  referenceTimeAt,
  relatedMetricIds,
  retargetPose,
  segmentKey,
  type GhostAttempt,
  type GhostCandidate,
  type GhostSubject,
  type Pt,
} from "@/lib/ghost";
import { DEFAULT_LAYERS, anglesForProfile, buildScene, drawHudPanel, drawSceneOverlay, type Ctx2D, layerAvailability, poseAt, readAngles, visionSourceFromSession, type VisionSource } from "@/lib/vision";
import { buildSession, keyed, times, type BodyPose, type Px } from "../measurement/synthetic-body";

const NOW = () => new Date("2026-12-14T00:00:00.000Z");
const profile = (id: string) => {
  const p = PROFILES_BY_ID.get(id);
  if (!p) throw new Error(`missing profile ${id}`);
  return p;
};

function squatDepth(ascents: number[], start = 500) {
  const keys: Array<[number, number]> = [[0, 0]];
  let t = start;
  keys.push([t, 0]);
  for (const up of ascents) {
    keys.push([t + 1000, 1], [t + 1500, 1], [t + 1500 + up, 0]);
    t += 1500 + up + 700;
    keys.push([t, 0]);
  }
  return { depth: keyed(keys), end: t };
}
const squatPose = (d: number, scale = 1): BodyPose => ({ ankle: { x: 400, y: 1700 }, shin: 30 * d * scale, thigh: 80 * d * scale, trunk: 30 * d * scale });

/** Scales the body about the ankle, and optionally mirrors it, to make a differently sized or facing reference. */
function reshape(k: number, mirrorWidth?: number) {
  return (_t: number, lm: Record<string, Px & { visibility: number }>) => {
    const a = { ...lm.left_ankle! };
    for (const v of Object.values(lm)) {
      v.x = a.x + (v.x - a.x) * k;
      v.y = a.y + (v.y - a.y) * k;
      if (mirrorWidth) v.x = mirrorWidth - v.x;
    }
  };
}

const squatProfile = profile("just-lift.squat-tempo-control");

function attempt(ascents: number[], opts: { depthScale?: number; bodyScale?: number; mirror?: boolean; width?: number; height?: number; hz?: number } = {}): GhostAttempt & { record: MeasurementRecord } {
  const width = opts.width ?? 1080;
  const height = opts.height ?? 1920;
  const { depth, end } = squatDepth(ascents);
  const session = buildSession(times(0, end, opts.hz ?? 30), (t) => squatPose(depth(t), opts.depthScale ?? 1), {
    width,
    height,
    mutate: opts.bodyScale || opts.mirror ? reshape(opts.bodyScale ?? 1, opts.mirror ? width : undefined) : undefined,
  });
  const record = measureSession(session, squatProfile, {}, NOW);
  return { source: visionSourceFromSession(session), record, score: scoreMeasurement(record), profile: squatProfile };
}

const athlete = attempt([800, 1000, 1200]);
const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const angleOf = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x);

function frameAt(src: VisionSource, t: number) {
  const m = poseAt(src, t);
  if (m.kind === "none") throw new Error("no frame");
  return m.frame;
}

function pointsAt(src: VisionSource, t: number) {
  const m = poseAt(src, t);
  if (m.kind === "none") throw new Error("no frame");
  return framePoints(m.frame, src.video.displayWidth, src.video.displayHeight);
}

// ── Retargeting ───────────────────────────────────────────────────────────────

describe("segment lengths and retargeting", () => {
  it("estimates in-plane segment lengths from full frames and scales with the body", () => {
    const a = estimateSegmentLengths(athlete.source);
    const big = estimateSegmentLengths(attempt([800], { bodyScale: 1.2 }).source);
    const thigh = segmentKey("left_hip", "left_knee");
    const shin = segmentKey("left_knee", "left_ankle");
    expect(a[thigh]!.lengthPx).toBeCloseTo(250, 0);
    expect(a[shin]!.lengthPx).toBeCloseTo(250, 0);
    expect(big[thigh]!.lengthPx / a[thigh]!.lengthPx).toBeCloseTo(1.2, 2);
    expect(bodyScale(big)! / bodyScale(a)!).toBeCloseTo(1.2, 2);
    // Too few samples: no estimate rather than a guess.
    expect(Object.keys(estimateSegmentLengths(athlete.source, 10_000))).toHaveLength(0);
  });

  it("keeps the reference's joint directions, takes the athlete's lengths and keeps the skeleton connected", () => {
    const ref = attempt([600], { bodyScale: 1.25, depthScale: 0.6 });
    const refLengths = estimateSegmentLengths(ref.source);
    const athLengths = estimateSegmentLengths(athlete.source);
    const t = ref.record.reps[0]!.startMs + 1100;
    const refPts = pointsAt(ref.source, t);
    const root = { x: 300, y: 900 };
    const out = retargetPose(refPts, { referenceLengths: refLengths, athleteLengths: athLengths, root, mirror: false })!;
    expect(out.points[HIP_CENTRE]).toEqual(root);
    expect(out.estimatedSegments).toEqual([]);
    for (const [p, c] of GHOST_SEGMENTS) {
      if (!out.points[c]) continue;
      // Connected: every drawn child hangs off a drawn parent.
      expect(out.points[p]).toBeDefined();
      const k = segmentKey(p, c);
      if (dist(refPts[p]!, refPts[c]!) < 1e-6) {
        // Joints the reference shows on top of each other (side-on hips) stay together.
        expect(dist(out.points[p]!, out.points[c]!)).toBe(0);
        continue;
      }
      expect(dist(out.points[p]!, out.points[c]!)).toBeCloseTo(athLengths[k]!.lengthPx, 4);
      expect(angleOf(out.points[p]!, out.points[c]!)).toBeCloseTo(angleOf(refPts[p]!, refPts[c]!), 6);
    }
    // Joint angles survive retargeting.
    const knee = (pts: Record<string, Pt>) => {
      const a = angleOf(pts.left_knee!, pts.left_hip!) - angleOf(pts.left_knee!, pts.left_ankle!);
      return Math.abs(((a * 180) / Math.PI + 540) % 360 - 180);
    };
    expect(knee(out.points)).toBeCloseTo(knee(refPts), 6);
  });

  it("mirrors a reference filmed facing the other way and swaps its sides", () => {
    const ref = attempt([600], { mirror: true });
    expect(facingDirection(athlete.source)).toBe(1);
    expect(facingDirection(ref.source)).toBe(-1);
    const L = estimateSegmentLengths(ref.source);
    const refPts = pointsAt(ref.source, 300);
    const out = retargetPose(refPts, { referenceLengths: L, athleteLengths: L, root: refPts[HIP_CENTRE]!, mirror: true })!;
    // The reference's toes point to −x; mirrored they point to +x like the athlete's.
    expect(refPts.left_foot_index!.x).toBeLessThan(refPts.left_ankle!.x);
    expect(out.points.right_foot_index!.x).toBeGreaterThan(out.points.right_ankle!.x);
  });

  it("leaves out an unseen joint and everything below it instead of guessing", () => {
    const L = estimateSegmentLengths(athlete.source);
    const pts = { ...pointsAt(athlete.source, 300) };
    delete pts.left_knee;
    const out = retargetPose(pts, { referenceLengths: L, athleteLengths: L, root: pts[HIP_CENTRE]!, mirror: false })!;
    expect(out.points.left_knee).toBeUndefined();
    expect(out.points.left_ankle).toBeUndefined();
    expect(out.points.left_heel).toBeUndefined();
    expect(out.points.right_ankle).toBeDefined();
    const noHips = { ...pts };
    delete noHips[HIP_CENTRE];
    expect(retargetPose(noHips, { referenceLengths: L, athleteLengths: L, root: { x: 0, y: 0 }, mirror: false })).toBeNull();
  });

  it("scales a segment the athlete never showed from body size and says so", () => {
    const athL = estimateSegmentLengths(athlete.source);
    const refL = estimateSegmentLengths(athlete.source);
    const forearm = segmentKey("left_elbow", "left_wrist");
    delete athL[forearm];
    const pts = pointsAt(athlete.source, 300);
    const out = retargetPose(pts, { referenceLengths: refL, athleteLengths: athL, root: pts[HIP_CENTRE]!, mirror: false })!;
    expect(out.estimatedSegments).toContain(forearm);
    expect(dist(out.points.left_elbow!, out.points.left_wrist!)).toBeCloseTo(refL[forearm]!.lengthPx, 3);
  });
});

// ── Synchronization ───────────────────────────────────────────────────────────

describe("event alignment", () => {
  const ref = attempt([500, 500, 500]);

  it("pairs reps and keeps the real timing differences", () => {
    const al = alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic" });
    expect(al.unavailable).toBeUndefined();
    expect(al.pairs).toHaveLength(3);
    expect(al.timing.length).toBeGreaterThan(0);
    // The athlete's later reps rise slower: the measured spans say so.
    const last = al.timing.filter((r) => r.label.includes("3"));
    expect(last.some((r) => r.diffMs > 400)).toBe(true);
    for (const r of al.timing) expect(r.diffMs).toBeCloseTo(r.athleteMs - r.referenceMs, 6);
  });

  it("real time runs at the reference's speed from the matched start", () => {
    const al = alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic" });
    const p = al.pairs[1]!;
    const a0 = p.athlete[0]!.tMs;
    const r0 = p.reference[0]!.tMs;
    expect(referenceTimeAt(al, a0)).toBeCloseTo(r0, 6);
    expect(referenceTimeAt(al, a0 + 700)).toBeCloseTo(r0 + 700, 6);
  });

  it("phase matching lands on every matched event and never runs backwards", () => {
    const al = alignAttempts(athlete.record, ref.record, { method: "phase", family: "cyclic" });
    for (const p of al.pairs) p.athlete.forEach((a, i) => expect(referenceTimeAt(al, a.tMs)).toBeCloseTo(p.reference[i]!.tMs, 6));
    const span = al.pairs[2]!.spanMs;
    let prev = -Infinity;
    for (let t = span[0]; t <= span[1]; t += 10) {
      const r = referenceTimeAt(al, t)!;
      expect(r).toBeGreaterThanOrEqual(prev);
      prev = r;
    }
    // The timing table is unchanged by the method: stretched playback doesn't hide differences.
    expect(al.timing).toEqual(alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic" }).timing);
  });

  it("returns nothing between reps that are far apart, and pairs every rep with one reference rep on request", () => {
    const al = alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic", referenceRep: 0 });
    expect(al.pairs.every((p) => p.reference[0]!.tMs === al.pairs[0]!.reference[0]!.tMs)).toBe(true);
    const lastEnd = Math.max(...al.pairs.map((p) => p.spanMs[1]));
    expect(referenceTimeAt(al, lastEnd + ALIGN_PAD_MS + 50)).toBeNull();
  });

  it("says why when there are no reps to pair", () => {
    const empty = { ...ref.record, reps: [] };
    expect(alignAttempts(athlete.record, empty, { method: "real_time", family: "cyclic" }).unavailable).toMatch(/Reps weren't detected/);
  });

  it("puts the most on-beat rep's bottom on each beat", () => {
    const bottoms = athlete.record.events.filter((e) => e.kind === "rep_bottom").map((e) => e.timestampMs);
    expect(bottoms.length).toBeGreaterThanOrEqual(3);
    const beats = bottoms.map((b, i) => b + [120, 15, 80][i]!);
    const best = mostOnBeatRep(athlete.record, beats)!;
    expect(best.repIndex).toBe(1);
    const al = beatAlignment(athlete.record, athlete.record, best.repIndex, beats);
    expect(al.pairs).toHaveLength(bottoms.length);
    al.pairs.forEach((p, i) => {
      expect(referenceTimeAt(al, beats[i]!)).toBeCloseTo(bottoms[1]!, 6);
      expect(al.timing[i]!.diffMs).toBeCloseTo(bottoms[i]! - beats[i]!, 6);
    });
  });
});

// ── Coordinate transforms ─────────────────────────────────────────────────────

describe("drawing the ghost on another video", () => {
  it("draws on the athlete's frame size and stands on the athlete's hips", () => {
    const ref = attempt([800, 1000, 1200], { width: 1920, height: 1080 });
    const al = alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic" });
    const track = buildReferenceTrack({ athlete, reference: ref, alignment: al, anchor: "hips", sideOn: true });
    const t = al.pairs[0]!.athlete[0]!.tMs + 1100;
    const g = track.at(t);
    expect(g.pose).not.toBeNull();
    const own = pointsAt(athlete.source, t);
    const hip = g.pose!.points[HIP_CENTRE]!;
    expect(hip.x * 1080).toBeCloseTo(own[HIP_CENTRE]!.x, 3);
    expect(hip.y * 1920).toBeCloseTo(own[HIP_CENTRE]!.y, 3);
    // Same movement on a landscape clip: once in the athlete's pixels the ghost matches the athlete.
    for (const n of ["left_knee", "left_ankle", "left_shoulder"]) {
      expect(g.pose!.points[n]!.x * 1080).toBeCloseTo(own[n]!.x, 0);
      expect(g.pose!.points[n]!.y * 1920).toBeCloseTo(own[n]!.y, 0);
    }
  });

  it("follows the reference's travel from the athlete's start when asked", () => {
    const ref = attempt([800, 1000, 1200], { bodyScale: 1.25 });
    const al = alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic" });
    const track = buildReferenceTrack({ athlete, reference: ref, alignment: al, anchor: "travel", sideOn: true });
    const a0 = al.pairs[0]!.athlete[0]!.tMs;
    const own0 = pointsAt(athlete.source, a0);
    const g = track.at(a0)!;
    expect(g.pose!.points[HIP_CENTRE]!.x * 1080).toBeCloseTo(own0[HIP_CENTRE]!.x, 3);
    const g2 = track.at(a0 + 1100);
    const r0 = pointsAt(ref.source, al.pairs[0]!.reference[0]!.tMs)[HIP_CENTRE]!;
    const r1 = pointsAt(ref.source, referenceTimeAt(al, a0 + 1100)!)[HIP_CENTRE]!;
    // Reference hip drop, scaled to the athlete's smaller body.
    expect((g2.pose!.points[HIP_CENTRE]!.y - g.pose!.points[HIP_CENTRE]!.y) * 1920).toBeCloseTo((r1.y - r0.y) / 1.25, 0);
  });

  it("says why it can't draw instead of drawing something", () => {
    const ref = attempt([500]);
    const al = alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic" });
    const track = buildReferenceTrack({ athlete, reference: ref, alignment: al, anchor: "hips", sideOn: true });
    const far = track.at(athlete.record.reps[2]!.startMs + 500);
    expect(far.pose).toBeNull();
    if (!far.pose) expect(far.reason).toMatch(/isn't lined up/);
  });
});

// ── Deviations ────────────────────────────────────────────────────────────────

describe("largest confidence-qualified deviation", () => {
  const angleIds = anglesForProfile(squatProfile);

  it("finds the biggest joint difference per rep, at the moment it happens, as a difference", () => {
    const ref = attempt([800, 1000, 1200], { depthScale: 0.55 });
    const al = alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic" });
    const cmp = compareToReference({
      athlete: { ...athlete, view: "sagittal" },
      reference: { ...ref, record: ref.record, view: "sagittal" },
      alignment: al,
      angleIds,
      profile: squatProfile,
    });
    expect(cmp.largest).toHaveLength(3);
    for (const d of cmp.largest) {
      expect(d).not.toBeNull();
      expect(Math.abs(d!.diffDeg)).toBeGreaterThanOrEqual(10);
      expect(d!.label.length).toBeGreaterThan(0);
      // Reading back the angles at the reported times gives the same difference.
      const a = readAngles(frameAt(athlete.source, d!.tMs), { width: 1080, height: 1920 }, [d!.angle])[0]!;
      const r = readAngles(frameAt(ref.source, d!.referenceTMs), { width: 1080, height: 1920 }, [d!.angle])[0]!;
      expect(a.deg - r.deg).toBeCloseTo(d!.diffDeg, 6);
      if (d!.kind === "difference") expect(d!.explanation).toMatch(/not marked as an error/);
    }
  });

  it("treats small variation as no deviation", () => {
    const ref = attempt([700, 1000, 1300], { depthScale: 0.97 });
    const al = alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic" });
    const cmp = compareToReference({ athlete: { ...athlete, view: "sagittal" }, reference: { ...ref, view: "sagittal" }, alignment: al, angleIds, profile: squatProfile });
    expect(cmp.all).toHaveLength(0);
    expect(cmp.largest.every((d) => d === null)).toBe(true);
  });

  it("sets comparisons aside for a different camera view, an uncertain event or a partly framed body", () => {
    const ref = attempt([800, 1000, 1200], { depthScale: 0.55 });
    const al = alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic" });
    const base = { athlete: { ...athlete, view: "sagittal" as string | null }, reference: { ...ref, view: "frontal" as string | null }, alignment: al, angleIds, profile: squatProfile };
    const view = compareToReference(base);
    expect(view.all).toHaveLength(0);
    expect(view.setAside.every((s) => s.reason === "view_mismatch")).toBe(true);
    expect(compareToReference({ ...base, reference: { ...ref, view: null } }).setAside[0]!.reason).toBe("view_mismatch");

    const fuzzy = { ...al, pairs: al.pairs.map((p) => ({ ...p, athlete: p.athlete.map((a) => ({ ...a, uncertaintyMs: 90 })) })) };
    const u = compareToReference({ ...base, reference: { ...ref, view: "sagittal" }, alignment: fuzzy });
    expect(u.all).toHaveLength(0);
    expect(u.setAside.every((s) => s.reason === "uncertain_registration")).toBe(true);

    const partialSrc: VisionSource = { ...ref.source, frames: ref.source.frames.map((f) => ({ ...f, framing: "partial" as const })) };
    const pf = compareToReference({ ...base, reference: { ...ref, source: partialSrc, view: "sagittal" } });
    expect(pf.all).toHaveLength(0);
    expect(pf.setAside.every((s) => s.reason === "partial_framing")).toBe(true);
  });

  it("only calls a difference a correction when a scoring criterion says so", () => {
    expect(relatedMetricIds("knee", squatProfile)).toContain("rep_min_joint_angle");
    expect(relatedMetricIds("hip", squatProfile)).toContain("thigh_angle_at_bottom_deg");
    expect(relatedMetricIds("trunk", null)).toContain("trunk_inclination_at_onset_deg");
    const ref = attempt([800, 1000, 1200], { depthScale: 0.55 });
    const al = alignAttempts(athlete.record, ref.record, { method: "real_time", family: "cyclic" });
    const cmp = compareToReference({ athlete: { ...athlete, view: "sagittal" }, reference: { ...ref, view: "sagittal" }, alignment: al, angleIds, profile: squatProfile });
    for (const d of cmp.all) {
      if (d.kind === "correction") {
        expect(d.criterion?.athleteStatus).toBe("not_met");
        expect(d.criterion?.referenceStatus).toBe("met");
      }
    }
    // With no scores there is nothing to call an error.
    const bare = compareToReference({ athlete: { ...athlete, score: null, view: "sagittal" }, reference: { ...ref, score: null, view: "sagittal" }, alignment: al, angleIds, profile: squatProfile });
    expect(bare.all.every((d) => d.kind === "difference")).toBe(true);
  });
});

// ── Correction ghost ──────────────────────────────────────────────────────────

describe("correction ghost", () => {
  it("changes one thing, keeps the rest of the athlete's pose and hits the criterion's target", () => {
    const mid = attempt([800], { depthScale: 0.7 });
    expect(mid.score!.coaching?.primaryCorrection?.criterionId).toBe("squat.depth");
    const r = buildCorrectionGhost({ source: mid.source, record: mid.record, score: mid.score, profile: squatProfile });
    expect(r.available).toBe(true);
    if (!r.available) return;
    expect(r.criterionId).toBe("squat.depth");
    expect(r.fromValue).toBeGreaterThan(20);
    expect(r.toValue).toBe(0);
    expect(r.caption).toMatch(/Not a recorded movement/);
    const own = pointsAt(mid.source, r.tMs);
    const px = (n: string) => ({ x: r.points[n]!.x * 1080, y: r.points[n]!.y * 1920 });
    // Below the knee nothing moved.
    for (const n of ["left_knee", "left_ankle", "left_heel", "left_foot_index"]) {
      expect(px(n).x).toBeCloseTo(own[n]!.x, 3);
      expect(px(n).y).toBeCloseTo(own[n]!.y, 3);
    }
    // The thigh now sits at the target: parallel to the floor, within half a degree.
    const hip = px("left_hip");
    const knee = px("left_knee");
    const thighDeg = (Math.atan2(knee.y - hip.y, Math.abs(knee.x - hip.x)) * 180) / Math.PI;
    expect(Math.abs(thighDeg - r.toValue)).toBeLessThanOrEqual(0.5);
    // Segment lengths are the athlete's own.
    expect(dist(px("left_hip"), px("left_knee"))).toBeCloseTo(dist(own.left_hip!, own.left_knee!), 3);
    const track = buildCorrectionTrack(r);
    expect(track.at(r.tMs).pose).not.toBeNull();
    expect(track.at(r.tMs + r.holdMs + 1).pose).toBeNull();
  });

  it("says why when there's nothing to correct", () => {
    const withheld = attempt([800], { depthScale: 0.45 });
    const r = buildCorrectionGhost({ source: withheld.source, record: withheld.record, score: withheld.score, profile: squatProfile });
    expect(r.available).toBe(false);
    if (!r.available) expect(r.reason).toMatch(/No correction was assigned/);
    expect(buildCorrectionGhost({ source: athlete.source, record: null, score: null, profile: squatProfile }).available).toBe(false);
  });
});

// ── Reference choice and provenance ───────────────────────────────────────────

describe("choosing a reference", () => {
  const subject: GhostSubject = { repId: "s", capturedAt: "2026-12-10T10:00:00Z", sessionId: "A", movementId: "squat", challengeId: null, arenaGame: null, cameraAngle: "side", retryOfRepId: null };
  const c = (p: Partial<GhostCandidate>): GhostCandidate => ({ repId: "x", capturedAt: "2026-12-01T00:00:00Z", sessionId: "B", movementId: "squat", challengeId: null, arenaGame: null, cameraAngle: "side", hasVideo: true, storedScore: 70, confidenceLevel: "high", requiresCoachReview: false, retryOfRepId: null, ...p });

  it("compares only the same movement, game and camera view with video", () => {
    expect(isComparable(subject, c({}))).toBe(true);
    expect(isComparable(subject, c({ repId: "s" }))).toBe(false);
    expect(isComparable(subject, c({ cameraAngle: "front" }))).toBe(false);
    expect(isComparable(subject, c({ hasVideo: false }))).toBe(false);
    expect(isComparable(subject, c({ arenaGame: "flight" }))).toBe(false);
  });

  it("personal best skips low confidence and reviews, and ties go to the newest", () => {
    const list = [c({ repId: "a", storedScore: 90, confidenceLevel: "low" }), c({ repId: "b", storedScore: 88, requiresCoachReview: true }), c({ repId: "c", storedScore: 80 }), c({ repId: "d", storedScore: 80, capturedAt: "2026-12-05T00:00:00Z" })];
    expect(pickPersonalBest(subject, list)?.repId).toBe("d");
    expect(pickPersonalBest(subject, [c({ storedScore: null })])).toBeNull();
  });

  it("previous attempt is the retried one, else the last earlier one, same session first", () => {
    const list = [c({ repId: "old", capturedAt: "2026-12-09T00:00:00Z", sessionId: "B" }), c({ repId: "same", capturedAt: "2026-12-08T00:00:00Z", sessionId: "A" }), c({ repId: "later", capturedAt: "2026-12-11T00:00:00Z" })];
    expect(pickPreviousAttempt(subject, list)?.repId).toBe("same");
    expect(pickPreviousAttempt({ ...subject, retryOfRepId: "old" }, list)?.repId).toBe("old");
  });

  it("starts each mode on the reference the plan names, and React on round timings", () => {
    expect(defaultGhostKind("just-lift", { viewer: "athlete", hasBeats: false })).toBe("personal_best");
    expect(defaultGhostKind("apocalyptic", { viewer: "athlete", hasBeats: false })).toBe("previous_attempt");
    expect(defaultGhostKind("perfect-rep", { viewer: "coach", hasBeats: false })).toBe("coach");
    expect(defaultGhostKind("beat-drop", { viewer: "athlete", hasBeats: true })).toBe("rhythm");
    expect(defaultGhostKind("react", { viewer: "athlete", hasBeats: false })).toBeNull();
    expect(ghostKindsFor("react")).toEqual([]);
    expect(ghostKindsFor("beat-drop")[0]).toBe("rhythm");
  });

  it("builds a full session with provenance and limitations, and refuses a benchmark", () => {
    const ref = attempt([600, 600, 600], { mirror: true });
    const s = buildGhostSession({
      kind: "personal_best",
      athlete,
      reference: { attempt: ref, meta: { repId: "r1", capturedAt: "2026-12-01T00:00:00Z", permission: "own_attempt" } },
      method: "phase",
      anchor: "hips",
      angleIds: anglesForProfile(squatProfile),
    });
    expect(s.available).toBe(true);
    if (s.available) {
      expect(s.track.mirrored).toBe(true);
      expect(s.provenance.mirrored).toBe(true);
      expect(s.provenance.referenceRepId).toBe("r1");
      expect(s.provenance.poseModel).toBe("stick 1");
      expect(s.provenance.limitations.join(" ")).toMatch(/Phase-matched/);
      expect(s.provenance.limitations.join(" ")).toMatch(/mirrored/);
      expect(s.provenanceText).toBe(provenanceLine(s.provenance));
      expect(s.provenanceText).toMatch(/^Ghost: Personal best · Your own attempt · 2026-12-01/);
    }
    expect(buildGhostSession({ kind: "benchmark", athlete, method: "real_time", anchor: "hips", angleIds: [] }).available).toBe(false);
    expect(buildGhostSession({ kind: "personal_best", athlete, method: "real_time", anchor: "hips", angleIds: [] }).available).toBe(false);
  });

  it("compares React attempts by round from the game clock", () => {
    const cmp = compareReactAttempts(
      [
        { status: "valid", delayMs: 1000, reactionMs: 250 },
        { status: "false_start", delayMs: 900 },
        { status: "valid", delayMs: 1200, reactionMs: 270 },
      ],
      [
        { status: "valid", delayMs: 1100, reactionMs: 300 },
        { status: "valid", delayMs: 1500, reactionMs: 280 },
      ],
    );
    expect(cmp.rows[0]!.diffMs).toBe(-50);
    expect(cmp.rows[1]!.current).toBe("false_start");
    expect(cmp.rows[1]!.diffMs).toBeNull();
    expect(cmp.rows[2]!.reference).toBeNull();
    expect(cmp.medianDiffMs).toBe(260 - 290);
  });
});

// ── Scene and visual regression ───────────────────────────────────────────────

describe("ghost in the Vanta Vision scene", () => {
  const ref = attempt([600, 600, 600], { depthScale: 0.55 });
  const s = buildGhostSession({ kind: "personal_best", athlete, reference: { attempt: ref, meta: { repId: "r1", capturedAt: "2026-12-01T00:00:00Z", permission: "own_attempt" } }, method: "real_time", anchor: "hips", angleIds: anglesForProfile(squatProfile) });
  if (!s.available) throw new Error(s.reason);
  const ghost = { track: s.track, opacity: 0.4, deviations: s.comparison!.largest.filter((d) => d != null), provenance: s.provenanceShort };
  const base = { source: athlete.source, record: athlete.record, score: athlete.score, mode: "just-lift" as const, layers: DEFAULT_LAYERS, angleIds: anglesForProfile(squatProfile), ghost };

  it("offers the ghost layer only with a reference, and not in React", () => {
    expect(layerAvailability({ source: athlete.source, record: athlete.record, mode: "just-lift" }).find((l) => l.id === "ghost")!.unavailable).toMatch(/Pick a reference/);
    expect(layerAvailability({ source: athlete.source, record: athlete.record, mode: "just-lift", ghost }).find((l) => l.id === "ghost")!.unavailable).toBeUndefined();
    expect(layerAvailability({ source: athlete.source, record: athlete.record, mode: "react", ghost }).find((l) => l.id === "ghost")!.unavailable).toMatch(/round timings/);
  });

  it("draws translucent ghost lines, names the reference in the readout and can be switched off", () => {
    const t = athlete.record.reps[0]!.startMs + 1100;
    const scene = buildScene(base, t);
    const lines = scene.primitives.filter((p) => p.kind === "segment" && "alpha" in p && p.alpha === 0.4);
    expect(lines.length).toBeGreaterThanOrEqual(GHOST_DRAW_LINES.length - 2);
    expect(scene.ghost).toMatchObject({ shown: true });
    expect(scene.hud.lines[0]).toEqual({ label: "Ghost", value: s.provenanceShort });
    expect(s.provenanceShort).toBe("Personal best · 2026-12-01 · real time");
    const off = buildScene({ ...base, layers: { ...DEFAULT_LAYERS, ghost: false } }, t);
    expect(off.ghost).toBeNull();
    expect(off.hud.lines.some((l) => l.label === "Ghost")).toBe(false);
    // Opacity is clamped so the ghost never disappears or turns solid by accident.
    const faint = buildScene({ ...base, ghost: { ...ghost, opacity: 0 } }, t);
    expect(faint.primitives.some((p) => "alpha" in p && p.alpha === 0.1)).toBe(true);
  });

  it("matches the recorded ghost drawing for a synthetic squat", () => {
    const frames = [0, 1, 2].map((i) => {
      const t = athlete.record.reps[i]!.startMs + 1100;
      const sc = buildScene(base, t);
      return sc.primitives
        .filter((p) => p.kind === "segment" && "alpha" in p && p.alpha === 0.4)
        .map((p) => (p.kind === "segment" ? [Math.round(p.a.x * 1080), Math.round(p.a.y * 1920), Math.round(p.b.x * 1080), Math.round(p.b.y * 1920), p.dashed ? 1 : 0] : null));
    });
    expect(frames).toMatchSnapshot();
  });
  it("draws the ghost translucent and the reference line in the readout on the canvas exports use", () => {
    const alphas: number[] = [];
    const texts: string[] = [];
    let alpha = 1;
    const ctx = new Proxy({} as Record<string, unknown>, {
      get(target, prop: string) {
        if (prop === "globalAlpha") return alpha;
        if (prop in target) return target[prop];
        if (prop === "measureText") return (t: string) => ({ width: t.length * 7 });
        if (prop === "fillText") return (t: string) => texts.push(t);
        if (prop === "stroke") return () => alphas.push(alpha);
        return () => undefined;
      },
      set(target, prop: string, v) {
        if (prop === "globalAlpha") alpha = v as number;
        else target[prop] = v;
        return true;
      },
    }) as unknown as Ctx2D;
    const scene = buildScene(base, athlete.record.reps[0]!.startMs + 1100);
    drawSceneOverlay(ctx, scene, { x: 0, y: 0, w: 1080, h: 1920 });
    drawHudPanel(ctx, scene.hud, { x: 0, y: 1500, w: 1080, h: 400 });
    expect(alphas).toContain(0.4);
    expect(alpha).toBe(1);
    // Fits a narrow panel too: shortened with an ellipsis rather than cut off.
    expect(texts.some((t) => t.includes("Personal best"))).toBe(true);
    const narrow: string[] = [];
    const nctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, prop: string) => (prop === "measureText" ? (t: string) => ({ width: t.length * 20 }) : prop === "fillText" ? (t: string) => narrow.push(t) : () => undefined),
      set: () => true,
    }) as unknown as Ctx2D;
    drawHudPanel(nctx, scene.hud, { x: 0, y: 0, w: 1080, h: 200 });
    const g = narrow.find((t) => t.startsWith("Personal"))!;
    expect(g.endsWith("…")).toBe(true);
    expect(g.length * 20).toBeLessThanOrEqual(1080 - 60 - 330);
  });
});
