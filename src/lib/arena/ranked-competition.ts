/**
 * Ranked competition design (ranked-design-v1): the score taxonomy, the
 * competition pool key and server-side submission validation, as pure
 * functions.
 *
 * DESIGN ONLY. Nothing in production imports this file, no database change
 * goes with it, and ranked camera scores stay off: RANKED_CAMERA_APPROVED is
 * false and every valid camera submission comes back as practice. The design
 * and its reasons are in docs/scoring/ranked-camera-competition.md.
 *
 * The same file lives in GameSpeed (src/scoring/rankedCompetition.ts) so both
 * apps describe results the same way. Keep the two copies identical.
 *
 * Plausibility, not proof: passing these checks means the submission is
 * internally consistent and fits the server's own clock and the course the
 * server built. It does not show that a person physically did the movement.
 */

export const RANKED_DESIGN_VERSION = "ranked-design-v1";

/** Ranked camera results stay off until the owner approves the rollout. */
export const RANKED_CAMERA_APPROVED = false as const;

/* ---------- taxonomy ---------- */

/** How the player gave their answers. A new column; null on older rows. */
export const INPUT_METHODS = [
  "touch",
  "body_camera",
  "head_camera",
  "voice_level",
  "connected_hardware",
] as const;
export type InputMethod = (typeof INPUT_METHODS)[number];

/** Mirrors the arena_measurement_class enum in the Vanta database. */
export const MEASUREMENT_CLASSES = [
  "camera_verified",
  "camera_estimated",
  "connected_hardware",
  "local_device",
  "manual",
  "unavailable",
] as const;
export type MeasurementClass = (typeof MEASUREMENT_CLASSES)[number];

export const CUE_MODALITIES = ["visual", "audio", "visual_audio", "none"] as const;
export type CueModality = (typeof CUE_MODALITIES)[number];

/**
 * practice: saved for the player only, never ranked.
 * ranked: server-checked and placed on a board with identical pools only.
 * verified: reserved. Nothing can reach it today; see VERIFIED_BLOCKERS.
 */
export const RESULT_TIERS = ["practice", "ranked", "verified"] as const;
export type ResultTier = (typeof RESULT_TIERS)[number];

export const VERIFIED_BLOCKERS = [
  "no_independent_measurement",
  "no_identity_verification",
  "no_independent_review",
  "client_reported_events",
] as const;

/**
 * The class a result must carry for each input. Camera inputs are always
 * estimates; nothing here ever produces camera_verified. A voice level has
 * no ranked class yet, so it can only be practice.
 */
export function expectedMeasurementClass(input: InputMethod): MeasurementClass | null {
  switch (input) {
    case "touch":
      return "local_device";
    case "body_camera":
    case "head_camera":
      return "camera_estimated";
    case "connected_hardware":
      return "connected_hardware";
    case "voice_level":
      return null;
    default:
      return null;
  }
}

export function isCameraInput(input: InputMethod): boolean {
  return input === "body_camera" || input === "head_camera";
}

/* ---------- competition pools ---------- */

/**
 * Two results are compared only when every one of these matches. Anything
 * that changes what the score means gets its own dimension, so a new rule,
 * input, difficulty, cue type, movement set or scoring formula starts a new
 * board instead of joining an old one.
 */
export type CompetitionPool = {
  gameSlug: string;
  /** Game logic version that builds the course or cues, e.g. collapse-v1. */
  gameBuild: string;
  /** Per-game rules, e.g. collapse-runner/r1. */
  rulesetId: string;
  /** Formula that turns events into a score. */
  scoringVersion: string;
  measurementClass: MeasurementClass;
  inputMethod: InputMethod;
  difficulty: string;
  cueModality: CueModality;
  /** Which movements count, e.g. lane-jump-squat. */
  movementSet: string;
  /** Game-specific parts such as round count or bpm. */
  extra?: Readonly<Record<string, string | number>>;
};

export const POOL_DIMENSIONS = [
  "gameSlug",
  "gameBuild",
  "rulesetId",
  "scoringVersion",
  "measurementClass",
  "inputMethod",
  "difficulty",
  "cueModality",
  "movementSet",
  "extra",
] as const;
export type PoolDimension = (typeof POOL_DIMENSIONS)[number];

export const POOL_KEY_PREFIX = "pool-v1";
/** Same limit as arena_match_results.comparable_key. */
export const POOL_KEY_MAX_LENGTH = 240;

function keyPart(value: string | number): string {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._/-]+/g, "-")
    .slice(0, 40);
}

function extraKey(extra: CompetitionPool["extra"]): string {
  if (!extra) return "";
  return Object.entries(extra)
    .filter(([, value]) => value !== "" && value != null)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${keyPart(key)}=${keyPart(value)}`)
    .join(",");
}

/** Problems that make a pool unusable for ranking, empty when it is fine. */
export function poolProblems(pool: CompetitionPool): string[] {
  const problems: string[] = [];
  const required: (keyof CompetitionPool)[] = [
    "gameSlug",
    "gameBuild",
    "rulesetId",
    "scoringVersion",
    "difficulty",
    "movementSet",
  ];
  for (const field of required) {
    const value = pool[field];
    if (typeof value !== "string" || value.trim() === "") problems.push(`${field}_missing`);
  }
  if (!INPUT_METHODS.includes(pool.inputMethod)) problems.push("input_method_unknown");
  if (!CUE_MODALITIES.includes(pool.cueModality)) problems.push("cue_modality_unknown");
  if (pool.measurementClass === "camera_verified") problems.push("camera_verified_not_allowed");
  const expected = INPUT_METHODS.includes(pool.inputMethod)
    ? expectedMeasurementClass(pool.inputMethod)
    : null;
  if (expected == null) problems.push("input_has_no_ranked_class");
  else if (expected !== pool.measurementClass) problems.push("class_does_not_match_input");
  return problems;
}

/** A stable key: equal keys mean the same competition, nothing else does. */
export function competitionPoolKey(pool: CompetitionPool): string {
  const key = [
    POOL_KEY_PREFIX,
    `g=${keyPart(pool.gameSlug)}`,
    `b=${keyPart(pool.gameBuild)}`,
    `r=${keyPart(pool.rulesetId)}`,
    `s=${keyPart(pool.scoringVersion)}`,
    `c=${pool.measurementClass}`,
    `i=${pool.inputMethod}`,
    `d=${keyPart(pool.difficulty)}`,
    `q=${pool.cueModality}`,
    `m=${keyPart(pool.movementSet)}`,
    `x=${extraKey(pool.extra)}`,
  ].join("|");
  if (key.length > POOL_KEY_MAX_LENGTH) {
    throw new Error("competition pool key is longer than the database allows");
  }
  return key;
}

/** Which dimensions differ. Comparable only when the list is empty. */
export function comparePools(
  a: CompetitionPool,
  b: CompetitionPool
): { comparable: boolean; differences: PoolDimension[] } {
  const differences: PoolDimension[] = [];
  for (const dimension of POOL_DIMENSIONS) {
    if (dimension === "extra") {
      if (extraKey(a.extra) !== extraKey(b.extra)) differences.push("extra");
      continue;
    }
    if (keyPart(String(a[dimension])) !== keyPart(String(b[dimension]))) differences.push(dimension);
  }
  const bothUsable = poolProblems(a).length === 0 && poolProblems(b).length === 0;
  return { comparable: bothUsable && differences.length === 0, differences };
}

/* ---------- server validation ---------- */

/** One thing the client says happened, timed from the server's start. */
export type GameEvent = {
  /** Milliseconds after the attempt started, on the phone's clock. */
  t: number;
  kind: string;
  index: number;
  payload?: unknown;
};

/** What the server stored when it started the attempt. The client set none of it. */
export type ServerAttemptFacts = {
  id: string;
  athleteId: string;
  gameSlug: string;
  gameBuild: string;
  rulesetId: string;
  inputMethod: InputMethod;
  difficulty: string;
  cueModality: CueModality;
  status: "pending" | "finalized" | "failed" | "legacy";
  createdAtMs: number;
  expiresAtMs: number;
  /** Single-use value issued with the attempt. */
  submissionNonce: string;
};

export type RankedSubmission = {
  attemptId: string;
  nonce: string;
  inputMethod: InputMethod;
  /** Ignored for scoring; a mismatch is only flagged. */
  claimedScore?: number | null;
  events: readonly GameEvent[];
  tracking?: { observedMs: number; lostMs: number } | null;
};

export type Reconstruction =
  | { ok: true; score: number; durationMs: number; eventsUsed: number }
  | { ok: false; reason: string };

export type RankedGameRules = {
  gameSlug: string;
  gameBuild: string;
  rulesetId: string;
  scoringVersion: string;
  allowedInputs: readonly InputMethod[];
  minDurationMs: number;
  maxDurationMs: number;
  maxEvents: number;
  /**
   * Largest share of the run with no tracking that still counts. null means
   * no threshold has been approved, so a camera attempt cannot be ranked.
   */
  maxTrackingLossShare: number | null;
  /** design_only rules are written down but cannot rank anything. */
  status: "design_only" | "ready_for_review";
  /** Rebuilds the score from the server's seed and the permitted events. */
  reconstruct: (seed: string, events: readonly GameEvent[]) => Reconstruction;
};

export type ValidationContext = {
  /** Who the session cookie says is calling; null when signed out. */
  authUserId: string | null;
  adultConfirmedByServer: boolean;
  nowMs: number;
  /** Nonces already spent, from the database. */
  spentNonces: ReadonlySet<string>;
  rankedCameraApproved: boolean;
};

export const VALIDATION_REASONS = [
  "unauthenticated",
  "not_owner",
  "not_adult",
  "wrong_game",
  "build_mismatch",
  "ruleset_mismatch",
  "input_not_allowed",
  "input_mismatch",
  "input_has_no_ranked_class",
  "not_pending",
  "expired",
  "nonce_mismatch",
  "duplicate_submission",
  "too_many_events",
  "bad_event",
  "events_out_of_order",
  "event_after_submission",
  "too_short",
  "too_long",
  "server_clock_too_short",
  "reconstruction_failed",
  "tracking_missing",
  "tracking_incomplete",
  "tracking_threshold_unapproved",
  "rules_not_ready",
] as const;
export type ValidationReason = (typeof VALIDATION_REASONS)[number];

/**
 * Claims the server cannot check from what the phone sends. Shown with
 * every camera result so nobody reads a ranked score as a measurement.
 */
export const UNVERIFIABLE_CLAIMS = [
  "a_person_made_the_movements",
  "the_signed_in_athlete_is_the_person_on_camera",
  "events_came_from_the_camera_not_a_script",
  "phone_clock_and_frame_times_are_honest",
  "camera_delay_is_small_or_constant",
  "nobody_helped_or_replayed_a_video",
] as const;
export type UnverifiableClaim = (typeof UNVERIFIABLE_CLAIMS)[number];

export type ValidationResult =
  | {
      ok: true;
      tier: ResultTier;
      score: number;
      durationMs: number;
      /** Why a valid attempt was kept as practice. */
      heldBack: string[];
      /** Not grounds to reject; written beside the result for review. */
      flags: string[];
      unverifiable: readonly UnverifiableClaim[];
    }
  | { ok: false; reasons: ValidationReason[] };

/**
 * Server-side check of one submission. Every check runs where it can, so a
 * rejected attempt carries all of its reasons for the audit trail. The score
 * always comes from reconstruct(); the client's own score is never used.
 */
export function validateRankedSubmission(
  ctx: ValidationContext,
  attempt: ServerAttemptFacts,
  submission: RankedSubmission,
  rules: RankedGameRules
): ValidationResult {
  const reasons: ValidationReason[] = [];
  const add = (reason: ValidationReason) => {
    if (!reasons.includes(reason)) reasons.push(reason);
  };

  // Who and what
  if (ctx.authUserId == null) add("unauthenticated");
  else if (ctx.authUserId !== attempt.athleteId) add("not_owner");
  if (!ctx.adultConfirmedByServer) add("not_adult");
  if (attempt.gameSlug !== rules.gameSlug) add("wrong_game");
  if (attempt.gameBuild !== rules.gameBuild) add("build_mismatch");
  if (attempt.rulesetId !== rules.rulesetId) add("ruleset_mismatch");
  if (!rules.allowedInputs.includes(attempt.inputMethod)) add("input_not_allowed");
  if (submission.inputMethod !== attempt.inputMethod) add("input_mismatch");
  if (expectedMeasurementClass(attempt.inputMethod) == null) add("input_has_no_ranked_class");

  // Session state
  if (attempt.status !== "pending") add("not_pending");
  if (ctx.nowMs > attempt.expiresAtMs) add("expired");
  if (submission.attemptId !== attempt.id || submission.nonce !== attempt.submissionNonce) {
    add("nonce_mismatch");
  }
  if (ctx.spentNonces.has(submission.nonce)) add("duplicate_submission");

  // Event log shape and order
  const serverElapsedMs = ctx.nowMs - attempt.createdAtMs;
  const events = submission.events;
  if (events.length > rules.maxEvents) add("too_many_events");
  let previous = -1;
  for (const event of events) {
    if (
      !Number.isFinite(event.t) ||
      event.t < 0 ||
      !Number.isInteger(event.index) ||
      event.index < 0 ||
      typeof event.kind !== "string"
    ) {
      add("bad_event");
      continue;
    }
    if (event.t < previous) add("events_out_of_order");
    if (event.t > serverElapsedMs) add("event_after_submission");
    previous = event.t;
  }

  // Tracking coverage (camera inputs only)
  if (isCameraInput(attempt.inputMethod)) {
    const tracking = submission.tracking;
    if (!tracking || !(tracking.observedMs > 0) || !(tracking.lostMs >= 0)) {
      add("tracking_missing");
    } else if (rules.maxTrackingLossShare == null) {
      add("tracking_threshold_unapproved");
    } else if (tracking.lostMs / tracking.observedMs > rules.maxTrackingLossShare) {
      add("tracking_incomplete");
    }
  }

  // Score reconstruction from permitted events only
  let rebuilt: Reconstruction | null = null;
  const structural: ValidationReason[] = ["bad_event", "too_many_events", "events_out_of_order"];
  if (!reasons.some(reason => structural.includes(reason))) {
    rebuilt = rules.reconstruct(attempt.id, events);
    if (!rebuilt.ok) {
      add("reconstruction_failed");
    } else {
      if (rebuilt.durationMs < rules.minDurationMs) add("too_short");
      if (rebuilt.durationMs > rules.maxDurationMs) add("too_long");
      if (serverElapsedMs < rebuilt.durationMs) add("server_clock_too_short");
    }
  }

  if (reasons.length > 0 || !rebuilt || !rebuilt.ok) {
    return { ok: false, reasons: reasons.length > 0 ? reasons : ["reconstruction_failed"] };
  }

  const flags: string[] = [];
  if (submission.claimedScore != null && submission.claimedScore !== rebuilt.score) {
    flags.push("client_score_mismatch");
  }

  const heldBack: string[] = [];
  if (rules.status !== "ready_for_review") heldBack.push("rules_not_ready");
  if (isCameraInput(attempt.inputMethod) && !ctx.rankedCameraApproved) {
    heldBack.push("ranked_camera_not_approved");
  }

  return {
    ok: true,
    tier: heldBack.length === 0 ? "ranked" : "practice",
    score: rebuilt.score,
    durationMs: rebuilt.durationMs,
    heldBack,
    flags,
    unverifiable: isCameraInput(attempt.inputMethod) ? UNVERIFIABLE_CLAIMS : [],
  };
}

/**
 * When an attempt expires: the longest run the rules allow, plus a fixed
 * grace for a slow network. The grace is a product choice, not a
 * measurement, and needs the owner's sign-off.
 */
export const PROPOSED_SUBMIT_GRACE_MS = 120_000;

export function proposedExpiry(createdAtMs: number, rules: Pick<RankedGameRules, "maxDurationMs">): number {
  return createdAtMs + rules.maxDurationMs + PROPOSED_SUBMIT_GRACE_MS;
}
