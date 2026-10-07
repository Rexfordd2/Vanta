/** Which bottom-tab hub the current athlete route belongs to — used for aria-current / styling. */

export type AthleteTabHub = "home" | "grade" | "arena" | "progress";

export function getAthleteTabHub(
  pathname: string,
  gameMode: boolean
): AthleteTabHub | null {
  if (pathname === "/app") return "home";

  if (
    pathname.startsWith("/app/grade") ||
    pathname.startsWith("/app/capture") ||
    pathname.startsWith("/app/processing") ||
    pathname.startsWith("/app/result") ||
    pathname.startsWith("/app/compare")
  ) {
    return "grade";
  }

  if (
    gameMode &&
    (pathname.startsWith("/app/arena") ||
      pathname.startsWith("/app/trials") ||
      pathname.startsWith("/app/game-modes") ||
      pathname.startsWith("/app/session") ||
      pathname.startsWith("/app/metronome"))
  ) {
    return "arena";
  }

  if (pathname.startsWith("/app/progress")) return "progress";

  return null;
}

/** Map a bottom-nav target `href` to its hub — must stay in sync with AthleteNav item order. */
export function athleteNavHrefToHub(
  href: string,
  gameMode: boolean
): AthleteTabHub | null {
  if (href === "/app") return "home";
  if (href === "/app/grade") return "grade";
  if (href === "/app/progress") return "progress";
  if (
    gameMode &&
    (href === "/app/arena" || href === "/app/trials" || href === "/app/game-modes")
  ) {
    return "arena";
  }
  return null;
}

export function isAthleteNavItemActive(
  pathname: string,
  href: string,
  gameMode: boolean
): boolean {
  const hub = getAthleteTabHub(pathname, gameMode);
  const itemHub = athleteNavHrefToHub(href, gameMode);
  if (hub === null || itemHub === null) return false;

  // Home hub is exact pathname only — already reflected in hrefToHub (/app).
  return hub === itemHub;
}
