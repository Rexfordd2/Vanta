import { describe, expect, it } from "vitest";
import fixture from "./fixtures/reaction-trial-v1.json";
import {
  REACTION_TRIAL_RULES_VERSION,
  createReactionTrial,
  sanitizeTrialOutcome,
  summarizeTrials,
  type TrialDirection,
  type TrialKind,
  type TrialOutcome,
  type TrialRules,
  type TrialSummary,
} from "@/lib/capture/reaction-trial";

/**
 * Shared body reaction trial cases. The same fixture file and this same
 * expander run in Vanta and GameSpeed, so both apps judge a trial the same way.
 * Synthetic reads only: these check the rules, not real-world accuracy.
 */

type Range = [number, number];
type FixtureEvent = { readAtMs: number; startedAtMs?: number; direction: TrialDirection; confidence?: number };
type FixtureCase = {
  name: string;
  rules?: TrialRules;
  kind?: TrialKind;
  cue?: TrialDirection;
  readsEveryMs?: number;
  mediaLagMs?: number;
  cueAtMs?: number;
  cueMediaTimeS?: number;
  endMs?: number;
  notNeutral?: Range[];
  lost?: Range[];
  low?: Range[];
  skipReads?: Range[];
  interruptAtMs?: number;
  events: FixtureEvent[];
  expect: TrialOutcome;
};

const inRange = (t: number, ranges: Range[] | undefined) => (ranges ?? []).some(([a, b]) => t >= a && t <= b);

export function runTrialCase(raw: FixtureCase): TrialOutcome | null {
  const d = fixture.defaults as Required<Pick<FixtureCase, "rules" | "kind" | "cue" | "readsEveryMs" | "mediaLagMs" | "cueAtMs" | "endMs">>;
  const c = { ...d, ...raw };
  const trial = createReactionTrial({ kind: c.kind, cue: c.cue, rules: c.rules });
  const reads: number[] = [];
  for (let t = 0; t <= c.endMs; t += c.readsEveryMs) if (!inRange(t, c.skipReads)) reads.push(t);
  const media = (t: number) => Math.round(((t - c.mediaLagMs) / 1000) * 1000) / 1000;
  let presented = false;
  let interrupted = false;
  for (const t of reads) {
    if (!presented && t > c.cueAtMs) {
      const before = reads.filter((r) => r <= c.cueAtMs).pop() ?? 0;
      trial.present({
        atMs: c.cueAtMs,
        mediaTimeS: c.cueMediaTimeS ?? media(before),
        neutral: !inRange(c.cueAtMs, c.notNeutral),
      });
      presented = true;
    }
    if (c.interruptAtMs != null && !interrupted && t >= c.interruptAtMs) {
      trial.interrupt();
      interrupted = true;
    }
    const e = c.events.find((row) => row.readAtMs === t);
    trial.feed({
      nowMs: t,
      mediaTimeS: media(t),
      trackingQuality: inRange(t, c.lost) ? "lost" : inRange(t, c.low) ? "low" : "good",
      neutral: !inRange(t, c.notNeutral),
      event: e ? { direction: e.direction, startedAtMs: e.startedAtMs ?? t, confidence: e.confidence ?? 0.9 } : null,
    });
  }
  trial.tick(c.endMs);
  return trial.outcome();
}

describe(`body reaction trials (${REACTION_TRIAL_RULES_VERSION}, shared cases)`, () => {
  it("uses the rules version the fixture was written for", () => {
    expect(fixture.rulesVersion).toBe(REACTION_TRIAL_RULES_VERSION);
  });

  for (const row of fixture.cases as FixtureCase[]) {
    it(row.name, () => {
      expect(runTrialCase(row)).toEqual(row.expect);
    });
  }

  for (const row of fixture.summaries as Array<{ name: string; kind: TrialKind; outcomes: TrialOutcome[]; expect: TrialSummary }>) {
    it(`summary: ${row.name}`, () => {
      expect(summarizeTrials(row.outcomes, row.kind)).toEqual(row.expect);
    });
  }

  it("every fixture event read time is a real read", () => {
    for (const row of fixture.cases as FixtureCase[]) {
      const every = row.readsEveryMs ?? fixture.defaults.readsEveryMs;
      for (const e of row.events) expect(e.readAtMs % every, row.name).toBe(0);
    }
  });

  const steadyReads = (trial: ReturnType<typeof createReactionTrial>, fromMs: number, toMs: number) => {
    for (let t = fromMs; t < toMs; t += 33) {
      trial.feed({ nowMs: t, mediaTimeS: (t - 50) / 1000, trackingQuality: "good", neutral: true, event: null });
    }
  };

  it("an outcome, once decided, does not change", () => {
    const trial = createReactionTrial({ kind: "choice", cue: "left", rules: fixture.defaults.rules });
    trial.present({ atMs: 1000, mediaTimeS: 0.95, neutral: true });
    steadyReads(trial, 1033, 1300);
    const first = trial.feed({ nowMs: 1300, mediaTimeS: 1.25, trackingQuality: "good", neutral: false, event: { direction: "left", startedAtMs: 1300, confidence: 0.9 } });
    expect(first).toEqual({ status: "valid", responseMs: 300, direction: "left" });
    expect(trial.feed({ nowMs: 1333, mediaTimeS: 1.28, trackingQuality: "lost", neutral: true, event: null })).toEqual(first);
    expect(trial.interrupt()).toEqual(first);
    expect(trial.tick(9_999)).toEqual(first);
  });

  it("a simple trial accepts a move in any direction", () => {
    const simple = createReactionTrial({ kind: "simple", cue: "left", rules: fixture.defaults.rules });
    simple.present({ atMs: 0, mediaTimeS: 0, neutral: true });
    steadyReads(simple, 33, 300);
    expect(simple.feed({ nowMs: 300, mediaTimeS: 0.25, trackingQuality: "good", neutral: false, event: { direction: "right", startedAtMs: 300, confidence: 0.9 } }))
      .toEqual({ status: "valid", responseMs: 300, direction: "right" });
  });

  it("a camera that stops sending reads after the cue is a frame gap, not a miss", () => {
    const trial = createReactionTrial({ kind: "choice", cue: "right", rules: fixture.defaults.rules });
    trial.present({ atMs: 1000, mediaTimeS: 0.95, neutral: true });
    steadyReads(trial, 1033, 1100);
    expect(trial.tick(1150)).toBeNull();
    expect(trial.tick(1300)).toEqual({ status: "frame_gap", gapMs: 201 });
  });

  it("a quiet camera after the window has passed is still a miss", () => {
    const trial = createReactionTrial({ kind: "choice", cue: "right", rules: fixture.defaults.rules });
    trial.present({ atMs: 0, mediaTimeS: 0, neutral: true });
    steadyReads(trial, 33, 2050);
    expect(trial.outcome()).toEqual({ status: "missed" });
  });

  it("refuses malformed reports and keeps well-formed ones", () => {
    for (const row of fixture.cases as FixtureCase[]) expect(sanitizeTrialOutcome(row.expect)).toEqual(row.expect);
    expect(sanitizeTrialOutcome({ status: "valid", responseMs: -5, direction: "left" })).toBeNull();
    expect(sanitizeTrialOutcome({ status: "valid", responseMs: 300, direction: "sideways" })).toBeNull();
    expect(sanitizeTrialOutcome({ status: "false_start", reason: "because" })).toBeNull();
    expect(sanitizeTrialOutcome({ status: "great" })).toBeNull();
    expect(sanitizeTrialOutcome(null)).toBeNull();
  });
});
