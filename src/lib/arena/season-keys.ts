import "server-only";

import { createHash } from "node:crypto";

/**
 * Must stay byte-for-byte identical to the competitor_key expression in
 * public.arena_season_competition_rows.
 */
export function arenaSeasonCompetitorKey(seasonId: string, athleteId: string): string {
  return createHash("sha256")
    .update(`athlete:${seasonId}:${athleteId}`, "utf8")
    .digest("hex")
    .slice(0, 24);
}

export function arenaCrewSeatKey(seedOrder: number): string {
  return `seat-${seedOrder}`;
}
