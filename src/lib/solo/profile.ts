/**
 * Solo mode: the 3-tap setup (sport, goal, music) kept in this browser.
 *
 * Nothing here is sent to the server. A profile that fails to parse is treated
 * as missing, so the athlete simply sees the setup again.
 */

import { isSoloSport, labSportFor, type SoloSport } from "@/lib/solo/sports";

export const SOLO_GOALS = [
  { id: "get-better", label: "Get better at my sport", line: "Sharper movement for game day." },
  { id: "get-stronger", label: "Get stronger", line: "Cleaner reps and more of them." },
  { id: "move-better", label: "Move and feel better", line: "Range, balance and control." },
  { id: "compete", label: "Compete and rank", line: "Beat your best, then beat others." },
] as const;

export const MUSIC_VIBES = [
  { id: "hype", label: "Hype", line: "Hip-hop, trap, drill." },
  { id: "heavy", label: "Heavy", line: "Rock and metal." },
  { id: "electric", label: "Electric", line: "EDM and house." },
  { id: "smooth", label: "Smooth", line: "R&B, Afrobeats, pop." },
  { id: "none", label: "No music", line: "Just a click track." },
] as const;

export type SoloGoalId = (typeof SOLO_GOALS)[number]["id"];
export type MusicVibeId = (typeof MUSIC_VIBES)[number]["id"];

export interface SoloProfile {
  sport: SoloSport;
  goal: SoloGoalId;
  music: MusicVibeId;
  /** ISO time the setup was finished. */
  savedAt: string;
}

export const SOLO_PROFILE_KEY = "vanta.solo.profile.v1";

function isGoal(v: unknown): v is SoloGoalId {
  return SOLO_GOALS.some((g) => g.id === v);
}

function isVibe(v: unknown): v is MusicVibeId {
  return MUSIC_VIBES.some((m) => m.id === v);
}

export function parseSoloProfile(raw: string | null): SoloProfile | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (!isSoloSport(o.sport) || !isGoal(o.goal) || !isVibe(o.music)) return null;
    const savedAt = typeof o.savedAt === "string" ? o.savedAt : new Date(0).toISOString();
    return { sport: o.sport, goal: o.goal, music: o.music, savedAt };
  } catch {
    return null;
  }
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadSoloProfile(): SoloProfile | null {
  return parseSoloProfile(storage()?.getItem(SOLO_PROFILE_KEY) ?? null);
}

export function saveSoloProfile(profile: Omit<SoloProfile, "savedAt">, now: Date = new Date()): SoloProfile {
  const full: SoloProfile = { ...profile, savedAt: now.toISOString() };
  try {
    storage()?.setItem(SOLO_PROFILE_KEY, JSON.stringify(full));
  } catch {
    // Private mode or full storage: the setup still works for this visit.
  }
  return full;
}

export function clearSoloProfile(): void {
  try {
    storage()?.removeItem(SOLO_PROFILE_KEY);
  } catch {
    // ignore
  }
}

/** The Movement Lab idea each sport starts with: short, easy to film, and a fair first grade. */
export const FIRST_SESSION_IDEA: Record<SoloSport, string> = {
  Football: "lunge-walk",
  Basketball: "vertical-hop",
  Volleyball: "approach-jump",
  Baseball: "swing-check",
  Softball: "swing-check",
  Track: "high-knees",
  Soccer: "toe-taps",
  Strength: "bodyweight-squat",
  "Just fitness": "bodyweight-squat",
};

/** Link into Movement Lab with the sport filter set and the first idea open. */
export function movementLabHref(sport: SoloSport, ideaId: string | null = FIRST_SESSION_IDEA[sport]): string {
  const params = new URLSearchParams({ sport: labSportFor(sport) });
  if (ideaId) params.set("idea", ideaId);
  return `/app/grade/movement-lab?${params.toString()}`;
}

export function goalLabel(id: SoloGoalId): string {
  return SOLO_GOALS.find((g) => g.id === id)?.label ?? "";
}

export function vibeLabel(id: MusicVibeId): string {
  return MUSIC_VIBES.find((m) => m.id === id)?.label ?? "";
}
