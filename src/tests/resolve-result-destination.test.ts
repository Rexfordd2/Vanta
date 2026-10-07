import { describe, expect, it } from "vitest";
import {
  extractAttemptIdFromUploadMetadata,
  resolveResultHref,
  resolveResultHrefFromCapture,
} from "@/lib/capture/resolve-result-destination";

describe("resolve result destination", () => {
  const repId = "rep-12345678-1234-1234-1234-123456789012";
  const attemptId = "attempt-1234-5678-90ab-cdef12345678";

  it("routes grade clips to normal result", () => {
    expect(
      resolveResultHref({ repId, resultDestination: "grade_result" })
    ).toBe(`/app/result/${repId}`);
  });

  it("routes game mode clips to game result when attemptId exists", () => {
    expect(
      resolveResultHref({ repId, attemptId, resultDestination: "game_result" })
    ).toBe(`/app/game-modes/result/${attemptId}`);
  });

  it("routes Just Lift Arena clips to the Arena result screen", () => {
    expect(
      resolveResultHref({
        repId,
        attemptId,
        resultDestination: "game_result",
        arenaGame: "just-lift",
      })
    ).toBe(`/app/arena/games/just-lift/result/${attemptId}`);
  });

  it("routes pack camera games to their Arena result screens", () => {
    expect(
      resolveResultHref({
        repId,
        attemptId,
        resultDestination: "game_result",
        arenaGame: "flight",
      })
    ).toBe(`/app/arena/games/flight/result/${attemptId}`);
  });

  it("extracts attemptId from upload metadata", () => {
    const attempt = extractAttemptIdFromUploadMetadata({
      trainingGame: { attemptId, gameModeId: "just-lift", challengeId: "x" },
    });
    expect(attempt).toBe(attemptId);
  });

  it("resolves from capture metadata bundle", () => {
    expect(
      resolveResultHrefFromCapture({
        repId,
        uploadMetadata: { trainingGame: { attemptId } },
        captureManifest: { resultDestination: "game_result", attemptId },
      })
    ).toBe(`/app/game-modes/result/${attemptId}`);
  });
});
