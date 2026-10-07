import { movementIdForExerciseType } from "@/lib/game/challenge-movement-map";
import { getChallengeTemplateBySlug } from "@/lib/game/challenge-templates";
import { listChallengesForMode } from "@/lib/game/training-game-config";
import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";
import { buildArenaComparableKey } from "@/lib/arena/result-validity";
import { resolveArenaMeasurementClass, arenaMeasurementLabel } from "@/lib/arena/measurement-class";
import {
  ARENA_RULES_VERSION,
  ARENA_SCORING_VERSION,
  type ArenaMeasurementClass,
} from "@/lib/arena/types";
import type { MovementId } from "@/types/movements";
import type { TrainingGameChallenge } from "@/types/training-games";

export const JUST_LIFT_GAME_SLUG = "just-lift";
export const JUST_LIFT_SCORING_VERSION = ARENA_SCORING_VERSION;
export const JUST_LIFT_RULES_VERSION = ARENA_RULES_VERSION;

export const JUST_LIFT_PATHS = ["quick", "challenge", "music"] as const;
export type JustLiftPath = (typeof JUST_LIFT_PATHS)[number];

export const JUST_LIFT_OBJECTIVES = [
  "rhythm",
  "technique",
  "consistency",
  "velocity",
] as const;
export type JustLiftObjective = (typeof JUST_LIFT_OBJECTIVES)[number];

export const JUST_LIFT_LOAD_CLASSES = ["bodyweight", "working"] as const;
export type JustLiftLoadClass = (typeof JUST_LIFT_LOAD_CLASSES)[number];

export const JUST_LIFT_SAFETY_COPY =
  "This is not a max-out. Use bodyweight or a working load you can repeat cleanly.";

export const JUST_LIFT_OBJECTIVE_COPY: Record<
  JustLiftObjective,
  { label: string; detail: string }
> = {
  rhythm: {
    label: "Rhythm",
    detail: "Match clean reps to the target beat.",
  },
  technique: {
    label: "Technique",
    detail: "Score the movement quality Vanta can actually see.",
  },
  consistency: {
    label: "Consistency",
    detail: "Keep the set repeatable from first rep to last.",
  },
  velocity: {
    label: "Velocity",
    detail: "Only when camera velocity is actually present — never invented.",
  },
};

export const JUST_LIFT_LOAD_COPY: Record<
  JustLiftLoadClass,
  { label: string; detail: string }
> = {
  bodyweight: {
    label: "Bodyweight",
    detail: "No added load.",
  },
  working: {
    label: "Working load",
    detail: "A repeatable training weight — not a 1RM.",
  },
};

export type JustLiftMovementOption = {
  exerciseType: string;
  label: string;
  challenge: TrainingGameChallenge;
  movementId: MovementId;
};

export type JustLiftArenaMeta = {
  gameSlug: typeof JUST_LIFT_GAME_SLUG;
  path: JustLiftPath;
  objective: JustLiftObjective;
  loadClass: JustLiftLoadClass;
  exerciseType: string;
  targetBpm: number | null;
  challengeId: string | null;
  matchId: string | null;
  roomId: string | null;
  eventId: string | null;
  comparableKey: string;
  rulesVersion: string;
  scoringVersion: string;
};

export type JustLiftMetricId = JustLiftObjective;

export type JustLiftMetricReading = {
  id: JustLiftMetricId;
  label: string;
  value: number;
};

export function isJustLiftObjective(value: string): value is JustLiftObjective {
  return (JUST_LIFT_OBJECTIVES as readonly string[]).includes(value);
}

export function isJustLiftLoadClass(value: string): value is JustLiftLoadClass {
  return (JUST_LIFT_LOAD_CLASSES as readonly string[]).includes(value);
}

export function isJustLiftPath(value: string): value is JustLiftPath {
  return (JUST_LIFT_PATHS as readonly string[]).includes(value);
}

export function listJustLiftArenaMovements(): JustLiftMovementOption[] {
  return listChallengesForMode("just-lift")
    .filter((challenge) => challenge.exerciseType !== "custom_combo")
    .map((challenge) => ({
      exerciseType: challenge.exerciseType,
      label: formatExerciseLabel(challenge.exerciseType),
      challenge,
      movementId: challenge.movementId as MovementId,
    }));
}

export function justLiftChallengeForExercise(
  exerciseType: string
): TrainingGameChallenge | null {
  return (
    listJustLiftArenaMovements().find((row) => row.exerciseType === exerciseType)
      ?.challenge ?? null
  );
}

export function formatExerciseLabel(exerciseType: string): string {
  return exerciseType
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function defaultBpmForJustLiftExercise(exerciseType: string): number {
  const challenge = justLiftChallengeForExercise(exerciseType);
  if (challenge?.targetBpm && challenge.targetBpm > 0) return challenge.targetBpm;
  const template = getChallengeTemplateBySlug(
    exerciseType === "push_up" ? "push-up-rhythm" : `${exerciseType}-tempo`
  );
  return template?.targetBpm ?? 60;
}

export function movementIdForJustLiftExercise(exerciseType: string): MovementId {
  const mapped = justLiftChallengeForExercise(exerciseType)?.movementId;
  if (mapped) return mapped as MovementId;
  return movementIdForExerciseType(exerciseType);
}

/**
 * Phone velocity is only a competition metric when the attempt actually
 * carried a pose/velocity measurement. Heuristic and demo numbers are not used.
 */
export function isCrediblyScoredVelocity(input: {
  source: ChallengeAttemptSource;
  velocityAvgMps: number | null | undefined;
  velocityScore: number | null | undefined;
}): boolean {
  if (input.source !== "pose" && input.source !== "velocity") return false;
  const speed = input.velocityAvgMps;
  const score = input.velocityScore;
  if (speed == null || !Number.isFinite(speed) || speed <= 0) return false;
  if (score == null || !Number.isFinite(score)) return false;
  return true;
}

export function pickJustLiftObjectiveScore(input: {
  objective: JustLiftObjective;
  rhythmScore: number | null | undefined;
  tempoAccuracy: number | null | undefined;
  formScore: number | null | undefined;
  movementScore: number | null | undefined;
  consistencyScore: number | null | undefined;
  velocityScore: number | null | undefined;
  velocityAvgMps: number | null | undefined;
  source: ChallengeAttemptSource;
}): number | null {
  const finite = (value: number | null | undefined): number | null =>
    value != null && Number.isFinite(value) ? value : null;

  switch (input.objective) {
    case "rhythm":
      return finite(input.rhythmScore) ?? finite(input.tempoAccuracy);
    case "technique":
      return finite(input.formScore) ?? finite(input.movementScore);
    case "consistency":
      return finite(input.consistencyScore);
    case "velocity":
      return isCrediblyScoredVelocity({
        source: input.source,
        velocityAvgMps: input.velocityAvgMps,
        velocityScore: input.velocityScore,
      })
        ? finite(input.velocityScore)
        : null;
    default:
      return null;
  }
}

export function collectJustLiftMetrics(input: {
  rhythmScore: number | null | undefined;
  tempoAccuracy: number | null | undefined;
  formScore: number | null | undefined;
  movementScore: number | null | undefined;
  consistencyScore: number | null | undefined;
  velocityScore: number | null | undefined;
  velocityAvgMps: number | null | undefined;
  source: ChallengeAttemptSource;
}): JustLiftMetricReading[] {
  const rows: JustLiftMetricReading[] = [];
  const rhythm = pickJustLiftObjectiveScore({
    ...input,
    objective: "rhythm",
  });
  const technique = pickJustLiftObjectiveScore({
    ...input,
    objective: "technique",
  });
  const consistency = pickJustLiftObjectiveScore({
    ...input,
    objective: "consistency",
  });
  const velocity = pickJustLiftObjectiveScore({
    ...input,
    objective: "velocity",
  });
  if (rhythm != null) {
    rows.push({ id: "rhythm", label: JUST_LIFT_OBJECTIVE_COPY.rhythm.label, value: rhythm });
  }
  if (technique != null) {
    rows.push({
      id: "technique",
      label: JUST_LIFT_OBJECTIVE_COPY.technique.label,
      value: technique,
    });
  }
  if (consistency != null) {
    rows.push({
      id: "consistency",
      label: JUST_LIFT_OBJECTIVE_COPY.consistency.label,
      value: consistency,
    });
  }
  if (velocity != null) {
    rows.push({
      id: "velocity",
      label: JUST_LIFT_OBJECTIVE_COPY.velocity.label,
      value: velocity,
    });
  }
  return rows;
}

export function strongestJustLiftMetric(
  metrics: JustLiftMetricReading[]
): JustLiftMetricReading | null {
  if (metrics.length === 0) return null;
  return metrics.reduce((best, row) => (row.value > best.value ? row : best));
}

export function improvementJustLiftMetric(
  metrics: JustLiftMetricReading[],
  strongest: JustLiftMetricReading | null
): JustLiftMetricReading | null {
  if (metrics.length === 0) return null;
  const others = strongest
    ? metrics.filter((row) => row.id !== strongest.id)
    : metrics;
  const pool = others.length > 0 ? others : metrics;
  return pool.reduce((weakest, row) => (row.value < weakest.value ? row : weakest));
}

export function buildJustLiftComparableKey(input: {
  exerciseType: string;
  objective: JustLiftObjective;
  loadClass: JustLiftLoadClass;
  measurementClass: ArenaMeasurementClass;
  targetBpm?: number | null;
  scoringVersion?: string;
  rulesVersion?: string;
}): string {
  const extra: Record<string, string | number | null | undefined> = {
    movement: input.exerciseType,
    objective: input.objective,
    load: input.loadClass,
  };
  if (input.objective === "rhythm" && input.targetBpm != null && input.targetBpm > 0) {
    extra.bpm = input.targetBpm;
  }
  return buildArenaComparableKey({
    gameSlug: JUST_LIFT_GAME_SLUG,
    rulesVersion: input.rulesVersion ?? JUST_LIFT_RULES_VERSION,
    scoringVersion: input.scoringVersion ?? JUST_LIFT_SCORING_VERSION,
    measurementClass: input.measurementClass,
    extra,
  });
}

export function buildJustLiftArenaMeta(input: {
  path: JustLiftPath;
  objective: JustLiftObjective;
  loadClass: JustLiftLoadClass;
  exerciseType: string;
  targetBpm?: number | null;
  challengeId?: string | null;
  matchId?: string | null;
  roomId?: string | null;
  eventId?: string | null;
  measurementClass?: ArenaMeasurementClass;
}): JustLiftArenaMeta {
  const measurementClass = input.measurementClass ?? "camera_estimated";
  const targetBpm =
    input.objective === "rhythm"
      ? (input.targetBpm ?? defaultBpmForJustLiftExercise(input.exerciseType))
      : input.targetBpm ?? null;
  return {
    gameSlug: JUST_LIFT_GAME_SLUG,
    path: input.path,
    objective: input.objective,
    loadClass: input.loadClass,
    exerciseType: input.exerciseType,
    targetBpm,
    challengeId: input.challengeId ?? null,
    matchId: input.matchId ?? null,
    roomId: input.roomId ?? null,
    eventId: input.eventId ?? null,
    comparableKey: buildJustLiftComparableKey({
      exerciseType: input.exerciseType,
      objective: input.objective,
      loadClass: input.loadClass,
      measurementClass,
      targetBpm,
    }),
    rulesVersion: JUST_LIFT_RULES_VERSION,
    scoringVersion: JUST_LIFT_SCORING_VERSION,
  };
}

export function parseJustLiftArenaMeta(
  raw: Record<string, unknown> | null | undefined
): JustLiftArenaMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const arena = raw.arena;
  if (!arena || typeof arena !== "object" || Array.isArray(arena)) return null;
  const row = arena as Record<string, unknown>;
  if (row.gameSlug !== JUST_LIFT_GAME_SLUG) return null;
  if (typeof row.path !== "string" || !isJustLiftPath(row.path)) return null;
  if (typeof row.objective !== "string" || !isJustLiftObjective(row.objective)) {
    return null;
  }
  if (typeof row.loadClass !== "string" || !isJustLiftLoadClass(row.loadClass)) {
    return null;
  }
  if (typeof row.exerciseType !== "string" || !row.exerciseType.trim()) return null;
  if (typeof row.comparableKey !== "string" || !row.comparableKey.trim()) return null;
  return {
    gameSlug: JUST_LIFT_GAME_SLUG,
    path: row.path,
    objective: row.objective,
    loadClass: row.loadClass,
    exerciseType: row.exerciseType,
    targetBpm:
      typeof row.targetBpm === "number" && Number.isFinite(row.targetBpm)
        ? row.targetBpm
        : null,
    challengeId: typeof row.challengeId === "string" ? row.challengeId : null,
    matchId: typeof row.matchId === "string" ? row.matchId : null,
    roomId: typeof row.roomId === "string" ? row.roomId : null,
    eventId: typeof row.eventId === "string" ? row.eventId : null,
    comparableKey: row.comparableKey,
    rulesVersion:
      typeof row.rulesVersion === "string" && row.rulesVersion.trim()
        ? row.rulesVersion
        : JUST_LIFT_RULES_VERSION,
    scoringVersion:
      typeof row.scoringVersion === "string" && row.scoringVersion.trim()
        ? row.scoringVersion
        : JUST_LIFT_SCORING_VERSION,
  };
}

export function measurementClassForJustLiftSource(
  source: ChallengeAttemptSource
): ArenaMeasurementClass {
  return resolveArenaMeasurementClass({ source });
}

export function justLiftMeasurementLabel(
  measurementClass: ArenaMeasurementClass
): string {
  return arenaMeasurementLabel(measurementClass);
}

export type JustLiftPersonalRecord = {
  comparableKey: string;
  label: string;
  score: number;
  attemptId: string;
  exerciseType: string;
  objective: JustLiftObjective;
  loadClass: JustLiftLoadClass;
};

export type JustLiftAttemptLike = {
  id: string;
  challengeSlug?: string;
  challengeName: string;
  exerciseType: string;
  targetBpm: number;
  rhythmScore: number | null;
  tempoAccuracy?: number | null;
  movementScore: number | null;
  velocityAvgMps?: number | null;
  source: ChallengeAttemptSource;
  rawOutput?: Record<string, unknown> | null;
};

function numberFromRaw(raw: Record<string, unknown> | null | undefined, key: string): number | null {
  const categories = raw?.categoryScores;
  if (categories && typeof categories === "object" && !Array.isArray(categories)) {
    const value = (categories as Record<string, unknown>)[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

export function metricsFromJustLiftAttempt(attempt: JustLiftAttemptLike): {
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  formScore: number | null;
  movementScore: number | null;
  consistencyScore: number | null;
  velocityScore: number | null;
  velocityAvgMps: number | null;
} {
  return {
    rhythmScore: attempt.rhythmScore,
    tempoAccuracy: attempt.tempoAccuracy ?? null,
    formScore: numberFromRaw(attempt.rawOutput, "form") ?? attempt.movementScore,
    movementScore: attempt.movementScore,
    consistencyScore: numberFromRaw(attempt.rawOutput, "consistency"),
    velocityScore:
      numberFromRaw(attempt.rawOutput, "velocity") ?? numberFromRaw(attempt.rawOutput, "power"),
    velocityAvgMps: attempt.velocityAvgMps ?? null,
  };
}

function attemptLabel(meta: JustLiftArenaMeta, fallbackName: string): string {
  const movement = formatExerciseLabel(meta.exerciseType);
  const objective = JUST_LIFT_OBJECTIVE_COPY[meta.objective].label;
  const load = JUST_LIFT_LOAD_COPY[meta.loadClass].label;
  return fallbackName.trim()
    ? `${fallbackName} · ${objective}`
    : `${movement} · ${objective} · ${load}`;
}

export function listJustLiftPersonalRecords(
  attempts: JustLiftAttemptLike[]
): JustLiftPersonalRecord[] {
  const best = new Map<string, JustLiftPersonalRecord>();
  for (const attempt of attempts) {
    const meta =
      parseJustLiftArenaMeta(attempt.rawOutput) ??
      inferLegacyJustLiftMeta(attempt);
    if (!meta) continue;
    const measurementClass = measurementClassForJustLiftSource(attempt.source);
    if (measurementClass === "unavailable" || measurementClass === "manual") {
      continue;
    }
    const stored = metricsFromJustLiftAttempt(attempt);
    const score = pickJustLiftObjectiveScore({
      objective: meta.objective,
      ...stored,
      source: attempt.source,
    });
    if (score == null) continue;
    const key = meta.comparableKey;
    const current = best.get(key);
    if (!current || score > current.score) {
      best.set(key, {
        comparableKey: key,
        label: attemptLabel(meta, attempt.challengeName),
        score,
        attemptId: attempt.id,
        exerciseType: meta.exerciseType,
        objective: meta.objective,
        loadClass: meta.loadClass,
      });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

function inferLegacyJustLiftMeta(
  attempt: JustLiftAttemptLike
): JustLiftArenaMeta | null {
  const slug = attempt.challengeSlug ?? "";
  const isJustLift =
    slug.startsWith("just-lift") ||
    Boolean(justLiftChallengeForExercise(attempt.exerciseType));
  if (!isJustLift && slug !== "metronome-free") return null;
  const path: JustLiftPath = slug === "metronome-free" ? "music" : "challenge";
  return buildJustLiftArenaMeta({
    path,
    objective: "rhythm",
    loadClass: "bodyweight",
    exerciseType: attempt.exerciseType || "custom_other",
    targetBpm: attempt.targetBpm,
    measurementClass: measurementClassForJustLiftSource(attempt.source),
  });
}

export function findPreviousJustLiftBest(input: {
  attempts: JustLiftAttemptLike[];
  comparableKey: string;
  excludeAttemptId: string;
}): { attemptId: string; score: number } | null {
  let best: { attemptId: string; score: number } | null = null;
  for (const attempt of input.attempts) {
    if (attempt.id === input.excludeAttemptId) continue;
    const meta =
      parseJustLiftArenaMeta(attempt.rawOutput) ?? inferLegacyJustLiftMeta(attempt);
    if (!meta || meta.comparableKey !== input.comparableKey) continue;
    const stored = metricsFromJustLiftAttempt(attempt);
    const score = pickJustLiftObjectiveScore({
      objective: meta.objective,
      ...stored,
      source: attempt.source,
    });
    if (score == null) continue;
    if (!best || score > best.score) {
      best = { attemptId: attempt.id, score };
    }
  }
  return best;
}

export function justLiftPersonalBestStatus(input: {
  score: number | null;
  previousBest: number | null;
}): "new_pr" | "tied_pr" | "below_pr" | "first" | "unscored" {
  if (input.score == null) return "unscored";
  if (input.previousBest == null) return "first";
  if (input.score > input.previousBest) return "new_pr";
  if (input.score === input.previousBest) return "tied_pr";
  return "below_pr";
}

export function justLiftShareText(input: {
  challengeName: string;
  score: number | null;
  prStatus: ReturnType<typeof justLiftPersonalBestStatus>;
  measurementLabel: string;
  objectiveLabel: string;
}): string {
  const scoreLine = input.score == null ? "SCORE — not scored" : `SCORE ${input.score}`;
  const prLine =
    input.prStatus === "new_pr"
      ? "NEW PERSONAL BEST"
      : input.prStatus === "first"
        ? "FIRST SCORE"
        : input.prStatus === "tied_pr"
          ? "TIED PERSONAL BEST"
          : input.prStatus === "unscored"
            ? "NO SCORE"
            : "PERSONAL BEST still stands";
  return [
    "VANTA ARENA — JUST LIFT",
    input.challengeName,
    input.objectiveLabel,
    scoreLine,
    prLine,
    input.measurementLabel,
  ].join("\n");
}
