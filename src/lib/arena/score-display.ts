import { getArenaGameDefinition } from "@/lib/arena/game-pack";

/**
 * Format an accepted Arena competition score for display.
 * Does not clamp to 0–100. The stored score stays authoritative.
 */
export function formatArenaCompetitionScore(
  score: number | null | undefined
): string {
  if (score == null || !Number.isFinite(score)) return "—";
  return Number.isInteger(score)
    ? score.toLocaleString("en-US")
    : score.toLocaleString("en-US", { maximumFractionDigits: 1 });
}

/**
 * Movement / rhythm / mixed games stay on the 0–100 ScoreChip scale.
 * React (and unknown unbounded ranking scores) do not.
 */
export function arenaUsesHundredPointScoreDisplay(
  gameSlug: string | undefined
): boolean {
  if (!gameSlug) return false;
  const game = getArenaGameDefinition(gameSlug);
  if (!game) return false;
  return (
    game.scoringField === "movement" ||
    game.scoringField === "rhythm" ||
    game.scoringField === "mixed"
  );
}

export function arenaScoreChipUsesHundredScale(
  gameSlug: string | undefined,
  score: number
): boolean {
  if (arenaUsesHundredPointScoreDisplay(gameSlug)) return true;
  if (gameSlug) return false;
  return Number.isFinite(score) && score >= 0 && score <= 100;
}
