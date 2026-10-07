import { describe, expect, it } from "vitest";
import {
  athleteNavHrefToHub,
  getAthleteTabHub,
  isAthleteNavItemActive,
} from "@/components/nav/athlete-route-active";

describe("athlete route active mapping", () => {
  it("does not map game-mode or arena routes to a hub when flag is disabled", () => {
    expect(getAthleteTabHub("/app/game-modes", false)).toBeNull();
    expect(getAthleteTabHub("/app/arena", false)).toBeNull();
    expect(athleteNavHrefToHub("/app/game-modes", false)).toBeNull();
    expect(athleteNavHrefToHub("/app/arena", false)).toBeNull();
  });

  it("maps Arcade and nested Arena routes to the Arcade (trials) hub when enabled", () => {
    expect(getAthleteTabHub("/app/game-modes", true)).toBe("trials");
    expect(getAthleteTabHub("/app/game-modes/just-lift", true)).toBe("trials");
    expect(getAthleteTabHub("/app/arena", true)).toBe("trials");
    expect(getAthleteTabHub("/app/arena/play", true)).toBe("trials");
    expect(getAthleteTabHub("/app/arena/room/new", true)).toBe("trials");
    expect(getAthleteTabHub("/app/arena/challenge", true)).toBe("trials");
    expect(getAthleteTabHub("/app/arena/event", true)).toBe("trials");
    expect(getAthleteTabHub("/app/trials", true)).toBe("trials");
    expect(getAthleteTabHub("/app/metronome", true)).toBe("trials");
    expect(athleteNavHrefToHub("/app/game-modes", true)).toBe("trials");
    expect(athleteNavHrefToHub("/app/trials", true)).toBe("trials");
  });

  it("keeps the Arcade tab as the only competitive nav item", () => {
    expect(athleteNavHrefToHub("/app/arena", true)).toBeNull();
    expect(isAthleteNavItemActive("/app/game-modes", "/app/game-modes", false)).toBe(false);
    expect(isAthleteNavItemActive("/app/game-modes", "/app/game-modes", true)).toBe(true);
    expect(isAthleteNavItemActive("/app/arena/room/abc", "/app/game-modes", true)).toBe(true);
    expect(isAthleteNavItemActive("/app/metronome", "/app/game-modes", true)).toBe(true);
  });
});
