/**
 * Solo mode: the sports an athlete can train for on their own.
 *
 * The first seven are the core training sports and always show first, in this
 * order, on the setup screen and in Movement Lab. "Strength" and "Just fitness"
 * cover gym training and general fitness. "Just fitness" maps to the "Any"
 * filter in Movement Lab, which shows every idea.
 */

export const CORE_SPORTS = [
  "Football",
  "Basketball",
  "Volleyball",
  "Baseball",
  "Softball",
  "Track",
  "Soccer",
] as const;

export type CoreSport = (typeof CORE_SPORTS)[number];

/** What the setup screen offers, in order. */
export const SOLO_SPORT_CHOICES = [...CORE_SPORTS, "Strength", "Just fitness"] as const;

export type SoloSport = (typeof SOLO_SPORT_CHOICES)[number];

export function isSoloSport(value: unknown): value is SoloSport {
  return typeof value === "string" && (SOLO_SPORT_CHOICES as readonly string[]).includes(value);
}

/** The Movement Lab sport filter for a setup choice. */
export function labSportFor(sport: SoloSport): string {
  return sport === "Just fitness" ? "Any" : sport;
}

/**
 * Orders a list of sports with "Any" first, then the core sports in their set
 * order, then everything else alphabetically. Sports in the core list are
 * always included, even when no idea names them yet.
 */
export function orderSports(sports: Iterable<string>): string[] {
  const set = new Set<string>(sports);
  set.delete("Any");
  const core = CORE_SPORTS as readonly string[];
  const rest = [...set].filter((s) => !core.includes(s)).sort();
  return ["Any", ...core, ...rest];
}
