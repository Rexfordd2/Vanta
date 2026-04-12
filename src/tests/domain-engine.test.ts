import { describe, expect, it } from "vitest";
import { getBand, selectPrimaryFault, selectPrimaryCue } from "@/modules/scoring";
import {
  calculateSessionScore,
  calculateTrendScore,
} from "@/modules/session-trends";
import type { MovementScoringResult } from "@/types/analysis";
import type { DetectedFault } from "@/types/faults";
import type { RecommendedCue } from "@/types/cues";

function createFault(
  faultId: string,
  severity: DetectedFault["severity"],
  impactScore: number,
  confidenceScore = 80
): DetectedFault {
  return {
    faultId,
    movementId: "first-step-acceleration",
    name: faultId,
    severity,
    metricId: "shin-angle",
    impactScore,
    confidenceScore,
  };
}

function createCue(
  cueId: string,
  faultId: string,
  priority: number
): RecommendedCue {
  return {
    cueId,
    movementId: "first-step-acceleration",
    faultId,
    athleteCue: cueId,
    coachNote: `${cueId} note`,
    priority,
    reason: "Test cue",
  };
}

function createResult(
  repId: string,
  totalScore: number,
  qualityScore: number,
  confidenceScore: number,
  detectedFaults: DetectedFault[] = [],
  recommendedCues: RecommendedCue[] = [],
  outputScore: number | null = null
): MovementScoringResult {
  const primaryFault = detectedFaults[0] ?? null;
  const primaryCue = recommendedCues[0] ?? null;

  return {
    repId,
    movementId: "first-step-acceleration",
    totalScore,
    qualityScore,
    outputScore,
    consistencyScore: null,
    confidenceScore,
    confidenceRating: {
      score: confidenceScore,
      level: confidenceScore >= 80 ? "high" : confidenceScore >= 55 ? "medium" : "low",
      reasons: [],
      requiresReview: confidenceScore < 55,
    },
    band: getBand(totalScore),
    metricScores: [],
    detectedFaults,
    recommendedCues,
    primaryFault,
    primaryCue,
    nextAction: confidenceScore < 55 ? "review" : "retry",
    provider: "test",
    adapterId: "test-adapter",
    analyzedAt: new Date().toISOString(),
    notes: [],
    publishedToAthlete: confidenceScore >= 55,
  };
}

describe("banding", () => {
  it("maps numeric scores into stable bands", () => {
    expect(getBand(92)).toBe("elite");
    expect(getBand(82)).toBe("solid");
    expect(getBand(60)).toBe("developing");
    expect(getBand(40)).toBe("needs-work");
    expect(getBand(20)).toBe("critical");
  });
});

describe("fault selection", () => {
  it("prefers severity before impact", () => {
    const primary = selectPrimaryFault([
      createFault("major-high-impact", "major", 70),
      createFault("critical-lower-impact", "critical", 55),
    ]);

    expect(primary?.faultId).toBe("critical-lower-impact");
  });
});

describe("cue selection", () => {
  it("returns one cue aligned to the primary fault", () => {
    const primaryFault = createFault("fault-a", "critical", 60);
    const cue = selectPrimaryCue(
      [createCue("cue-b", "fault-b", 0), createCue("cue-a", "fault-a", 2)],
      primaryFault
    );

    expect(cue?.cueId).toBe("cue-a");
  });
});

describe("session and trend calculations", () => {
  it("aggregates reps into a session score", () => {
    const session = calculateSessionScore("session-1", "first-step-acceleration", [
      createResult("rep-1", 60, 58, 80, [createFault("fault-a", "major", 30)], [
        createCue("cue-a", "fault-a", 1),
      ]),
      createResult("rep-2", 68, 66, 82, [createFault("fault-a", "major", 28)], [
        createCue("cue-a", "fault-a", 1),
      ]),
      createResult("rep-3", 72, 70, 84, [createFault("fault-b", "minor", 15)], [
        createCue("cue-b", "fault-b", 1),
      ]),
    ]);

    expect(session.repCount).toBe(3);
    expect(session.totalScore).toBe(67);
    expect(session.consistencyScore).not.toBeNull();
    expect(session.primaryFault?.faultId).toBe("fault-a");
  });

  it("calculates an improving trend from session history", () => {
    const trend = calculateTrendScore("first-step-acceleration", [
      {
        ...calculateSessionScore("session-1", "first-step-acceleration", [
          createResult("rep-1", 58, 58, 78),
          createResult("rep-2", 60, 60, 78),
          createResult("rep-3", 62, 62, 78),
        ]),
      },
      {
        ...calculateSessionScore("session-2", "first-step-acceleration", [
          createResult("rep-4", 68, 68, 82),
          createResult("rep-5", 70, 70, 82),
          createResult("rep-6", 72, 72, 82),
        ]),
      },
    ]);

    expect(trend.direction).toBe("improving");
    expect(trend.deltaScore).toBeGreaterThan(0);
    expect(trend.band).toBe("developing");
  });
});
