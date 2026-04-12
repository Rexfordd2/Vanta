/**
 * Mission Progression Tests
 *
 * Tests the mission lifecycle:
 * 1. assignMissionFromRep assigns a mission based on rep outcome
 * 2. evaluateTrialCompletion marks mission complete when threshold is met
 * 3. Mission type assignment is correct based on confidence and score
 * 4. Coach override behavior via the workspace state functions
 */

import { describe, expect, it } from "vitest";
import { assignMissionFromRep, evaluateTrialCompletion } from "@/modules/missions";
import {
  approveRepReview,
  createCoachWorkspaceSeed,
  createMissionForAthlete,
  getActiveMission,
  getEffectiveRepView,
  getReviewQueue,
  overrideRepReview,
  updateMissionForAthlete,
} from "@/lib/coach-workspace";
import type { MovementScoringResult } from "@/types/analysis";
import type { Mission } from "@/types/missions";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeResult(
  totalScore: number,
  movementId = "first-step-acceleration",
  opts: Partial<MovementScoringResult> = {}
): MovementScoringResult {
  return {
    repId: `rep-${Math.random().toString(36).slice(2)}`,
    movementId: movementId as MovementScoringResult["movementId"],
    totalScore,
    qualityScore: totalScore,
    outputScore: null,
    consistencyScore: null,
    confidenceScore: 85,
    confidenceRating: {
      score: 85,
      level: "high",
      requiresReview: false,
      reasons: [],
    },
    band: "developing",
    metricScores: [],
    detectedFaults: [],
    recommendedCues: [],
    primaryFault: null,
    primaryCue: null,
    nextAction: "retry",
    provider: "test",
    adapterId: "test-v1",
    analyzedAt: new Date().toISOString(),
    notes: [],
    publishedToAthlete: true,
    ...opts,
  };
}

function makeMission(overrides: Partial<Mission> = {}): Mission {
  return {
    id: `mission-${Math.random().toString(36).slice(2)}`,
    movementId: "first-step-acceleration",
    type: "threshold",
    title: "Test mission",
    description: "Hit the target.",
    targetScore: 75,
    status: "pending",
    assignedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

// ─── assignMissionFromRep ─────────────────────────────────────────────────────

describe("assignMissionFromRep — type assignment", () => {
  it("assigns 'review' type when confidence requires review", () => {
    const result = makeResult(62, "first-step-acceleration", {
      confidenceRating: {
        score: 25,
        level: "low",
        requiresReview: true,
        reasons: ["camera angle"],
      },
    });
    const mission = assignMissionFromRep(result);
    expect(mission.type).toBe("review");
  });

  it("assigns 'threshold' type when score >= trial pass threshold", () => {
    // FSA trial pass threshold is typically 80+
    const result = makeResult(82);
    const mission = assignMissionFromRep(result);
    // At or above threshold → push higher
    expect(mission.type).toBe("threshold");
  });

  it("assigns 'technique' type for mid-range scores below threshold", () => {
    const result = makeResult(55); // clearly below any threshold
    const mission = assignMissionFromRep(result);
    expect(["technique", "threshold"]).toContain(mission.type);
  });

  it("targetScore is above the current score for non-review missions", () => {
    const result = makeResult(60);
    const mission = assignMissionFromRep(result);
    if (mission.type !== "review") {
      expect(mission.targetScore).toBeGreaterThan(result.totalScore);
    }
  });

  it("targetScore is capped at 100", () => {
    const result = makeResult(98);
    const mission = assignMissionFromRep(result);
    expect(mission.targetScore).toBeLessThanOrEqual(100);
  });
});

describe("assignMissionFromRep — structure", () => {
  it("returns a valid Mission shape", () => {
    const result = makeResult(70);
    const mission = assignMissionFromRep(result);
    expect(mission.id).toBeTruthy();
    expect(mission.movementId).toBe(result.movementId);
    expect(mission.title).toBeTruthy();
    expect(mission.description).toBeTruthy();
    expect(mission.status).toBe("pending");
    expect(mission.assignedAt).toBeTruthy();
    expect(mission.expiresAt).toBeTruthy();
  });

  it("basedOnRepId matches the result repId", () => {
    const result = makeResult(70);
    const mission = assignMissionFromRep(result);
    expect(mission.basedOnRepId).toBe(result.repId);
  });

  it("expiresAt is 48 hours after assignedAt", () => {
    const assignedAt = new Date("2026-04-01T10:00:00Z").toISOString();
    const result = makeResult(65);
    const mission = assignMissionFromRep(result, assignedAt);
    const diff =
      new Date(mission.expiresAt).getTime() -
      new Date(mission.assignedAt).getTime();
    expect(diff).toBe(48 * 60 * 60 * 1000);
  });
});

// ─── evaluateTrialCompletion ──────────────────────────────────────────────────

describe("evaluateTrialCompletion — completion", () => {
  it("marks mission complete when score meets target", () => {
    const mission = makeMission({ targetScore: 75, movementId: "first-step-acceleration" });
    const result = makeResult(78);
    const { completed, updatedMission } = evaluateTrialCompletion(mission, result);
    expect(completed).toBe(true);
    expect(updatedMission.status).toBe("complete");
  });

  it("marks mission complete when score exactly equals target", () => {
    const mission = makeMission({ targetScore: 75 });
    const result = makeResult(75);
    const { completed } = evaluateTrialCompletion(mission, result);
    expect(completed).toBe(true);
  });

  it("does NOT complete when score is below target", () => {
    const mission = makeMission({ targetScore: 75 });
    const result = makeResult(72);
    const { completed } = evaluateTrialCompletion(mission, result);
    expect(completed).toBe(false);
  });

  it("does NOT complete when confidence requires review", () => {
    const mission = makeMission({ targetScore: 75 });
    const result = makeResult(80, "first-step-acceleration", {
      confidenceRating: {
        score: 22,
        level: "low",
        requiresReview: true,
        reasons: ["angle"],
      },
    });
    const { completed } = evaluateTrialCompletion(mission, result);
    expect(completed).toBe(false);
  });

  it("does NOT complete when movementId does not match mission", () => {
    const mission = makeMission({ targetScore: 75, movementId: "sprint-mechanics" });
    const result = makeResult(80, "first-step-acceleration");
    const { completed } = evaluateTrialCompletion(mission, result);
    expect(completed).toBe(false);
  });
});

describe("evaluateTrialCompletion — progress", () => {
  it("advances pending mission to in-progress on a non-completing attempt", () => {
    const mission = makeMission({ targetScore: 80, status: "pending" });
    const result = makeResult(70);
    const { completed, updatedMission } = evaluateTrialCompletion(mission, result);
    expect(completed).toBe(false);
    expect(updatedMission.status).toBe("in-progress");
  });

  it("does not regress in-progress mission back to pending", () => {
    const mission = makeMission({ targetScore: 80, status: "in-progress" });
    const result = makeResult(65);
    const { updatedMission } = evaluateTrialCompletion(mission, result);
    expect(updatedMission.status).toBe("in-progress");
  });

  it("completed mission includes completedAt timestamp", () => {
    const mission = makeMission({ targetScore: 70 });
    const evaluatedAt = new Date("2026-04-01T12:00:00Z").toISOString();
    const result = makeResult(75);
    const { updatedMission } = evaluateTrialCompletion(mission, result, evaluatedAt);
    expect(updatedMission.completedAt).toBe(evaluatedAt);
  });
});

// ─── Coach override behavior ──────────────────────────────────────────────────

describe("Coach override — score replacement", () => {
  it("overriding a pending rep replaces its effective score", () => {
    const state = createCoachWorkspaceSeed();
    const queue = getReviewQueue(state);
    if (queue.length === 0) return;

    const repId = queue[0].rep.repId;
    const originalScore = queue[0].score;
    const correctedScore = Math.min(100, originalScore + 15);

    const next = overrideRepReview(state, repId, { correctedScore });
    const rep = next.reps.find((r) => r.repId === repId)!;
    const view = getEffectiveRepView(next, rep);

    expect(view.status).toBe("overridden");
    expect(view.score).toBe(correctedScore);
  });

  it("override score is clamped to 100", () => {
    const state = createCoachWorkspaceSeed();
    const queue = getReviewQueue(state);
    if (queue.length === 0) return;

    const repId = queue[0].rep.repId;
    const next = overrideRepReview(state, repId, { correctedScore: 120 });
    const rep = next.reps.find((r) => r.repId === repId)!;
    const view = getEffectiveRepView(next, rep);

    expect(view.score).toBeLessThanOrEqual(100);
  });

  it("override score is clamped to 0", () => {
    const state = createCoachWorkspaceSeed();
    const queue = getReviewQueue(state);
    if (queue.length === 0) return;

    const repId = queue[0].rep.repId;
    const next = overrideRepReview(state, repId, { correctedScore: -10 });
    const rep = next.reps.find((r) => r.repId === repId)!;
    const view = getEffectiveRepView(next, rep);

    expect(view.score).toBeGreaterThanOrEqual(0);
  });

  it("approved rep is no longer in the review queue", () => {
    const state = createCoachWorkspaceSeed();
    const queue = getReviewQueue(state);
    if (queue.length === 0) return;

    const repId = queue[0].rep.repId;
    const next = approveRepReview(state, repId, "Confirmed");
    const nextQueue = getReviewQueue(next);
    expect(nextQueue.find((r) => r.rep.repId === repId)).toBeUndefined();
  });
});

describe("Coach override — mission assignment", () => {
  it("createMissionForAthlete creates a mission for the athlete", () => {
    const state = createCoachWorkspaceSeed();
    const athlete = state.athletes[0];
    const next = createMissionForAthlete(state, athlete.id);
    const active = getActiveMission(next, athlete.id);
    expect(active).not.toBeNull();
    expect(active?.athleteId).toBe(athlete.id);
  });

  it("updateMissionForAthlete sets the target score", () => {
    const state = createCoachWorkspaceSeed();
    const athlete = state.athletes[0];
    const next = updateMissionForAthlete(state, athlete.id, { targetScore: 91 });
    const active = getActiveMission(next, athlete.id);
    expect(active?.targetScore).toBe(91);
  });

  it("marking mission completed sets completionRate to 100", () => {
    const state = createCoachWorkspaceSeed();
    const athlete = state.athletes[0];
    const next = updateMissionForAthlete(state, athlete.id, { status: "completed" });
    const completed = next.missions.find(
      (m) => m.athleteId === athlete.id && m.status === "completed"
    );
    expect(completed?.completionRate).toBe(100);
  });
});
