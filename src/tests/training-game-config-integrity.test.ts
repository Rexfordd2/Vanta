import { describe, expect, it } from "vitest";
import {
  buildPersistedChallengeSlug,
  challengeTagSegmentForChallenge,
  captureMovementTokenForChallenge,
  getTrainingGameChallenge,
  listChallengesForMode,
  TRAINING_GAME_CHALLENGES,
  TRAINING_GAME_MODES,
} from "@/lib/game/training-game-config";
import {
  captureMovementTokenForExerciseType,
  movementIdForExerciseType,
} from "@/lib/game/challenge-movement-map";
import { generateCaptureTag } from "@/lib/capture/capture-session-manifest";
import { MOVEMENT_REGISTRY } from "@/types/movements";

const ATHLETIC_JUMP_TOKENS = ["BASICJUMPTAK", "JUMPTAKEOFF"];
const ACCELERATION_TOKENS = ["FIRSTSTEPACC"];
const LANDING_TOKENS = ["LANDINGMECHA"];

function buildGameModeTag(
  challengeId: string,
  movementId: string,
  exerciseType?: string,
  captureMovementToken?: string
) {
  return generateCaptureTag({
    captureSessionId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    entryPoint: "game_mode",
    gameModeId: "just-lift",
    challengeId,
    movementId: movementId as "landing-mechanics",
    exerciseType,
    captureMovementToken,
    cameraAngle: "side",
    targetBpm: 60,
  });
}

describe("training game config integrity", () => {
  it("maps every challenge exercise type to a registered movement", () => {
    for (const challenge of TRAINING_GAME_CHALLENGES) {
      expect(challenge.movementId).toBe(movementIdForExerciseType(challenge.exerciseType));
      expect(MOVEMENT_REGISTRY[challenge.movementId as keyof typeof MOVEMENT_REGISTRY]).toBeDefined();
    }
  });

  it("keeps unique challenge ids and slugs per mode", () => {
    for (const mode of TRAINING_GAME_MODES) {
      const challenges = TRAINING_GAME_CHALLENGES.filter((c) => c.modeId === mode.id);
      const ids = challenges.map((c) => c.id);
      const slugs = challenges.map((c) => c.slug);
      expect(new Set(ids).size).toBe(ids.length);
      expect(new Set(slugs).size).toBe(slugs.length);
    }
  });

  it("does not cross-pollute squat and acceleration metadata", () => {
    const squat = getTrainingGameChallenge("just-lift", "squat-tempo-control")!;
    const acceleration = getTrainingGameChallenge("athletic-trials", "first-step-explosion")!;

    expect(squat.exerciseType).toBe("squat");
    expect(squat.movementId).not.toBe("basic-jump-takeoff");
    expect(squat.movementId).not.toBe("first-step-acceleration");

    expect(acceleration.exerciseType).toBe("sprint");
    expect(acceleration.movementId).toBe("first-step-acceleration");
    expect(acceleration.movementId).not.toBe("landing-mechanics");
  });

  it("tags Squat Tempo Control with squat-specific movement token", () => {
    const squat = getTrainingGameChallenge("just-lift", "squat-tempo-control")!;
    const squatToken = captureMovementTokenForExerciseType(squat.exerciseType);
    expect(squatToken).toBe("SQUATTEMPO");

    const squatTag = buildGameModeTag(
      squat.id,
      squat.movementId,
      squat.exerciseType,
      squatToken
    );
    expect(squatTag).toContain("SQUATTEMPOCO");
    expect(squatTag).toContain("SQUATTEMPO");
    expect(squatTag).not.toContain("CONTROL-");
    for (const forbidden of [...ACCELERATION_TOKENS, ...ATHLETIC_JUMP_TOKENS, ...LANDING_TOKENS]) {
      expect(squatTag).not.toContain(forbidden);
    }
  });

  it("does not tag Just Lift squat/push-up/lunge with jump or acceleration tokens", () => {
    const justLift = listChallengesForMode("just-lift");
    for (const challenge of justLift) {
      const token = captureMovementTokenForExerciseType(challenge.exerciseType);
      const tag = buildGameModeTag(challenge.id, challenge.movementId, challenge.exerciseType, token);

      if (challenge.exerciseType === "squat") {
        expect(token).toBe("SQUATTEMPO");
        expect(tag).toContain("SQUATTEMPO");
      }
      if (challenge.exerciseType === "push_up") {
        expect(token).toBe("PUSHUP");
        expect(tag).toContain("PUSHUP");
      }
      if (challenge.exerciseType === "lunge") {
        expect(token).toBe("LUNGE");
        expect(tag).toContain("LUNGE");
      }

      if (challenge.exerciseType !== "jump") {
        for (const forbidden of ATHLETIC_JUMP_TOKENS) {
          expect(tag).not.toContain(forbidden);
        }
      }
      if (challenge.exerciseType !== "sprint" && challenge.exerciseType !== "custom_combo") {
        for (const forbidden of ACCELERATION_TOKENS) {
          expect(tag).not.toContain(forbidden);
        }
      }
      if (challenge.exerciseType === "squat" || challenge.exerciseType === "push_up") {
        for (const forbidden of LANDING_TOKENS) {
          expect(tag).not.toContain(forbidden);
        }
      }
    }
  });

  it("uses challenge slug (not id tail) in capture tags", () => {
    const squatTag = buildGameModeTag(
      "just-lift-squat-tempo-control",
      "landing-mechanics",
      "squat",
      "SQUATTEMPO"
    );
    expect(squatTag).toContain("SQUATTEMPOCO");
    expect(squatTag).not.toContain("CONTROL-");
    expect(squatTag).not.toContain("FIRSTSTEPACC");
    expect(squatTag).not.toContain("LANDINGMECHA");
  });

  it("builds persisted leaderboard keys from mode and challenge id", () => {
    const challenge = getTrainingGameChallenge("just-lift", "squat-tempo-control")!;
    expect(buildPersistedChallengeSlug(challenge.modeId, challenge.id)).toBe(
      "just-lift:just-lift-squat-tempo-control"
    );
  });

  it("resolves tag segments for slug or full id", () => {
    expect(challengeTagSegmentForChallenge("squat-tempo-control")).toBe("SQUATTEMPOCO");
    expect(challengeTagSegmentForChallenge("just-lift-squat-tempo-control")).toBe("SQUATTEMPOCO");
    expect(challengeTagSegmentForChallenge("first-step-explosion")).toBe("FIRSTSTEPEXP");
  });

  it("resolves capture movement tokens from challenge id", () => {
    expect(captureMovementTokenForChallenge("squat-tempo-control")).toBe("SQUATTEMPO");
    expect(captureMovementTokenForChallenge("first-step-explosion")).toBe("FIRSTSTEPACC");
    expect(captureMovementTokenForChallenge("explosive-jump-timing")).toBe("JUMPTAKEOFF");
  });

  it("grade game context does not fall back to first-step-acceleration token", () => {
    const gradeTag = generateCaptureTag({
      captureSessionId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      entryPoint: "grade",
      movementId: "basic-jump-takeoff",
      cameraAngle: "side",
    });
    expect(gradeTag).toContain("BASICJUMPTAK");
    expect(gradeTag).not.toContain("FIRSTSTEPACC");
  });
});
