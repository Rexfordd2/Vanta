import type {
  ArenaMeasurementClass,
  ChallengeAttemptScoreAuthority,
  ChallengeAttemptScoreStatus,
} from "@/lib/supabase/database.types";

/**
 * Competition integrity for a single Arena result.
 *
 * `competitionEligible` means the server decided the score from evidence it
 * accepted, bound to this match, and finalized it. That is enough for fun
 * rankings, seasons, and crews.
 *
 * `prizeEligible` is stricter and is false today for every result: the server
 * scores client-captured pose landmarks and on-device React timing, and there
 * is no identity verification or independent review. Cash or prize events
 * must stay off until every blocker below is cleared. No UI badge reads
 * "verified" from this.
 */
export const ARENA_PRIZE_BLOCKERS = [
  "client_pose_evidence",
  "local_device_timing",
  "no_identity_verification",
  "no_independent_review",
  "legacy_or_unscored",
  "not_server_scored",
  "not_finalized",
  "self_reported",
] as const;
export type ArenaPrizeBlocker = (typeof ARENA_PRIZE_BLOCKERS)[number];

export type ArenaIntegrityInput = {
  scoreAuthority: ChallengeAttemptScoreAuthority | null;
  scoreStatus: ChallengeAttemptScoreStatus | null;
  measurementClass: ArenaMeasurementClass | null;
  identityVerified?: boolean;
  independentlyReviewed?: boolean;
};

export type ArenaIntegrityResult = {
  competitionEligible: boolean;
  prizeEligible: false;
  blockers: ArenaPrizeBlocker[];
};

const SERVER_AUTHORITIES: readonly ChallengeAttemptScoreAuthority[] = [
  "server_analysis",
  "server_local_device",
  "server_copy",
];

export function evaluateArenaResultIntegrity(input: ArenaIntegrityInput): ArenaIntegrityResult {
  const blockers: ArenaPrizeBlocker[] = [];
  const authority = input.scoreAuthority;

  if (authority == null || authority === "legacy" || authority === "pending") {
    blockers.push("legacy_or_unscored");
  } else if (!SERVER_AUTHORITIES.includes(authority)) {
    blockers.push("not_server_scored");
  }
  if (input.scoreStatus !== "finalized") blockers.push("not_finalized");
  if (input.measurementClass === "manual") blockers.push("self_reported");
  if (
    input.measurementClass === "camera_estimated" ||
    input.measurementClass === "camera_verified" ||
    authority === "server_analysis"
  ) {
    blockers.push("client_pose_evidence");
  }
  if (input.measurementClass === "local_device" || authority === "server_local_device") {
    blockers.push("local_device_timing");
  }
  if (input.identityVerified !== true) blockers.push("no_identity_verification");
  if (input.independentlyReviewed !== true) blockers.push("no_independent_review");

  const competitionEligible =
    authority != null &&
    SERVER_AUTHORITIES.includes(authority) &&
    input.scoreStatus === "finalized" &&
    input.measurementClass !== "manual" &&
    input.measurementClass !== "unavailable";

  return {
    competitionEligible,
    prizeEligible: false,
    blockers: [...new Set(blockers)],
  };
}

export const ARENA_PRIZE_INTEGRITY_COPY =
  "Arena scores are for competition and bragging rights. No cash, prizes, or wagers.";
