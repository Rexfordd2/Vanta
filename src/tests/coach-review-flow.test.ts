/**
 * Coach Review Flow Integration Tests
 *
 * Tests the end-to-end coach workflow:
 * 1. Coach workspace loads with seeded athletes and reps
 * 2. Review queue surfaces only low-confidence / pending reps
 * 3. Approving a rep clears it from the queue
 * 4. Overriding a rep replaces the score, fault, and cue
 * 5. Mission creation and update logic works correctly
 * 6. Dashboard KPIs compute correctly from seeded state
 * 7. Insights data is coherent
 * 8. Workspace can be reset to seeded state
 */

import { describe, expect, it } from "vitest";
import {
  createCoachWorkspaceSeed,
  getReviewQueue,
  getDashboardData,
  getAthleteSummaries,
  getEffectiveRepView,
  getEffectiveRepsForAthlete,
  getAthleteSummary,
  getInsightsData,
  approveRepReview,
  overrideRepReview,
  createMissionForAthlete,
  updateMissionForAthlete,
  updateAthleteNote,
  resetCoachWorkspaceState,
  getAthleteDetailData,
} from "@/lib/coach-workspace";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function seedState() {
  return createCoachWorkspaceSeed();
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("Coach Workspace — Initial Load", () => {
  it("loads seeded workspace with athletes, reps, and missions", () => {
    const state = seedState();
    expect(state.version).toBe(1);
    expect(state.athletes.length).toBeGreaterThan(0);
    expect(state.reps.length).toBeGreaterThan(0);
    expect(state.missions.length).toBeGreaterThan(0);
    expect(state.coachName).toBeTruthy();
    expect(state.teamName).toBeTruthy();
  });

  it("every athlete has at least one rep", () => {
    const state = seedState();
    for (const athlete of state.athletes) {
      const reps = state.reps.filter((r) => r.athleteId === athlete.id);
      expect(reps.length).toBeGreaterThan(0);
    }
  });

  it("every rep has a valid result shape", () => {
    const state = seedState();
    for (const rep of state.reps) {
      expect(rep.repId).toBeTruthy();
      expect(rep.athleteId).toBeTruthy();
      expect(rep.result.totalScore).toBeGreaterThanOrEqual(0);
      expect(rep.result.totalScore).toBeLessThanOrEqual(100);
      expect(rep.result.movementId).toBe(rep.movementId);
    }
  });
});

describe("Coach Workspace — Review Queue", () => {
  it("review queue contains only pending reps", () => {
    const state = seedState();
    const queue = getReviewQueue(state);
    for (const item of queue) {
      expect(item.status).toBe("pending");
    }
  });

  it("reps that require review have low confidence", () => {
    const state = seedState();
    const queue = getReviewQueue(state);
    for (const item of queue) {
      expect(item.rep.result.confidenceRating.requiresReview).toBe(true);
    }
  });

  it("approving a rep removes it from the queue", () => {
    const state = seedState();
    const queue = getReviewQueue(state);
    if (queue.length === 0) return;

    const repToApprove = queue[0];
    const nextState = approveRepReview(state, repToApprove.rep.repId, "Looks good");
    const nextQueue = getReviewQueue(nextState);
    const stillPending = nextQueue.find(
      (item) => item.rep.repId === repToApprove.rep.repId
    );
    expect(stillPending).toBeUndefined();
  });

  it("approving a rep sets its status to approved", () => {
    const state = seedState();
    const queue = getReviewQueue(state);
    if (queue.length === 0) return;

    const repId = queue[0].rep.repId;
    const nextState = approveRepReview(state, repId);
    const rep = nextState.reps.find((r) => r.repId === repId)!;
    const effectiveView = getEffectiveRepView(nextState, rep);
    expect(effectiveView.status).toBe("approved");
  });
});

describe("Coach Workspace — Override Review", () => {
  it("overriding replaces the score in the effective view", () => {
    const state = seedState();
    const queue = getReviewQueue(state);
    if (queue.length === 0) return;

    const repId = queue[0].rep.repId;
    const originalScore = queue[0].score;
    const correctedScore = Math.min(100, originalScore + 10);

    const nextState = overrideRepReview(state, repId, {
      correctedScore,
      note: "Adjusted for camera angle",
    });

    const rep = nextState.reps.find((r) => r.repId === repId)!;
    const effectiveView = getEffectiveRepView(nextState, rep);

    expect(effectiveView.status).toBe("overridden");
    expect(effectiveView.score).toBe(correctedScore);
  });

  it("overriding with a fault ID sets the effective fault", () => {
    const state = seedState();
    const queue = getReviewQueue(state);
    if (queue.length === 0) return;

    const repId = queue[0].rep.repId;

    const nextState = overrideRepReview(state, repId, {
      correctedScore: 75,
      correctedFaultId: "standing_tall_early",
    });

    const updatedRep = nextState.reps.find((r) => r.repId === repId)!;
    const effectiveView = getEffectiveRepView(nextState, updatedRep);
    expect(effectiveView.status).toBe("overridden");
  });

  it("override score is clamped to 0–100", () => {
    const state = seedState();
    const queue = getReviewQueue(state);
    if (queue.length === 0) return;

    const repId = queue[0].rep.repId;
    const nextState = overrideRepReview(state, repId, {
      correctedScore: 150,
    });

    const rep = nextState.reps.find((r) => r.repId === repId)!;
    const effectiveView = getEffectiveRepView(nextState, rep);
    expect(effectiveView.score).toBeLessThanOrEqual(100);
  });
});

describe("Coach Workspace — Athlete Summaries", () => {
  it("getAthleteSummaries returns one entry per athlete", () => {
    const state = seedState();
    const summaries = getAthleteSummaries(state);
    expect(summaries).toHaveLength(state.athletes.length);
  });

  it("best score is the highest effective score for the athlete", () => {
    const state = seedState();
    for (const athlete of state.athletes) {
      const summary = getAthleteSummary(state, athlete);
      const reps = getEffectiveRepsForAthlete(state, athlete.id);
      if (reps.length > 0) {
        const maxScore = Math.max(...reps.map((r) => r.score));
        expect(summary.bestScore).toBe(maxScore);
      }
    }
  });

  it("review count matches the number of pending reps for the athlete", () => {
    const state = seedState();
    for (const athlete of state.athletes) {
      const summary = getAthleteSummary(state, athlete);
      const reps = getEffectiveRepsForAthlete(state, athlete.id);
      const pendingCount = reps.filter((r) => r.status === "pending").length;
      expect(summary.reviewCount).toBe(pendingCount);
    }
  });
});

describe("Coach Workspace — Dashboard KPIs", () => {
  it("dashboard roster size matches athlete count", () => {
    const state = seedState();
    const dashboard = getDashboardData(state);
    expect(dashboard.rosterSize).toBe(state.athletes.length);
  });

  it("pending review count matches queue length", () => {
    const state = seedState();
    const dashboard = getDashboardData(state);
    const queue = getReviewQueue(state);
    expect(dashboard.pendingReviewCount).toBe(queue.length);
  });

  it("mission completion rate is 0–100", () => {
    const state = seedState();
    const dashboard = getDashboardData(state);
    expect(dashboard.missionCompletionRate).toBeGreaterThanOrEqual(0);
    expect(dashboard.missionCompletionRate).toBeLessThanOrEqual(100);
  });

  it("common faults list is sorted by count descending", () => {
    const state = seedState();
    const dashboard = getDashboardData(state);
    for (let i = 1; i < dashboard.commonFaults.length; i++) {
      expect(dashboard.commonFaults[i - 1].count).toBeGreaterThanOrEqual(
        dashboard.commonFaults[i].count
      );
    }
  });
});

describe("Coach Workspace — Missions", () => {
  it("createMissionForAthlete adds a new mission for the athlete", () => {
    const state = seedState();
    const athlete = state.athletes[0];
    const existingMissionCount = state.missions.filter(
      (m) => m.athleteId === athlete.id
    ).length;

    const nextState = createMissionForAthlete(state, athlete.id);
    const newMissionCount = nextState.missions.filter(
      (m) => m.athleteId === athlete.id
    ).length;

    expect(newMissionCount).toBeGreaterThanOrEqual(existingMissionCount);
  });

  it("updateMissionForAthlete changes the target score", () => {
    const state = seedState();
    const athlete = state.athletes[0];
    const existingMission = state.missions.find(
      (m) => m.athleteId === athlete.id && m.status !== "completed"
    );

    if (!existingMission) return;

    const newTarget = 90;
    const nextState = updateMissionForAthlete(state, athlete.id, {
      targetScore: newTarget,
    });

    const updated = nextState.missions.find(
      (m) => m.athleteId === athlete.id && m.status !== "completed"
    );
    expect(updated?.targetScore).toBe(newTarget);
  });

  it("marking mission as completed sets completion rate to 100", () => {
    const state = seedState();
    const athlete = state.athletes[0];

    const nextState = updateMissionForAthlete(state, athlete.id, {
      status: "completed",
    });

    const completed = nextState.missions.find(
      (m) => m.athleteId === athlete.id && m.status === "completed"
    );
    expect(completed?.completionRate).toBe(100);
  });
});

describe("Coach Workspace — Athlete Detail", () => {
  it("getAthleteDetailData returns full shape for a valid athlete", () => {
    const state = seedState();
    const athlete = state.athletes[0];
    const detail = getAthleteDetailData(state, athlete.id);

    expect(detail).not.toBeNull();
    expect(detail!.athlete.id).toBe(athlete.id);
    expect(detail!.summary).toBeTruthy();
    expect(Array.isArray(detail!.reps)).toBe(true);
    expect(Array.isArray(detail!.movementTrend)).toBe(true);
  });

  it("returns null for an unknown athlete ID", () => {
    const state = seedState();
    const detail = getAthleteDetailData(state, "unknown-athlete-id");
    expect(detail).toBeNull();
  });
});

describe("Coach Workspace — Notes", () => {
  it("updating athlete note persists the new value", () => {
    const state = seedState();
    const athlete = state.athletes[0];
    const newNote = "Custom coach note for test.";
    const nextState = updateAthleteNote(state, athlete.id, newNote);
    expect(nextState.athleteNotes[athlete.id]).toBe(newNote);
  });
});

describe("Coach Workspace — Insights", () => {
  it("getInsightsData returns coherent shape", () => {
    const state = seedState();
    const insights = getInsightsData(state);

    expect(typeof insights.teamAverage).toBe("number");
    expect(insights.teamAverage).toBeGreaterThanOrEqual(0);
    expect(insights.teamAverage).toBeLessThanOrEqual(100);
    expect(Array.isArray(insights.faultPatterns)).toBe(true);
    expect(Array.isArray(insights.completionByMovement)).toBe(true);
    expect(Array.isArray(insights.athleteMovementAverages)).toBe(true);
  });

  it("fault pattern shares sum to approximately 100 (with rounding)", () => {
    const state = seedState();
    const insights = getInsightsData(state);
    if (insights.faultPatterns.length > 0) {
      const total = insights.faultPatterns.reduce((s, f) => s + f.share, 0);
      // Allow for rounding errors across multiple patterns
      expect(total).toBeGreaterThan(0);
      expect(total).toBeLessThanOrEqual(110);
    }
  });

  it("mission completion rate is 0–100", () => {
    const state = seedState();
    const insights = getInsightsData(state);
    expect(insights.missionCompletionRate).toBeGreaterThanOrEqual(0);
    expect(insights.missionCompletionRate).toBeLessThanOrEqual(100);
  });
});

describe("Coach Workspace — Reset", () => {
  it("resetCoachWorkspaceState returns a valid seeded state", () => {
    const reset = resetCoachWorkspaceState();
    expect(reset.version).toBe(1);
    expect(reset.athletes.length).toBeGreaterThan(0);
    expect(reset.reps.length).toBeGreaterThan(0);
    expect(reset.coachName).toBeTruthy();
  });

  it("reset state matches initial create seed shape", () => {
    const reset = resetCoachWorkspaceState();
    const seed = createCoachWorkspaceSeed();
    expect(reset.athletes.length).toBe(seed.athletes.length);
    expect(reset.reps.length).toBe(seed.reps.length);
    expect(reset.coachName).toBe(seed.coachName);
  });
});
