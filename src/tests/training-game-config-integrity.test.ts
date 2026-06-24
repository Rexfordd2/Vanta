import { describe, expect, it } from "vitest";
import {
  buildPersistedChallengeSlug,
  challengeTagSegmentForChallenge,
  getTrainingGameChallenge,
  TRAINING_GAME_CHALLENGES,
  TRAINING_GAME_MODES,
} from "@/lib/game/training-game-config";
import { movementIdForExerciseType } from "@/lib/game/challenge-movement-map";
import { generateCaptureTag } from "@/lib/capture/capture-session-manifest";
import { MOVEMENT_REGISTRY } from "@/types/movements";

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

  it("uses challenge slug (not id tail) in capture tags", () => {
    const squatTag = generateCaptureTag({
      captureSessionId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      entryPoint: "game_mode",
      gameModeId: "just-lift",
      challengeId: "just-lift-squat-tempo-control",
      movementId: "landing-mechanics",
      cameraAngle: "side",
      targetBpm: 60,
    });
    expect(squatTag).toContain("SQUATTEMPOCO");
    expect(squatTag).not.toContain("CONTROL-");
    expect(squatTag).not.toContain("FIRSTSTEPACC");
    expect(squatTag).toContain("LANDINGMECHA");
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
});
