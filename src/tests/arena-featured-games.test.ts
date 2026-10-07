import { describe, expect, it } from "vitest";
import {
  ARENA_FEATURED_GAMES,
  getArenaFeaturedGame,
  isLiveArenaGame,
  listComingArenaGames,
  listLiveArenaGames,
} from "@/lib/arena/featured-games";

describe("arena featured games", () => {
  it("lists live working modes first", () => {
    const live = listLiveArenaGames();
    expect(live.map((game) => game.slug)).toEqual([
      "just-lift",
      "perfect-rep",
      "flight",
      "launch",
      "react",
      "beat-drop",
    ]);
    expect(live.every((game) => game.href)).toBe(true);
    expect(live.some((game) => game.slug === "metronome")).toBe(false);
  });

  it("never marks unfinished games as live", () => {
    for (const game of listComingArenaGames()) {
      expect(game.availability).toBe("coming");
      expect(game.href).toBeNull();
      expect(isLiveArenaGame(game.slug)).toBe(false);
    }
  });

  it("does not surface Apocalyptic Training as an Arena game", () => {
    expect(ARENA_FEATURED_GAMES.some((game) => game.slug.includes("apocalyptic"))).toBe(
      false
    );
    expect(getArenaFeaturedGame("apocalyptic-training")).toBeNull();
  });
});
