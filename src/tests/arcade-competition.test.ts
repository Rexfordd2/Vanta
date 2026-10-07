import { describe, expect, it } from "vitest";
import {
  ARCADE_COMPETITION_LANES,
  ARCADE_EARNINGS_VISION,
  ARCADE_REWARD_CONTRACT,
  isCompetitionEvidenceEligible,
  lockCompetitionBaseline,
  scoreClimbLane,
  scoreCrewContribution,
  scoreLockInLane,
} from "@/lib/game/arcade-competition";

describe("Arcade competition and reward contract", () => {
  it("offers four independent ways to win", () => {
    expect(ARCADE_COMPETITION_LANES.map((lane) => lane.id)).toEqual([
      "open",
      "climb",
      "lock-in",
      "crew",
    ]);
  });

  it("locks an improvement baseline only after three reliable scores", () => {
    expect(lockCompetitionBaseline([50, 52])).toBeNull();
    expect(lockCompetitionBaseline([50, 54, 52])).toBe(52);
  });

  it("scores Climb relative to the athlete's remaining headroom", () => {
    expect(
      scoreClimbLane({
        baselineScores: [50, 54, 52],
        currentScore: 64,
      })
    ).toEqual({
      baselineScore: 52,
      rawImprovement: 12,
      laneScore: 25,
    });

    expect(
      scoreClimbLane({
        baselineScores: [88, 90, 92],
        currentScore: 94,
      })
    ).toEqual({
      baselineScore: 90,
      rawImprovement: 4,
      laneScore: 40,
    });
  });

  it("lets repeatability compete separately from absolute score", () => {
    expect(scoreLockInLane([40, 41, 40])).toEqual({
      range: 1,
      laneScore: 92,
    });
    expect(scoreLockInLane([88, 96, 84])).toEqual({
      range: 12,
      laneScore: 4,
    });
  });

  it("caps Crew bonuses instead of rewarding endless grinding", () => {
    expect(scoreCrewContribution(0)).toBe(0);
    expect(scoreCrewContribution(2)).toBe(20);
    expect(scoreCrewContribution(20)).toBe(30);
  });

  it("requires high-confidence evidence for prize-board eligibility", () => {
    expect(
      isCompetitionEvidenceEligible({
        known: true,
        level: "high",
        requiresReview: false,
      })
    ).toBe(true);
    expect(
      isCompetitionEvidenceEligible({
        known: true,
        level: "medium",
        requiresReview: false,
      })
    ).toBe(false);
  });

  it("keeps XP separate from cash and participant-funded stakes disabled", () => {
    expect(
      ARCADE_REWARD_CONTRACT.rivalChallenges.realMoneyWageringEnabled
    ).toBe(false);
    expect(
      ARCADE_REWARD_CONTRACT.rivalChallenges.participantStakeEnabled
    ).toBe(false);
    expect(
      ARCADE_REWARD_CONTRACT.sponsoredPurses.participantFundedPoolAllowed
    ).toBe(false);
    expect(
      ARCADE_REWARD_CONTRACT.sponsoredPurses.sponsorFundedPrizePoolAllowed
    ).toBe(true);
    expect(ARCADE_REWARD_CONTRACT.progressionCurrency.cashRedeemable).toBe(
      false
    );
    expect(ARCADE_REWARD_CONTRACT.progressionCurrency.affectsPrizeOdds).toBe(
      false
    );
  });

  it("defines recurring athlete earnings as the long-term economic target", () => {
    expect(ARCADE_EARNINGS_VISION.endState).toContain(
      "recurring sponsor-funded income"
    );
    expect(ARCADE_EARNINGS_VISION.earningSources).toContain(
      "season board bonuses"
    );
  });
});
