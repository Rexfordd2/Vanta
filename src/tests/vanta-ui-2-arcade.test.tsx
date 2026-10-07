import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  GameAttemptHistory,
  GameResultSummary,
  GameScoreBreakdown,
  JointMapEvidencePanel,
} from "@/components/game-modes/game-mode-components";
import {
  ArcadeCompetitionOverview,
  ChallengeDetailPanel,
  GameModeHero,
  GameModesHub,
} from "@/components/game-modes/arcade-mode-surfaces";
import {
  getTrainingGameChallenge,
  getTrainingGameMode,
  listTrainingGameModes,
} from "@/lib/game/training-game-config";
import type { TrainingGameResultViewModel } from "@/types/training-games";

const result: TrainingGameResultViewModel = {
  attempt: {
    attemptId: "attempt-1",
    userId: "athlete-1",
    gameModeId: "athletic-trials",
    challengeId: "trial-first-step-explosion",
    challengeSlug: "first-step-explosion",
    status: "complete",
    startedAt: "2026-10-06T12:00:00.000Z",
    totalScore: 84,
    score: {
      captureId: "rep-1",
      userId: "athlete-1",
      movementId: "first-step-acceleration",
      status: "complete",
      confidence: {
        score: 88,
        level: "high",
        known: true,
        requiresReview: false,
        reasons: [],
      },
      startedAt: "2026-10-06T12:00:00.000Z",
      completedAt: "2026-10-06T12:00:08.000Z",
      metrics: {
        totalScore: 84,
        formScore: 81,
      },
      feedback: {
        summary: "Stay low and push away longer.",
        corrections: ["Projection ends too early"],
        suggestedExercises: ["Push away longer before you rise."],
      },
    },
  },
  mode: {
    id: "athletic-trials",
    slug: "athletic-trials",
    name: "Athletic Trials",
    shortDescription: "Benchmark athletic tests and personal bests.",
  },
  challenge: {
    id: "trial-first-step-explosion",
    modeId: "athletic-trials",
    slug: "first-step-explosion",
    name: "First Step Explosion",
    summary: "Benchmark opening acceleration.",
    movementId: "first-step-acceleration",
    exerciseType: "sprint",
    difficulty: "rookie",
    targetBpm: 68,
    attributeWeights: { speed: 0.4, power: 0.35, agility: 0.25 },
  },
  categoryBreakdown: [
    { id: "total", label: "Total", value: 84 },
    { id: "speed", label: "Speed", value: 80 },
  ],
  summary: "Stay low and push away longer.",
  corrections: ["Projection ends too early"],
  suggestedExercises: ["Push away longer before you rise."],
  personalBest: 80,
};

describe("Vanta UI 2 Arcade result semantics", () => {
  it("prioritizes score, evidence, biggest leak, and next rep", () => {
    const markup = renderToStaticMarkup(<GameResultSummary result={result} />);

    expect(markup).toContain("84");
    expect(markup).toContain("+4 vs previous best");
    expect(markup).toContain("Biggest leak");
    expect(markup).toContain("Projection ends too early");
    expect(markup).toContain("Push away longer before you rise.");
    expect(markup).toContain("High confidence");
    expect(markup).not.toContain("Percentile");
  });

  it("exposes Joint Map claim boundaries without claiming kinetics", () => {
    const markup = renderToStaticMarkup(<JointMapEvidencePanel result={result} />);

    expect(markup).toContain("Joint Map");
    expect(markup).toContain("Phase-aware scoring");
    expect(markup).toContain("video-derived proxies");
    expect(markup).toContain("does not directly measure force");
    expect(markup).toContain("ground reaction force");
  });

  it("labels private attempt history instead of a public leaderboard", () => {
    const markup = renderToStaticMarkup(
      <GameAttemptHistory
        entries={[
          {
            userId: "athlete-1",
            attemptId: "attempt-1",
            totalScore: 84,
            challengeId: "trial-first-step-explosion",
            gameModeId: "athletic-trials",
            completedAt: "2026-10-06T12:00:08.000Z",
            isPersonalBest: true,
          },
        ]}
      />
    );

    expect(markup).toContain("Your attempts");
    expect(markup).toContain("Personal best");
    expect(markup).toContain("not a population leaderboard");
    expect(markup).not.toContain("Leaderboard Preview");
  });

  it("keeps all Arcade modes distinct through the same presentation system", () => {
    const rhythm = renderToStaticMarkup(
      <GameModeHero mode={getTrainingGameMode("just-lift")!} />
    );
    const mission = renderToStaticMarkup(
      <GameModeHero mode={getTrainingGameMode("apocalyptic-training")!} />
    );
    const benchmark = renderToStaticMarkup(
      <GameModeHero mode={getTrainingGameMode("athletic-trials")!} />
    );

    expect(rhythm).toContain("Rhythm lane");
    expect(rhythm).toContain("Rhythm");
    expect(mission).toContain("Mission lane");
    expect(mission).toContain("Mission");
    expect(benchmark).toContain("Benchmark lane");
    expect(benchmark).toContain("Personal benchmark");
  });

  it("keeps phone layouts stacked before expanding technical grids at sm", () => {
    const mode = getTrainingGameMode("athletic-trials")!;
    const challenge = getTrainingGameChallenge(
      "athletic-trials",
      "trial-first-step-explosion"
    )!;
    const hubMarkup = renderToStaticMarkup(
      <GameModesHub
        modes={listTrainingGameModes()}
        challengeCounts={{
          "just-lift": 5,
          "apocalyptic-training": 5,
          "athletic-trials": 5,
        }}
        sponsoredEvents={[]}
      />
    );
    const heroMarkup = renderToStaticMarkup(<GameModeHero mode={mode} />);
    const detailMarkup = renderToStaticMarkup(
      <ChallengeDetailPanel challenge={challenge} />
    );
    const breakdownMarkup = renderToStaticMarkup(
      <GameScoreBreakdown result={result} />
    );

    expect(hubMarkup).toContain("grid-cols-1");
    expect(hubMarkup).toContain("sm:grid-cols-3");
    expect(heroMarkup).toContain("grid-cols-1");
    expect(heroMarkup).toContain("sm:grid-cols-2");
    expect(detailMarkup).toContain("grid-cols-1");
    expect(detailMarkup).toContain("sm:grid-cols-2");
    expect(breakdownMarkup).toContain("grid-cols-1");
    expect(breakdownMarkup).toContain("sm:grid-cols-2");
  });

  it("uses casino-floor presentation for fair boards without inventing a funded purse", () => {
    const markup = renderToStaticMarkup(
      <ArcadeCompetitionOverview sponsoredEvents={[]} />
    );

    expect(markup).toContain("Vanta / The Floor");
    expect(markup).toContain("Four boards");
    expect(markup).toContain("Open");
    expect(markup).toContain("Climb");
    expect(markup).toContain("Lock-In");
    expect(markup).toContain("Crew");
    expect(markup).toContain("Prize floor");
    expect(markup).toContain("Athlete entry");
    expect(markup).toContain("$0");
    expect(markup).toContain("Purse source");
    expect(markup).toContain("Stay in the money");
    expect(markup).toContain("Arcade XP");
    expect(markup).toContain("XP ≠ cash");
    expect(markup).toContain("Sponsor slot ready");
    expect(markup).not.toContain("$10,000");
  });

  it("gives Athletic Trials a benchmark-specific hierarchy without a separate component tree", () => {
    const mode = getTrainingGameMode("athletic-trials")!;
    const challenge = getTrainingGameChallenge(
      "athletic-trials",
      "trial-first-step-explosion"
    )!;

    const heroMarkup = renderToStaticMarkup(<GameModeHero mode={mode} />);
    const detailMarkup = renderToStaticMarkup(
      <ChallengeDetailPanel challenge={challenge} />
    );

    expect(heroMarkup).toContain("Benchmark lane");
    expect(heroMarkup).toContain("Personal benchmark");
    expect(heroMarkup).toContain("Previous reliable attempts");
    expect(detailMarkup).toContain("Current trial emphasis");
    expect(detailMarkup).toContain("Speed 40%");
    expect(detailMarkup).toContain("Power 35%");
    expect(detailMarkup).toContain("Agility 25%");
    expect(detailMarkup).toContain(
      "does not create a new biomechanics model"
    );
  });
});
