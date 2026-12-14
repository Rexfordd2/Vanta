/**
 * Lines up an athlete's attempt with a reference attempt by movement events (rep
 * start, bottom, end, take-off, landing, direction change), never by guessing.
 *
 * Two methods:
 * - real time: the reference plays at its own speed from a shared event, so any
 *   timing difference shows as the ghost running ahead or behind;
 * - phase: the reference is stretched between matched events so positions line up
 *   phase by phase. Because that hides timing, the real durations of both attempts
 *   are always reported beside it.
 */

import type { EventKind, MeasurementRecord, RepRecord } from "@/lib/measurement/types";
import type { MeasurementFamily } from "@/lib/measurement/profile-types";

export type AlignmentMethod = "real_time" | "phase";

export interface AlignAnchor {
  /** Stable key shared by both attempts, e.g. "rep1.bottom" or "takeoff". */
  key: string;
  label: string;
  tMs: number;
  uncertaintyMs: number;
  estimate: boolean;
  /**
   * Whether joint angles are compared here. Rep start and finish are where a
   * threshold was crossed mid-motion, so they line attempts up but aren't a
   * position worth comparing; the bottom and discrete events are.
   */
  compare?: boolean;
}

const PHASE_ORDER_LABEL: Record<string, string> = { start: "start", bottom: "bottom", end: "finish" };

function repBottom(record: MeasurementRecord, rep: RepRecord): { tMs: number; uncertaintyMs: number; estimate: boolean } | null {
  const e = record.events.find((x) => x.kind === "rep_bottom" && x.timestampMs >= rep.startMs && x.timestampMs <= rep.endMs);
  return e ? { tMs: e.timestampMs, uncertaintyMs: e.uncertaintyMs, estimate: e.estimate } : null;
}

/** Anchors for one rep: start, bottom (when detected) and end. */
export function repAnchors(record: MeasurementRecord, repIndex: number, keyRep = repIndex): AlignAnchor[] {
  const rep = record.reps[repIndex];
  if (!rep) return [];
  const half = record.source.sampleRateHz > 0 ? 500 / record.source.sampleRateHz : 17;
  const k = `rep${keyRep + 1}`;
  const out: AlignAnchor[] = [{ key: `${k}.start`, label: `Rep ${keyRep + 1} ${PHASE_ORDER_LABEL.start}`, tMs: rep.startMs, uncertaintyMs: half, estimate: false, compare: false }];
  const b = repBottom(record, rep);
  if (b) out.push({ key: `${k}.bottom`, label: `Rep ${keyRep + 1} ${PHASE_ORDER_LABEL.bottom}`, ...b, compare: true });
  out.push({ key: `${k}.end`, label: `Rep ${keyRep + 1} ${PHASE_ORDER_LABEL.end}`, tMs: rep.endMs, uncertaintyMs: half, estimate: false, compare: false });
  return out;
}

const EVENT_ANCHORS: Partial<Record<EventKind, string>> = {
  movement_onset: "Movement start",
  takeoff: "Take-off",
  landing: "Landing",
  stabilized: "Stable",
  direction_change: "Change of direction",
  stop: "Stop",
  foot_contact_start: "Foot contact",
};

/** Anchors from discrete events, numbered when an event repeats (contacts, cuts). */
export function eventAnchors(record: MeasurementRecord): AlignAnchor[] {
  const count = new Map<string, number>();
  const out: AlignAnchor[] = [];
  for (const e of [...record.events].sort((a, b) => a.timestampMs - b.timestampMs)) {
    const label = EVENT_ANCHORS[e.kind];
    if (!label) continue;
    const n = (count.get(e.kind) ?? 0) + 1;
    count.set(e.kind, n);
    out.push({ key: `${e.kind}${n}`, label: n > 1 ? `${label} ${n}` : label, tMs: e.timestampMs, uncertaintyMs: e.uncertaintyMs, estimate: e.estimate, compare: true });
  }
  return out;
}

/** The event a real-time alignment starts from, by movement family. */
export function defaultAnchorKind(family: MeasurementFamily | null): EventKind | "rep_start" {
  switch (family) {
    case "cyclic":
      return "rep_start";
    case "jump":
      return "takeoff";
    case "landing":
      return "landing";
    case "direction_change":
      return "direction_change";
    case "deceleration":
      return "stop";
    default:
      return "movement_onset";
  }
}

export interface SegmentTiming {
  label: string;
  athleteMs: number;
  referenceMs: number;
  /** athlete − reference. */
  diffMs: number;
  /** Combined event uncertainty, ms; a difference inside it isn't a real difference. */
  uncertaintyMs: number;
}

export interface AlignmentPair {
  athlete: AlignAnchor[];
  reference: AlignAnchor[];
  /** Athlete span this pair covers (rep span, or the whole attempt for discrete events). */
  spanMs: [number, number];
}

export interface GhostAlignment {
  method: AlignmentMethod;
  /** What the alignment starts from, in words. */
  anchorLabel: string;
  pairs: AlignmentPair[];
  /** Real durations between matched events, whichever method is used. */
  timing: SegmentTiming[];
  /** Why the alignment couldn't be made, when it couldn't. */
  unavailable?: string;
}

/**
 * Pairs the attempts' anchors. Rep-based movements pair rep i with reference rep i, or
 * every athlete rep with one reference rep when `referenceRep` is given. Other
 * movements pair matching events.
 */
export function alignAttempts(
  athlete: MeasurementRecord,
  reference: MeasurementRecord,
  opts: { method: AlignmentMethod; family: MeasurementFamily | null; referenceRep?: number | null },
): GhostAlignment {
  const anchorKind = defaultAnchorKind(opts.family);
  const pairs: AlignmentPair[] = [];
  if (anchorKind === "rep_start") {
    if (athlete.reps.length === 0 || reference.reps.length === 0) {
      return { method: opts.method, anchorLabel: "Rep start", pairs: [], timing: [], unavailable: "Reps weren't detected in both attempts, so they can't be lined up." };
    }
    for (let i = 0; i < athlete.reps.length; i++) {
      const j = opts.referenceRep ?? i;
      if (j >= reference.reps.length) break;
      const a = repAnchors(athlete, i);
      const r = repAnchors(reference, j, i);
      const common = a.filter((x) => r.some((y) => y.key === x.key)).map((x) => x.key);
      pairs.push({
        athlete: a.filter((x) => common.includes(x.key)),
        reference: r.filter((x) => common.includes(x.key)),
        spanMs: [athlete.reps[i].startMs, athlete.reps[i].endMs],
      });
    }
  } else {
    const a = eventAnchors(athlete);
    const r = eventAnchors(reference);
    const common = a.filter((x) => r.some((y) => y.key === x.key)).map((x) => x.key);
    const startKey = `${anchorKind}1`;
    if (!common.includes(startKey) && common.length === 0) {
      return { method: opts.method, anchorLabel: EVENT_ANCHORS[anchorKind as EventKind] ?? "Movement start", pairs: [], timing: [], unavailable: "The two attempts share no detected movement event to line up on." };
    }
    // Put the preferred start event first so real-time alignment uses it.
    const ordered = common.includes(startKey) ? [startKey, ...common.filter((k) => k !== startKey)] : common;
    const pick = (list: AlignAnchor[]) => ordered.map((k) => list.find((x) => x.key === k)!).filter(Boolean);
    pairs.push({ athlete: pick(a), reference: pick(r), spanMs: [0, athlete.source.video.durationMs] });
  }
  const label = anchorKind === "rep_start" ? (opts.referenceRep != null ? `Start of each rep, against reference rep ${opts.referenceRep + 1}` : "Start of each rep") : (pairs[0]?.athlete[0]?.label ?? "Movement start");
  return { method: opts.method, anchorLabel: label, pairs, timing: segmentTimings(pairs) };
}

/** Real durations between consecutive matched anchors, by time order. */
export function segmentTimings(pairs: readonly AlignmentPair[]): SegmentTiming[] {
  const out: SegmentTiming[] = [];
  for (const p of pairs) {
    const order = p.athlete.map((a, i) => ({ a, r: p.reference[i] })).sort((x, y) => x.a.tMs - y.a.tMs);
    for (let i = 1; i < order.length; i++) {
      const a0 = order[i - 1];
      const a1 = order[i];
      const athleteMs = a1.a.tMs - a0.a.tMs;
      const referenceMs = a1.r.tMs - a0.r.tMs;
      out.push({
        label: `${a0.a.label} → ${a1.a.label.replace(/^Rep \d+ /, "")}`,
        athleteMs,
        referenceMs,
        diffMs: athleteMs - referenceMs,
        uncertaintyMs: a0.a.uncertaintyMs + a1.a.uncertaintyMs + a0.r.uncertaintyMs + a1.r.uncertaintyMs,
      });
    }
  }
  return out;
}

/** How far outside a rep the ghost keeps following it, ms. */
export const ALIGN_PAD_MS = 300;

function pairFor(al: GhostAlignment, tMs: number): AlignmentPair | null {
  let best: AlignmentPair | null = null;
  let bestD = Infinity;
  for (const p of al.pairs) {
    const [s, e] = p.spanMs;
    const d = tMs < s ? s - tMs : tMs > e ? tMs - e : 0;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best && bestD <= ALIGN_PAD_MS ? best : null;
}

/**
 * Reference media time to show at an athlete media time, or null where the
 * attempts aren't lined up (between distant reps, outside matched events).
 */
export function referenceTimeAt(al: GhostAlignment, tMs: number): number | null {
  const p = pairFor(al, tMs);
  if (!p || p.athlete.length === 0) return null;
  if (al.method === "real_time" || p.athlete.length === 1) {
    const a = p.athlete[0];
    const r = p.reference[0];
    return r.tMs + (tMs - a.tMs);
  }
  const order = p.athlete.map((a, i) => ({ a: a.tMs, r: p.reference[i].tMs })).sort((x, y) => x.a - y.a);
  // Stretch inside matched events; outside them, run at the reference's own speed.
  if (tMs <= order[0].a) return order[0].r + (tMs - order[0].a);
  const last = order[order.length - 1];
  if (tMs >= last.a) return last.r + (tMs - last.a);
  for (let i = 1; i < order.length; i++) {
    const s = order[i - 1];
    const e = order[i];
    if (tMs <= e.a) {
      const span = e.a - s.a;
      return span > 0 ? s.r + ((tMs - s.a) / span) * (e.r - s.r) : s.r;
    }
  }
  return null;
}

/** Shifts every pair so a reference rep lands on beats: used for the rhythm ghost. */
export function beatAlignment(athlete: MeasurementRecord, reference: MeasurementRecord, referenceRep: number, beats: readonly number[]): GhostAlignment {
  const refRep = reference.reps[referenceRep];
  const refBottom = refRep ? repBottom(reference, refRep) : null;
  if (!refRep || !refBottom || beats.length === 0) {
    return { method: "real_time", anchorLabel: "Beat", pairs: [], timing: [], unavailable: beats.length === 0 ? "No beat times on this video's clock." : "The reference rep has no detected bottom to put on the beat." };
  }
  const pairs: AlignmentPair[] = [];
  const timing: SegmentTiming[] = [];
  athlete.reps.forEach((rep, i) => {
    const b = repBottom(athlete, rep);
    if (!b) return;
    let beat = beats[0];
    for (const x of beats) if (Math.abs(x - b.tMs) < Math.abs(beat - b.tMs)) beat = x;
    pairs.push({
      athlete: [{ key: `rep${i + 1}.beat`, label: `Rep ${i + 1} beat`, tMs: beat, uncertaintyMs: 0, estimate: false, compare: true }],
      reference: [{ key: `rep${i + 1}.beat`, label: `Rep ${i + 1} beat`, tMs: refBottom.tMs, uncertaintyMs: refBottom.uncertaintyMs, estimate: refBottom.estimate }],
      spanMs: [rep.startMs, rep.endMs],
    });
    timing.push({ label: `Rep ${i + 1} bottom vs beat`, athleteMs: b.tMs - beat, referenceMs: 0, diffMs: b.tMs - beat, uncertaintyMs: b.uncertaintyMs });
  });
  return { method: "real_time", anchorLabel: `Reference rep ${referenceRep + 1} with its bottom on each beat`, pairs, timing };
}
