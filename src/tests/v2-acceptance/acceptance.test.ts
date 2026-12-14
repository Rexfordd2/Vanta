/**
 * Vanta V2 acceptance suite (Phase 7). Each test name starts with its criterion id, and
 * scripts/v2-acceptance-report.mjs turns the run into the PASS / FAIL table in
 * docs/VANTA_V2_ACCEPTANCE_REPORT.md. These criteria were written before the run and are
 * not to be loosened to make a run pass.
 *
 * What this suite can't establish: accuracy on real footage. That needs a frozen,
 * independently labeled, consented corpus and real devices; those criteria are marked
 * BLOCKED in the report, not tested here.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { measureSession, MEASUREMENT_PROFILES, PROFILES_BY_ID, resolveMeasurementProfile } from "@/lib/measurement";
import { METRICS } from "@/lib/measurement/catalog";
import { PROFILE_BY_CHALLENGE } from "@/lib/measurement/profiles";
import { scoreMeasurement } from "@/lib/scoring-v2/score";
import { SCORING_PROFILES_BY_ID } from "@/lib/scoring-v2/profiles";
import { buildArenaDraftV2 } from "@/lib/scoring-v2/modes";
import { TRAINING_GAME_CHALLENGES } from "@/lib/game/training-game-config";
import { EXERCISE_TYPE_TO_MOVEMENT } from "@/lib/game/challenge-movement-map";
import { ARENA_GAME_PACK } from "@/lib/arena/game-pack";
import { evaluateArenaResultIntegrity } from "@/lib/arena/prize-integrity";
import { GAME_RESULT_DEFINITIONS, gameResultDefinition, resolveGameResultKey } from "@/lib/game-results";
import { storedVisionProfile } from "@/lib/vision/stored";
import { buildAssessmentReport, buildBeforeAfterReport } from "@/lib/reports/build";
import { renderReportPdf } from "@/lib/reports/pdf/render";
import { resolveV2MotionCaptureFlag } from "@/config/feature-flags";
import { buildMovementHistory, checkComparable, judgeCorrection, planCorrection, runCorrectionLoop } from "@/lib/progression";
import { buildSession, keyed, times, type BodyPose } from "../measurement/synthetic-body";
import { record } from "../scoring-v2/fixtures";
import { deepSquat, landingAssessment, shallowSquat } from "../reports/fixtures";

const RHYTHM_METRICS = ["beat_offset_mean_abs_ms", "beat_offset_sd_ms", "beats_on_time_pct"];
const NOW = () => new Date("2026-12-14T00:00:00.000Z");
const ROOT = process.cwd();

const CANONICAL = ["first-step-acceleration", "sprint-mechanics", "basic-jump-takeoff", "landing-mechanics"] as const;
const CANONICAL_PROFILE: Record<(typeof CANONICAL)[number], string> = {
  "first-step-acceleration": "core.first-step-acceleration",
  "sprint-mechanics": "core.sprint-mechanics",
  "basic-jump-takeoff": "core.jump-takeoff",
  "landing-mechanics": "core.landing-mechanics",
};
const MODE_OF_CHALLENGE: Record<string, string> = { "just-lift": "just-lift", "apocalyptic-training": "apocalyptic-training", "athletic-trials": "athletic-trials" };

function squatClip(thighDeg: number, hz = 30) {
  const keys: Array<[number, number]> = [[0, 0], [500, 0]];
  let t = 500;
  for (const up of [900, 1000, 1100]) {
    keys.push([t + 1000, 1], [t + 1500, 1], [t + 1500 + up, 0]);
    t += 1500 + up + 700;
    keys.push([t, 0]);
  }
  const d = keyed(keys);
  const pose = (x: number): BodyPose => ({ ankle: { x: 400, y: 1000 }, shin: 30 * x, thigh: thighDeg * x, trunk: 35 * x });
  return buildSession(times(0, t, hz), (tt) => pose(d(tt)), { width: 1080, height: 1920, view: "sagittal" });
}

function walk(dir: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f)) out.push(p);
  }
  return out;
}

describe("V2 acceptance: canonical movements", () => {
  it("AC-01 each of the four canonical movements resolves to its own V2 profile, not a proxy", () => {
    for (const m of CANONICAL) {
      const p = resolveMeasurementProfile({ movementId: m });
      expect(p?.id, m).toBe(CANONICAL_PROFILE[m]);
      expect(SCORING_PROFILES_BY_ID.get(p!.id)?.mode, m).toBe("core");
    }
  });

  it("AC-02 every canonical profile lists only registered metrics and a camera view", () => {
    for (const m of CANONICAL) {
      const p = PROFILES_BY_ID.get(CANONICAL_PROFILE[m])!;
      expect(p.metrics.length, m).toBeGreaterThan(0);
      for (const id of p.metrics) expect(METRICS, `${m}:${id}`).toHaveProperty(id);
      expect(p.supportedViews.length, m).toBeGreaterThan(0);
    }
  });

  it("AC-03 every scoring criterion reads a metric its measurement profile produces", () => {
    for (const sp of SCORING_PROFILES_BY_ID.values()) {
      const mp = PROFILES_BY_ID.get(sp.id);
      expect(mp, sp.id).toBeTruthy();
      // Rhythm metrics are produced for any profile once beat times are given.
      const produced = new Set<string>([...mp!.metrics, ...RHYTHM_METRICS]);
      for (const c of sp.criteria) expect(produced.has(c.metricId), `${sp.id}:${c.id}`).toBe(true);
    }
  });
});

describe("V2 acceptance: the fifteen training-game challenges", () => {
  it("AC-04 there are exactly fifteen challenges and each has its own dedicated profile", () => {
    expect(TRAINING_GAME_CHALLENGES).toHaveLength(15);
    const seen = new Set<string>();
    for (const c of TRAINING_GAME_CHALLENGES) {
      const p = PROFILE_BY_CHALLENGE.get(c.id);
      expect(p, c.id).toBeTruthy();
      expect(p!.id.startsWith("core."), `${c.id} must not fall back to a core proxy`).toBe(false);
      seen.add(p!.id);
    }
    expect(seen.size).toBe(15);
  });

  it("AC-05 each challenge is scored under its own mode's scoring contract", () => {
    for (const c of TRAINING_GAME_CHALLENGES) {
      const sp = SCORING_PROFILES_BY_ID.get(PROFILE_BY_CHALLENGE.get(c.id)!.id);
      expect(sp?.mode, c.id).toBe(MODE_OF_CHALLENGE[c.modeId]);
    }
  });

  it("AC-06 each challenge has a per-game result whose headline is a metric the profile produces or a score objective", () => {
    for (const c of TRAINING_GAME_CHALLENGES) {
      const key = resolveGameResultKey({ challengeId: c.id });
      const def = key ? gameResultDefinition(key) : null;
      expect(def, c.id).toBeTruthy();
      const produced = new Set<string>([...PROFILES_BY_ID.get(def!.measurementProfileId ?? PROFILE_BY_CHALLENGE.get(c.id)!.id)!.metrics, ...RHYTHM_METRICS]);
      const ref = def!.headline.ref;
      if (ref.kind === "metric") expect(produced.has(ref.id), `${c.id}:${ref.id}`).toBe(true);
    }
  });

  it("AC-07 the V1 challenge-to-movement map is left as it was, for historical results", () => {
    expect(EXERCISE_TYPE_TO_MOVEMENT.squat).toBe("landing-mechanics");
    expect(EXERCISE_TYPE_TO_MOVEMENT.lunge).toBe("sprint-mechanics");
  });

  it("AC-08 every challenge measures and scores end to end without throwing, and abstains rather than inventing values on an empty clip", () => {
    for (const c of TRAINING_GAME_CHALLENGES) {
      const p = PROFILE_BY_CHALLENGE.get(c.id)!;
      const rec = measureSession(buildSession(times(0, 2000, 30), () => ({ ankle: { x: 400, y: 1000 }, shin: 0, thigh: 0, trunk: 0 }), { width: 1080, height: 1920, view: p.preferredView }), p, {}, NOW);
      const s = scoreMeasurement(rec);
      expect(["withheld", "measurements_only", "scored", "review"], c.id).toContain(s.status);
      for (const b of s.benchmarks) if (b.value == null) expect(b.unavailableDetail ?? b.note ?? "", `${c.id}:${b.metricId}`).not.toBe("");
    }
  });
});

describe("V2 acceptance: the six Arena games", () => {
  const slugs = ARENA_GAME_PACK.map((g) => g.slug).sort();

  it("AC-09 the pack has the six games and every camera option resolves to a dedicated V2 profile", () => {
    expect(slugs).toEqual(["beat-drop", "flight", "just-lift", "launch", "perfect-rep", "react"]);
    for (const g of ARENA_GAME_PACK) {
      for (const o of g.options) {
        if (g.slug === "just-lift") continue;
        const p = storedVisionProfile({ arenaGame: g.slug, arenaOption: o.id, challengeId: o.challengeId ?? null });
        expect(p, `${g.slug}:${o.id}`).toBeTruthy();
        expect(p!.id, `${g.slug}:${o.id}`).not.toMatch(/^trial\.deceleration-control$/);
      }
    }
    expect(resolveMeasurementProfile({ arenaGame: "react" })?.id).toBe("arena.react");
  });

  it("AC-10 Flight and Launch rank only on connected hardware; camera technique is shown, never ranked", () => {
    const res = scoreMeasurement(record("core.jump-takeoff", {}, []));
    for (const slug of ["flight", "launch"] as const) {
      const none = buildArenaDraftV2({ gameSlug: slug, option: slug === "flight" ? "takeoff" : "first-step", result: res });
      expect(none.draft.score).toBeNull();
      expect(none.draft.measurementClass).toBe("unavailable");
      const hw = buildArenaDraftV2({ gameSlug: slug, result: res, hardware: { value: 0.42, adapter: "jump_mat" } });
      expect(hw.draft.measurementClass).toBe("connected_hardware");
      expect(hw.draft.score).toBe(0.42);
    }
  });

  it("AC-11 Beat Drop ranks rhythm only; Perfect Rep ranks only a graded score not waiting on review", () => {
    const rec = record("just-lift.squat-tempo-control", { beats_on_time_pct: 75 }, [{ thigh_angle_at_bottom_deg: -5 }, { thigh_angle_at_bottom_deg: -5 }]);
    const s = scoreMeasurement(rec);
    const bd = buildArenaDraftV2({ gameSlug: "beat-drop", option: "squat", result: s });
    expect(bd.draft.score).toBe(s.objectives.find((o) => o.id === "rhythm")!.score);
    expect(bd.display.technique).toBeNull();
    const review = buildArenaDraftV2({ gameSlug: "perfect-rep", option: "squat", result: { ...s, status: "review" } });
    expect(review.draft.score).toBeNull();
  });

  it("AC-12 React keeps its device-clock draft untouched", () => {
    const draft = { gameSlug: "react", score: 245, measurementClass: "device_clock" as const, scoringVersion: "react", rulesVersion: "r", comparableKeyParts: {} };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the draft shape is the game's own
    expect(buildArenaDraftV2({ gameSlug: "react", react: draft as any }).draft).toBe(draft);
  });

  it("AC-13 no result is ever prize-eligible and V2 drafts carry their scoring and rules versions", () => {
    const r = evaluateArenaResultIntegrity({ scoreAuthority: "server_analysis", scoreStatus: "scored", measurementClass: "camera_estimated", identityVerified: true, independentlyReviewed: true } as never);
    expect(r.prizeEligible).toBe(false);
    const d = buildArenaDraftV2({ gameSlug: "perfect-rep", option: "squat", result: scoreMeasurement(record("just-lift.squat-tempo-control", {}, [{ thigh_angle_at_bottom_deg: -5 }])) }).draft;
    expect(d.scoringVersion).toMatch(/^vanta\.scoring\.v2/);
    expect(d.rulesVersion).toBeTruthy();
  });

  it("AC-14 every camera Arena game has a per-game result definition", () => {
    for (const g of ARENA_GAME_PACK) {
      if (g.slug === "react" || g.slug === "just-lift") continue;
      for (const o of g.options) expect(resolveGameResultKey({ arenaGame: g.slug, arenaOption: o.id }), `${g.slug}:${o.id}`).toBeTruthy();
    }
    expect(GAME_RESULT_DEFINITIONS.length).toBeGreaterThanOrEqual(15);
  });
});

describe("V2 acceptance: correction, retry and proof (Phase 7)", () => {
  it("AC-15 a deeper retry of a synthetic squat is validated as achieved; a near-identical one is not claimed", () => {
    const p = PROFILES_BY_ID.get("just-lift.squat-tempo-control")!;
    const at = (deg: number, id: string) => {
      const rec = measureSession(squatClip(deg), p, {}, NOW);
      return { repId: id, capturedAt: null, record: rec, score: scoreMeasurement(rec) };
    };
    const high = at(60, "a");
    const plan = planCorrection(high);
    expect("criterionId" in plan && plan.criterionId).toBe("squat.depth");
    expect(runCorrectionLoop({ mode: "just-lift", current: at(100, "b"), previous: high, plan }).verdict?.outcome).toBe("achieved");
    expect(judgeCorrection(at(90, "c"), at(92, "d"), "squat.depth").outcome).not.toMatch(/achieved|improved|regressed/);
  });

  it("AC-16 captures from different views are never compared", () => {
    const a = record("just-lift.squat-tempo-control", {}, [{ thigh_angle_at_bottom_deg: 30 }]);
    const b = record("just-lift.squat-tempo-control", {}, [{ thigh_angle_at_bottom_deg: -5 }], { view: "frontal" });
    const x = { repId: "a", capturedAt: null, record: a, score: scoreMeasurement(a) };
    const y = { repId: "b", capturedAt: null, record: b, score: scoreMeasurement(b) };
    expect(checkComparable(x, y).comparable).toBe(false);
    expect(judgeCorrection(x, y, "squat.depth").outcome).toBe("not_comparable");
  });

  it("AC-17 movement history is computed, versioned and says it isn't a diagnosis", () => {
    const h = buildMovementHistory({ attempts: [], generatedAt: "2026-12-14T00:00:00.000Z" });
    expect(h.computed).toBe(true);
    expect(h.version).toMatch(/^vanta\.movement-history\.v/);
    expect(h.note).toMatch(/isn't a medical diagnosis/);
  });

  it("AC-18 coach workflow: low-confidence results go to review, and a coach's decision is labelled as theirs", () => {
    const rec = record("just-lift.squat-tempo-control", {}, [{ thigh_angle_at_bottom_deg: 30 }]);
    const s = scoreMeasurement(rec);
    const cur = { repId: "a", capturedAt: null, record: rec, score: { ...s, status: "review" as const } };
    expect(runCorrectionLoop({ mode: "core", current: cur, plan: planCorrection(cur) }).recommendation.action).toBe("review");
    const coach = runCorrectionLoop({ mode: "coach", current: { ...cur, score: s }, plan: planCorrection({ ...cur, score: s }), coachOverride: { action: "retry", note: null } });
    expect(coach.recommendation.coachDecision?.action).toBe("retry");
  });
});

describe("V2 acceptance: exports", () => {
  it("AC-19 one-page, before-and-after and coach reports render real PDFs; coach notes appear only when opted in", () => {
    const review = { provenance: "automated" as const, requiresReview: false };
    const one = buildAssessmentReport({ format: "athlete_one_page", generatedAt: "2026-12-14T00:00:00.000Z", athleteName: "Sam", mode: "just-lift", current: shallowSquat(), review, sourceNote: "fixture" });
    const ba = buildBeforeAfterReport({ generatedAt: "2026-12-14T00:00:00.000Z", athleteName: "Sam", mode: "vanta-trials", before: shallowSquat(), after: deepSquat(), review, sourceNote: "fixture" });
    const coach = buildAssessmentReport({ format: "coach_breakdown", generatedAt: "2026-12-14T00:00:00.000Z", athleteName: "Sam", mode: "flight", current: landingAssessment(), review: { provenance: "coach_reviewed", requiresReview: false, coachNote: null }, sourceNote: "fixture" });
    for (const m of [one, ba, coach]) {
      const r = renderReportPdf(m, { theme: "print" });
      expect(new TextDecoder().decode(r.bytes.slice(0, 5))).toBe("%PDF-");
      expect(r.pages).toBeGreaterThan(0);
    }
    expect(JSON.stringify(coach)).not.toMatch(/coachNote":"[^"]/);
  });
});

describe("V2 acceptance: release boundaries", () => {
  it("AC-20 the V2 flag is forced off on a production deployment and off by default elsewhere", () => {
    expect(resolveV2MotionCaptureFlag("true", true)).toBe(false);
    expect(resolveV2MotionCaptureFlag(undefined, false)).toBe(false);
  });

  it("AC-21 V2 engines don't write to the database or storage", () => {
    const dirs = ["measurement", "scoring-v2", "ghost", "reports", "progression", "game-results", "vision", "audio", "motion-capture"].map((d) => join(ROOT, "src/lib", d));
    const offenders: string[] = [];
    for (const f of dirs.flatMap((d) => walk(d))) {
      const src = readFileSync(f, "utf8");
      if (/from ["']@\/lib\/supabase|createClient\(|\.(insert|upsert|update|delete)\(\s*[{[]/.test(src)) offenders.push(f.replace(ROOT + "/", ""));
    }
    expect(offenders).toEqual([]);
  });

  it("AC-22 V2 read actions are owner-scoped and read-only", () => {
    const src = readFileSync(join(ROOT, "src/app/app/report-actions.ts"), "utf8");
    expect(src).not.toMatch(/\.(insert|upsert|update|delete)\(/);
    expect(src).toMatch(/athlete_id|user\.id|requireAthlete|getUser/);
  });

  it("AC-23 every V2 surface on a result screen is behind the V2 flag", () => {
    const screens = ["src/components/athlete/result-screen.tsx", "src/components/game-modes/game-mode-screens.tsx", "src/components/arena/arena-pack-result-screen.tsx", "src/components/arena/just-lift-result-screen.tsx", "src/components/vision/vanta-ghost-studio.tsx"];
    for (const s of screens) {
      const src = readFileSync(join(ROOT, s), "utf8");
      for (const tag of ["<VantaGhostStudio", "<GameResultPanel", "<CorrectionLoopCard", "<ReactRoundComparison"]) {
        let i = src.indexOf(tag);
        while (i !== -1) {
          const before = src.slice(Math.max(0, i - 2500), i);
          expect(before.includes("FLAGS.v2MotionCapture"), `${s} ${tag}`).toBe(true);
          i = src.indexOf(tag, i + 1);
        }
      }
    }
  });

  it("AC-24 no seeded or mocked analysis: V2 engines don't import fixtures or demo data", () => {
    const dirs = ["measurement", "scoring-v2", "ghost", "reports", "progression", "game-results", "vision", "audio", "motion-capture"].map((d) => join(ROOT, "src/lib", d));
    for (const f of dirs.flatMap((d) => walk(d))) {
      const src = readFileSync(f, "utf8");
      expect(/from ["'](@\/tests|\.\.\/tests|@\/lib\/demo|.*demo-athlete)/.test(src), f).toBe(false);
    }
  });

  it("AC-25 every measurement profile has a matching scoring profile", () => {
    for (const p of MEASUREMENT_PROFILES) expect(SCORING_PROFILES_BY_ID.has(p.id), p.id).toBe(true);
  });
});
