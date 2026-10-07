import { isArenaCameraGameSlug } from "@/lib/arena/game-definition";
import type { CaptureResultDestination } from "@/types/capture-session-manifest";

export type ResultHref =
  | `/app/result/${string}`
  | `/app/game-modes/result/${string}`
  | `/app/arena/games/${string}/result/${string}`;

export function resolveResultHref(input: {
  repId: string;
  attemptId?: string | null;
  resultDestination?: CaptureResultDestination | null;
  arenaGame?: string | null;
}): ResultHref {
  if (
    input.attemptId &&
    (input.resultDestination === "game_result" || input.resultDestination == null)
  ) {
    if (input.arenaGame && isArenaCameraGameSlug(input.arenaGame)) {
      return `/app/arena/games/${input.arenaGame}/result/${input.attemptId}`;
    }
    return `/app/game-modes/result/${input.attemptId}`;
  }
  if (input.resultDestination === "game_result" && input.attemptId) {
    if (input.arenaGame && isArenaCameraGameSlug(input.arenaGame)) {
      return `/app/arena/games/${input.arenaGame}/result/${input.attemptId}`;
    }
    return `/app/game-modes/result/${input.attemptId}`;
  }
  return `/app/result/${input.repId}`;
}

export function extractAttemptIdFromUploadMetadata(
  uploadMetadata: unknown
): string | null {
  if (!uploadMetadata || typeof uploadMetadata !== "object") return null;
  const trainingGame = (uploadMetadata as { trainingGame?: unknown }).trainingGame;
  if (!trainingGame || typeof trainingGame !== "object") return null;
  const attemptId = (trainingGame as { attemptId?: unknown }).attemptId;
  return typeof attemptId === "string" ? attemptId : null;
}

export function extractArenaGameFromUploadMetadata(
  uploadMetadata: unknown
): string | null {
  if (!uploadMetadata || typeof uploadMetadata !== "object") return null;
  const trainingGame = (uploadMetadata as { trainingGame?: unknown }).trainingGame;
  if (!trainingGame || typeof trainingGame !== "object") return null;
  const arenaGame = (trainingGame as { arenaGame?: unknown }).arenaGame;
  return typeof arenaGame === "string" ? arenaGame : null;
}

export function extractResultDestinationFromManifest(
  captureManifest: unknown
): CaptureResultDestination | null {
  if (!captureManifest || typeof captureManifest !== "object") return null;
  const dest = (captureManifest as { resultDestination?: unknown }).resultDestination;
  if (dest === "grade_result" || dest === "game_result") return dest;
  return null;
}

export function resolveResultHrefFromCapture(input: {
  repId: string;
  uploadMetadata?: unknown;
  captureManifest?: unknown;
}): ResultHref {
  const attemptId =
    extractAttemptIdFromUploadMetadata(input.uploadMetadata) ??
    (input.captureManifest &&
    typeof input.captureManifest === "object" &&
    typeof (input.captureManifest as { attemptId?: unknown }).attemptId === "string"
      ? (input.captureManifest as { attemptId: string }).attemptId
      : null);

  const resultDestination =
    extractResultDestinationFromManifest(input.captureManifest) ??
    (attemptId ? "game_result" : "grade_result");

  return resolveResultHref({
    repId: input.repId,
    attemptId,
    resultDestination,
    arenaGame: extractArenaGameFromUploadMetadata(input.uploadMetadata),
  });
}
