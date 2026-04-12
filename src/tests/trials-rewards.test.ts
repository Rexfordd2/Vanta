import { describe, expect, it } from "vitest";
import {
  getEarnedAchievements,
  getMovementProgress,
  getSessionRepRecords,
  getSessionRewardSummary,
  loadDemoAthleteState,
} from "@/lib/demo-athlete-session";

describe("Vanta Trials reward layer", () => {
  it("builds a session reward summary from corrected reps", () => {
    const state = loadDemoAthleteState();
    const reward = getSessionRewardSummary(state, "seed-fsa-2");
    const reps = getSessionRepRecords(state, "seed-fsa-2");

    expect(reward).not.toBeNull();
    expect(reward?.bestRep?.result.totalScore).toBe(
      Math.max(...reps.map((rep) => rep.result.totalScore))
    );
    expect(reward?.scoreDelta).toBeGreaterThan(0);
    expect(reward?.correctedRepCount).toBe(1);
    expect(reward?.nextMission?.title).toBeTruthy();
    expect(reward?.achievement?.code).toBe("new-standard");
  });

  it("tracks correction streaks from actual improved retries", () => {
    const state = loadDemoAthleteState();
    const progress = getMovementProgress(state, "first-step-acceleration");

    expect(progress.correctionStreak.current).toBe(2);
    expect(progress.correctionStreak.best).toBe(2);
    expect(progress.mostImproved?.deltaScore).toBeGreaterThan(0);
  });

  it("surfaces earned achievements and coach validation", () => {
    const state = loadDemoAthleteState();
    const progress = getMovementProgress(state, "landing-mechanics");
    const achievements = getEarnedAchievements(state, "landing-mechanics");

    expect(progress.coachValidation?.coachName).toBe("Coach Hale");
    expect(achievements.map((achievement) => achievement.code)).toContain(
      "coach-validated"
    );
    expect(achievements.length).toBeGreaterThan(1);
  });
});
