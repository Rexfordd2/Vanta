export const ARENA_MATCH_TYPES = [
  "solo",
  "async_duel",
  "live_duel",
  "group",
  "event",
] as const;
export type ArenaMatchType = (typeof ARENA_MATCH_TYPES)[number];

export const ARENA_MATCH_STATUSES = [
  "draft",
  "open",
  "active",
  "complete",
  "cancelled",
] as const;
export type ArenaMatchStatus = (typeof ARENA_MATCH_STATUSES)[number];

export const ARENA_MATCH_VISIBILITIES = [
  "private",
  "participants",
  "event_display",
] as const;
export type ArenaMatchVisibility = (typeof ARENA_MATCH_VISIBILITIES)[number];

export const ARENA_PLAYER_JOIN_STATUSES = [
  "invited",
  "joined",
  "declined",
  "forfeited",
] as const;
export type ArenaPlayerJoinStatus = (typeof ARENA_PLAYER_JOIN_STATUSES)[number];

export const ARENA_MEASUREMENT_CLASSES = [
  "camera_verified",
  "camera_estimated",
  "connected_hardware",
  "local_device",
  "manual",
  "unavailable",
] as const;
export type ArenaMeasurementClass = (typeof ARENA_MEASUREMENT_CLASSES)[number];

export const ARENA_INVITE_STATUSES = [
  "pending",
  "redeemed",
  "expired",
  "revoked",
] as const;
export type ArenaInviteStatus = (typeof ARENA_INVITE_STATUSES)[number];

export const ARENA_RULES_VERSION = "arena-rules-v1";
export const ARENA_SCORING_VERSION = "arena-scoring-v1";

export const RANKED_MEASUREMENT_CLASSES: readonly ArenaMeasurementClass[] = [
  "camera_verified",
  "camera_estimated",
  "connected_hardware",
  "local_device",
];
