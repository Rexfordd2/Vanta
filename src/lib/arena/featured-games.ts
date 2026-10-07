import type { Route } from "next";
import { listLiveArenaGamePack } from "@/lib/arena/game-pack";

export type ArenaGameAvailability = "live" | "coming";

export type ArenaFeaturedGame = {
  slug: string;
  name: string;
  summary: string;
  availability: ArenaGameAvailability;
  href: Route | null;
};

/**
 * Arena featured-game catalog for the shell.
 * Live entries must already be playable. Coming entries are labeled — never
 * presented as operational.
 */
export const ARENA_FEATURED_GAMES: readonly ArenaFeaturedGame[] = listLiveArenaGamePack().map(
  (game) => ({
    slug: game.slug,
    name: game.name,
    summary: game.description,
    availability: "live" as const,
    href: game.href,
  })
);

export function listLiveArenaGames(): ArenaFeaturedGame[] {
  return ARENA_FEATURED_GAMES.filter((game) => game.availability === "live");
}

export function listComingArenaGames(): ArenaFeaturedGame[] {
  return ARENA_FEATURED_GAMES.filter((game) => game.availability === "coming");
}

export function getArenaFeaturedGame(slug: string): ArenaFeaturedGame | null {
  return ARENA_FEATURED_GAMES.find((game) => game.slug === slug) ?? null;
}

export function isLiveArenaGame(slug: string): boolean {
  return getArenaFeaturedGame(slug)?.availability === "live";
}
