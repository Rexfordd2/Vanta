import { describe, expect, it } from "vitest";
import {
  TRAINING_GAME_CHALLENGES,
  TRAINING_GAME_MODES,
  getTrainingGameChallenge,
} from "@/lib/game/training-game-config";

describe("training game config", () => {
  it("defines all required game modes", () => {
    expect(TRAINING_GAME_MODES.map((mode) => mode.id)).toEqual(
      expect.arrayContaining(["just-lift", "apocalyptic-training", "athletic-trials"])
    );
  });

  it("provides multiple challenges for each mode", () => {
    for (const mode of TRAINING_GAME_MODES) {
      const count = TRAINING_GAME_CHALLENGES.filter(
        (challenge) => challenge.modeId === mode.id
      ).length;
      expect(count).toBeGreaterThanOrEqual(3);
    }
  });

  it("resolves challenge by id and slug", () => {
    const challenge = TRAINING_GAME_CHALLENGES[0]!;
    expect(getTrainingGameChallenge(challenge.modeId, challenge.id)?.id).toBe(challenge.id);
    expect(getTrainingGameChallenge(challenge.modeId, challenge.slug)?.id).toBe(challenge.id);
  });
});
