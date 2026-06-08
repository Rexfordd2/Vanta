import { describe, expect, it } from "vitest";
import {
  athleteNavHrefToHub,
  getAthleteTabHub,
  isAthleteNavItemActive,
} from "@/components/nav/athlete-route-active";

describe("athlete route active mapping", () => {
  it("does not map game-mode routes to trials hub when flag is disabled", () => {
    expect(getAthleteTabHub("/app/game-modes", false)).toBeNull();
    expect(athleteNavHrefToHub("/app/game-modes", false)).toBeNull();
  });

  it("maps game-mode routes to trials hub when flag is enabled", () => {
    expect(getAthleteTabHub("/app/game-modes", true)).toBe("trials");
    expect(getAthleteTabHub("/app/game-modes/just-lift", true)).toBe("trials");
    expect(athleteNavHrefToHub("/app/game-modes", true)).toBe("trials");
  });

  it("activates trials nav item on game-mode routes only when enabled", () => {
    expect(isAthleteNavItemActive("/app/game-modes", "/app/game-modes", false)).toBe(false);
    expect(isAthleteNavItemActive("/app/game-modes", "/app/game-modes", true)).toBe(true);
  });
});
