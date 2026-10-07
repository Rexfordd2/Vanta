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

  it("maps arena and legacy game-mode routes to the arena hub when enabled", () => {
    expect(getAthleteTabHub("/app/arena", true)).toBe("arena");
    expect(getAthleteTabHub("/app/arena/play", true)).toBe("arena");
    expect(getAthleteTabHub("/app/arena/challenge", true)).toBe("arena");
    expect(getAthleteTabHub("/app/arena/event", true)).toBe("arena");
    expect(getAthleteTabHub("/app/arena/rankings", true)).toBe("arena");
    expect(getAthleteTabHub("/app/game-modes", true)).toBe("arena");
    expect(getAthleteTabHub("/app/game-modes/just-lift", true)).toBe("arena");
    expect(getAthleteTabHub("/app/trials", true)).toBe("arena");
    expect(getAthleteTabHub("/app/metronome", true)).toBe("arena");
    expect(athleteNavHrefToHub("/app/arena", true)).toBe("arena");
    expect(athleteNavHrefToHub("/app/game-modes", true)).toBe("arena");
    expect(athleteNavHrefToHub("/app/trials", true)).toBe("arena");
  });

  it("activates the Arena nav item on arena and legacy game-mode routes only when enabled", () => {
    expect(isAthleteNavItemActive("/app/arena", "/app/arena", false)).toBe(false);
    expect(isAthleteNavItemActive("/app/arena", "/app/arena", true)).toBe(true);
    expect(isAthleteNavItemActive("/app/game-modes/just-lift", "/app/arena", true)).toBe(
      true
    );
    expect(isAthleteNavItemActive("/app/metronome", "/app/arena", true)).toBe(true);
    expect(isAthleteNavItemActive("/app/game-modes", "/app/game-modes", true)).toBe(true);
  });
});
