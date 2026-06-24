import { movementIdForExerciseType, captureMovementTokenForExerciseType } from "@/lib/game/challenge-movement-map";
import type {
  TrainingGameChallenge,
  TrainingGameMode,
  TrainingGameModeId,
} from "@/types/training-games";

export const TRAINING_GAME_MODES: TrainingGameMode[] = [
  {
    id: "just-lift",
    slug: "just-lift",
    name: "Just Lift",
    shortDescription: "Rhythm and form performance challenges.",
    heroTitle: "Just Lift",
    heroSubtitle: "Turn clean movement into a performance scorecard.",
  },
  {
    id: "apocalyptic-training",
    slug: "apocalyptic-training",
    name: "Apocalyptic Training",
    shortDescription: "Survival-themed training missions.",
    heroTitle: "Apocalyptic Training",
    heroSubtitle: "Train like each mission decides survival.",
  },
  {
    id: "athletic-trials",
    slug: "athletic-trials",
    name: "Athletic Trials",
    shortDescription: "Benchmark athletic tests and personal bests.",
    heroTitle: "Athletic Trials",
    heroSubtitle: "Stack measurable athletic progress every attempt.",
  },
];

export const TRAINING_GAME_CHALLENGES: TrainingGameChallenge[] = [
  {
    id: "just-lift-squat-tempo-control",
    modeId: "just-lift",
    slug: "squat-tempo-control",
    name: "Squat Tempo Control",
    summary: "Match tempo while maintaining depth and clean mechanics.",
    movementId: movementIdForExerciseType("squat"),
    exerciseType: "squat",
    difficulty: "rookie",
    targetBpm: 60,
  },
  {
    id: "just-lift-push-up-rhythm-test",
    modeId: "just-lift",
    slug: "push-up-rhythm-test",
    name: "Push-Up Rhythm Test",
    summary: "Stay locked to rhythm while preserving shoulder control.",
    movementId: movementIdForExerciseType("push_up"),
    exerciseType: "push_up",
    difficulty: "rookie",
    targetBpm: 58,
  },
  {
    id: "just-lift-lunge-flow-challenge",
    modeId: "just-lift",
    slug: "lunge-flow-challenge",
    name: "Lunge Flow Challenge",
    summary: "Keep timing and alignment stable through every lunge rep.",
    movementId: movementIdForExerciseType("lunge"),
    exerciseType: "lunge",
    difficulty: "survivor",
    targetBpm: 54,
  },
  {
    id: "just-lift-explosive-jump-timing",
    modeId: "just-lift",
    slug: "explosive-jump-timing",
    name: "Explosive Jump Timing",
    summary: "Hit explosive takeoff timing with controlled landings.",
    movementId: movementIdForExerciseType("jump"),
    exerciseType: "jump",
    difficulty: "survivor",
    targetBpm: 72,
  },
  {
    id: "just-lift-athletic-warmup-combo",
    modeId: "just-lift",
    slug: "athletic-warmup-combo",
    name: "Athletic Warmup Combo",
    summary: "Maintain rhythm and consistency through mixed warmup reps.",
    movementId: movementIdForExerciseType("custom_combo"),
    exerciseType: "custom_combo",
    difficulty: "monster",
    targetBpm: 64,
  },
  {
    id: "apoc-escape-the-collapse",
    modeId: "apocalyptic-training",
    slug: "escape-the-collapse",
    name: "Escape the Collapse",
    summary: "Explosive movement under time pressure.",
    movementId: movementIdForExerciseType("sprint"),
    exerciseType: "sprint",
    difficulty: "rookie",
    timeCapSec: 60,
    survivalTarget: 72,
    targetBpm: 70,
  },
  {
    id: "apoc-supply-run",
    modeId: "apocalyptic-training",
    slug: "supply-run",
    name: "Supply Run",
    summary: "Sustain output while protecting movement quality.",
    movementId: movementIdForExerciseType("carry"),
    exerciseType: "carry",
    difficulty: "survivor",
    timeCapSec: 75,
    survivalTarget: 78,
    targetBpm: 66,
  },
  {
    id: "apoc-carry-the-wounded",
    modeId: "apocalyptic-training",
    slug: "carry-the-wounded",
    name: "Carry the Wounded",
    summary: "Strength and consistency under prolonged effort.",
    movementId: movementIdForExerciseType("loaded_carry"),
    exerciseType: "loaded_carry",
    difficulty: "survivor",
    timeCapSec: 90,
    survivalTarget: 80,
    targetBpm: 62,
  },
  {
    id: "apoc-outrun-the-horde",
    modeId: "apocalyptic-training",
    slug: "outrun-the-horde",
    name: "Outrun the Horde",
    summary: "Combine speed, rhythm, and conditioning under fatigue.",
    movementId: movementIdForExerciseType("agility"),
    exerciseType: "agility",
    difficulty: "monster",
    timeCapSec: 70,
    survivalTarget: 84,
    targetBpm: 76,
  },
  {
    id: "apoc-shelter-builder",
    modeId: "apocalyptic-training",
    slug: "shelter-builder",
    name: "Shelter Builder",
    summary: "Controlled repeated output while maintaining posture.",
    movementId: movementIdForExerciseType("strength_endurance"),
    exerciseType: "strength_endurance",
    difficulty: "monster",
    timeCapSec: 95,
    survivalTarget: 86,
    targetBpm: 58,
  },
  {
    id: "trial-first-step-explosion",
    modeId: "athletic-trials",
    slug: "first-step-explosion",
    name: "First Step Explosion",
    summary: "Benchmark your opening acceleration output and consistency.",
    movementId: movementIdForExerciseType("sprint"),
    exerciseType: "sprint",
    difficulty: "rookie",
    attributeWeights: { speed: 0.4, power: 0.35, agility: 0.25 },
    targetBpm: 68,
  },
  {
    id: "trial-vertical-power",
    modeId: "athletic-trials",
    slug: "vertical-power-trial",
    name: "Vertical Power Trial",
    summary: "Measure explosive power and takeoff mechanics.",
    movementId: movementIdForExerciseType("jump"),
    exerciseType: "jump",
    difficulty: "survivor",
    attributeWeights: { power: 0.5, strength: 0.2, agility: 0.3 },
    targetBpm: 72,
  },
  {
    id: "trial-deceleration-control",
    modeId: "athletic-trials",
    slug: "deceleration-control",
    name: "Deceleration Control",
    summary: "Test stopping mechanics and reaction control.",
    movementId: movementIdForExerciseType("deceleration"),
    exerciseType: "deceleration",
    difficulty: "survivor",
    attributeWeights: { agility: 0.4, reaction: 0.3, strength: 0.3 },
    targetBpm: 60,
  },
  {
    id: "trial-reactive-agility",
    modeId: "athletic-trials",
    slug: "reactive-agility-test",
    name: "Reactive Agility Test",
    summary: "Score quick movement decisions and repeatable execution.",
    movementId: movementIdForExerciseType("agility"),
    exerciseType: "agility",
    difficulty: "monster",
    attributeWeights: { agility: 0.45, speed: 0.3, reaction: 0.25 },
    targetBpm: 74,
  },
  {
    id: "trial-strength-endurance",
    modeId: "athletic-trials",
    slug: "strength-endurance-trial",
    name: "Strength-Endurance Trial",
    summary: "Benchmark sustained effort and movement consistency.",
    movementId: movementIdForExerciseType("strength_endurance"),
    exerciseType: "strength_endurance",
    difficulty: "monster",
    attributeWeights: { strength: 0.4, endurance: 0.4, consistency: 0.2 },
    targetBpm: 56,
  },
];

export function listTrainingGameModes(): TrainingGameMode[] {
  return [...TRAINING_GAME_MODES];
}

export function getTrainingGameMode(modeId: string): TrainingGameMode | null {
  return TRAINING_GAME_MODES.find((mode) => mode.id === modeId) ?? null;
}

export function listChallengesForMode(modeId: TrainingGameModeId): TrainingGameChallenge[] {
  return TRAINING_GAME_CHALLENGES.filter((challenge) => challenge.modeId === modeId);
}

export function getTrainingGameChallenge(
  modeId: string,
  challengeIdOrSlug: string
): TrainingGameChallenge | null {
  return (
    TRAINING_GAME_CHALLENGES.find(
      (challenge) =>
        challenge.modeId === modeId &&
        (challenge.id === challengeIdOrSlug || challenge.slug === challengeIdOrSlug)
    ) ?? null
  );
}

export function buildPersistedChallengeSlug(
  modeId: string,
  challengeId: string
): string {
  return `${modeId}:${challengeId}`;
}

export function resolveTrainingGameChallenge(
  challengeIdOrSlug: string
): TrainingGameChallenge | null {
  return (
    TRAINING_GAME_CHALLENGES.find(
      (challenge) =>
        challenge.id === challengeIdOrSlug || challenge.slug === challengeIdOrSlug
    ) ?? null
  );
}

export function challengeTagSegmentFromSlug(slug: string): string {
  return slug.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12).toUpperCase();
}

export function challengeTagSegmentForChallenge(
  challengeIdOrSlug: string | undefined
): string | undefined {
  if (!challengeIdOrSlug) return undefined;
  const challenge = resolveTrainingGameChallenge(challengeIdOrSlug);
  return challengeTagSegmentFromSlug(challenge?.slug ?? challengeIdOrSlug);
}

export function captureMovementTokenForChallenge(
  challengeIdOrSlug: string | undefined
): string | undefined {
  if (!challengeIdOrSlug) return undefined;
  const challenge = resolveTrainingGameChallenge(challengeIdOrSlug);
  if (!challenge) return undefined;
  return captureMovementTokenForExerciseType(challenge.exerciseType);
}
