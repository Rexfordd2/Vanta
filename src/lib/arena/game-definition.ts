import type { Route } from "next";
import type { ArenaMatchType } from "@/lib/arena/types";
import type { MovementId } from "@/types/movements";

export const ARENA_PACK_SLUGS = [
  "just-lift",
  "perfect-rep",
  "flight",
  "launch",
  "react",
  "beat-drop",
  "collapse-runner",
  "move-on-cue",
] as const;
export type ArenaPackSlug = (typeof ARENA_PACK_SLUGS)[number];

export const ARENA_CAMERA_GAME_SLUGS = [
  "just-lift",
  "perfect-rep",
  "flight",
  "launch",
  "beat-drop",
] as const;
export type ArenaCameraGameSlug = (typeof ARENA_CAMERA_GAME_SLUGS)[number];

export const ARENA_GAME_AVAILABILITIES = ["live", "labeled_future", "hidden"] as const;
export type ArenaGameAvailabilityState = (typeof ARENA_GAME_AVAILABILITIES)[number];

export const ARENA_EQUIPMENT_REQUIREMENTS = [
  "phone_camera",
  "phone_only",
  "metronome_or_music",
] as const;
export type ArenaEquipmentRequirement = (typeof ARENA_EQUIPMENT_REQUIREMENTS)[number];

export type ArenaHardwareAdapter = {
  id: string;
  label: string;
  fills: readonly string[];
  measurementClass: "connected_hardware" | "camera_verified";
  available: boolean;
};

/** "points": an open-ended game score (Collapse Runner), not on the 0–100 scale. */
export type ArenaGameScoringField = "movement" | "rhythm" | "react" | "mixed" | "points";

export type ArenaGameOption = {
  id: string;
  label: string;
  detail: string;
  movementId: MovementId;
  exerciseType: string;
  challengeId: string;
  gameModeId: "just-lift" | "athletic-trials";
  proxy?: boolean;
};

export type ArenaGameDefinition = {
  slug: ArenaPackSlug;
  name: string;
  description: string;
  instructions: string;
  equipmentRequirement: ArenaEquipmentRequirement;
  scoringModel: string;
  scoringField: ArenaGameScoringField;
  measurementRequirements: readonly string[];
  comparableResultKeyParts: readonly string[];
  safetyConstraints: readonly string[];
  supportedMatchTypes: readonly ArenaMatchType[];
  availability: ArenaGameAvailabilityState;
  href: Route | null;
  hardwareAdapters: readonly ArenaHardwareAdapter[];
  options: readonly ArenaGameOption[];
  honestLimitations: readonly string[];
  /**
   * "adults_beta": playable only by athletes whose age band is 18_plus, and
   * kept off the shared game lists, events, parties and challenges.
   */
  audience?: "everyone" | "adults_beta";
};

/** Live camera games played in real time on the phone, not from an upload. */
export const ARENA_LIVE_MOVEMENT_GAME_SLUGS = ["collapse-runner", "move-on-cue"] as const;
export type ArenaLiveMovementGameSlug = (typeof ARENA_LIVE_MOVEMENT_GAME_SLUGS)[number];

export function isArenaLiveMovementGameSlug(value: string): value is ArenaLiveMovementGameSlug {
  return (ARENA_LIVE_MOVEMENT_GAME_SLUGS as readonly string[]).includes(value);
}

export function isArenaPackSlug(value: string): value is ArenaPackSlug {
  return (ARENA_PACK_SLUGS as readonly string[]).includes(value);
}

export function isArenaCameraGameSlug(value: string): value is ArenaCameraGameSlug {
  return (ARENA_CAMERA_GAME_SLUGS as readonly string[]).includes(value);
}

/** Phase 4 Party Mode: only games with a proven standalone competition loop. */
export const ARENA_PARTY_GAME_SLUGS = ["just-lift", "react"] as const;
export type ArenaPartyGameSlug = (typeof ARENA_PARTY_GAME_SLUGS)[number];

export function isArenaPartyGame(slug: string): boolean {
  return (ARENA_PARTY_GAME_SLUGS as readonly string[]).includes(slug);
}
