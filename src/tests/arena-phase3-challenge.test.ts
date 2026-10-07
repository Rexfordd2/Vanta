import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isSafeRelativeRedirect } from "@/lib/trust/safe-redirect";
import {
  arenaChallengeOutcomeCopy,
  arenaRecentChallengeLine,
} from "@/lib/arena/challenge-copy";
import {
  arenaChallengeUiStatus,
  canCancelArenaChallenge,
  canIssueArenaChallengeFromAttempt,
  lockPlayToChallengeMatch,
} from "@/lib/arena/challenge-ui";
import { buildArenaShareCard, isPrivateArenaSharePayload } from "@/lib/arena/async-duel";
import { ARENA_GENERIC_DISPLAY_LABEL } from "@/lib/arena/display-identity";

const squatRules = {
  gameSlug: "just-lift",
  path: "quick",
  objective: "technique",
  loadClass: "bodyweight",
  exerciseType: "squat",
  targetBpm: null,
  challengeId: "just-lift-squat-tempo-control",
  optionId: null,
  comparableKey: "just-lift|squat|technique",
};

describe("arena phase 3 challenge product", () => {
  it("maps domain state into simple athletic copy", () => {
    expect(arenaChallengeOutcomeCopy("win")).toBe("You won");
    expect(arenaChallengeOutcomeCopy("loss")).toBe("You lost");
    expect(arenaChallengeOutcomeCopy("tie")).toBe("Tie");
    expect(
      arenaChallengeUiStatus({
        matchStatus: "open",
        opponentJoined: false,
        iHaveScore: true,
        opponentHasScore: false,
      })
    ).toBe("sent");
    expect(
      arenaChallengeUiStatus({
        matchStatus: "active",
        opponentJoined: true,
        iHaveScore: false,
        opponentHasScore: true,
      })
    ).toBe("your_turn");
    expect(
      arenaChallengeUiStatus({
        matchStatus: "active",
        opponentJoined: true,
        iHaveScore: true,
        opponentHasScore: false,
      })
    ).toBe("waiting");
    expect(
      arenaRecentChallengeLine({
        gameLabel: "Just Lift",
        opponentLabel: "Alex",
        uiStatus: "complete",
        outcome: "win",
        myScore: 82,
        opponentScore: 77,
      }).detail
    ).toContain("W · 82–77");
  });

  it("rejects demo, unavailable, and missing scores as challenge origins", () => {
    expect(
      canIssueArenaChallengeFromAttempt({
        source: "demo",
        score: 99,
        measurementClass: "camera_estimated",
      })
    ).toEqual({ ok: false, error: "Demo scores cannot start a challenge." });
    expect(
      canIssueArenaChallengeFromAttempt({
        source: "unavailable",
        score: 99,
        measurementClass: "unavailable",
      }).ok
    ).toBe(false);
    expect(
      canIssueArenaChallengeFromAttempt({
        source: "pose",
        score: null,
        measurementClass: "camera_estimated",
      }).ok
    ).toBe(false);
    expect(
      canIssueArenaChallengeFromAttempt({
        source: "pose",
        score: 82,
        measurementClass: "camera_estimated",
      })
    ).toEqual({ ok: true });
  });

  it("locks opponent play to the originating comparable rules", () => {
    const locked = lockPlayToChallengeMatch({
      athleteId: "b",
      matchStatus: "active",
      gameSlug: "just-lift",
      rulesSnapshot: squatRules,
      playerIds: ["a", "b"],
      alreadyScored: false,
      clientGameSlug: "just-lift",
    });
    expect(locked.ok).toBe(true);
    if (!locked.ok) return;
    expect(locked.rules.exerciseType).toBe("squat");
    expect(locked.rules.objective).toBe("technique");

    expect(
      lockPlayToChallengeMatch({
        athleteId: "b",
        matchStatus: "active",
        gameSlug: "just-lift",
        rulesSnapshot: squatRules,
        playerIds: ["a", "b"],
        alreadyScored: false,
        clientGameSlug: "react",
      }).ok
    ).toBe(false);

    expect(
      lockPlayToChallengeMatch({
        athleteId: "c",
        matchStatus: "active",
        gameSlug: "just-lift",
        rulesSnapshot: squatRules,
        playerIds: ["a", "b"],
        alreadyScored: false,
      })
    ).toEqual({ ok: false, error: "This is not your challenge." });

    expect(
      lockPlayToChallengeMatch({
        athleteId: "b",
        matchStatus: "complete",
        gameSlug: "just-lift",
        rulesSnapshot: squatRules,
        playerIds: ["a", "b"],
        alreadyScored: false,
      }).ok
    ).toBe(false);

    expect(
      lockPlayToChallengeMatch({
        athleteId: "b",
        matchStatus: "cancelled",
        gameSlug: "just-lift",
        rulesSnapshot: squatRules,
        playerIds: ["a", "b"],
        alreadyScored: false,
      }).ok
    ).toBe(false);
  });

  it("lets the creator cancel only before the opponent has scored", () => {
    expect(
      canCancelArenaChallenge({
        isCreator: true,
        matchStatus: "open",
        opponentHasScore: false,
      })
    ).toBe(true);
    expect(
      canCancelArenaChallenge({
        isCreator: true,
        matchStatus: "open",
        opponentHasScore: true,
      })
    ).toBe(false);
    expect(
      canCancelArenaChallenge({
        isCreator: false,
        matchStatus: "open",
        opponentHasScore: false,
      })
    ).toBe(false);
  });

  it("keeps the public landing card free of private identifiers", () => {
    const card = buildArenaShareCard({
      challengerLabel: ARENA_GENERIC_DISPLAY_LABEL,
      gameSlug: "just-lift",
      scoreToBeat: 8240,
      measurementClass: "camera_estimated",
      rules: squatRules,
    });
    expect(card.headline).toBe("You've been challenged");
    expect(card.body).not.toMatch(/@|video|uuid|athlete_id/i);
    expect(
      isPrivateArenaSharePayload({
        headline: card.headline,
        body: card.body,
        scoreToBeat: card.scoreToBeat,
      })
    ).toBe(false);
  });

  it("preserves the challenge path through login without an open redirect", () => {
    expect(isSafeRelativeRedirect("/challenge/opaque-token")).toBe(true);
    expect(isSafeRelativeRedirect("https://evil.example/challenge/x")).toBe(false);
  });

  it("fails closed when challenge play cannot load a locked match", () => {
    const justLift = readFileSync(
      resolve(process.cwd(), "src/app/app/arena-just-lift-actions.ts"),
      "utf8"
    );
    const pack = readFileSync(
      resolve(process.cwd(), "src/app/app/arena-pack-actions.ts"),
      "utf8"
    );
    expect(justLift).toContain('error: "This challenge is no longer active."');
    expect(justLift).toContain('error: "This challenge has no locked rules."');
    expect(justLift).toContain('if (!match)');
    expect(pack).toContain("if (!match)");
    expect(pack).toContain('error: "This challenge is no longer active."');
    expect(
      readFileSync(
        resolve(process.cwd(), "src/components/arena/just-lift-result-screen.tsx"),
        "utf8"
      )
    ).toContain("result.canChallenge");
  });
});
