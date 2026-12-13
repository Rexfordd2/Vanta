import { v2CategoryRows } from "@/lib/scoring-v2/adapter";
import type { TrainingGameScore } from "@/types/training-game-score";
import type {
  TrainingGameAttempt,
  TrainingGameCategory,
  TrainingGameChallenge,
  TrainingGameMode,
  TrainingGameResultViewModel,
} from "@/types/training-games";

function normalize(value: number | undefined | null): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function weightedAverage(
  values: Array<{ value: number | null; weight: number }>
): number | null {
  let totalWeight = 0;
  let weighted = 0;
  for (const item of values) {
    if (item.value == null || item.weight <= 0) continue;
    totalWeight += item.weight;
    weighted += item.value * item.weight;
  }
  if (totalWeight <= 0) return null;
  return Math.round(weighted / totalWeight);
}

function completionScore(score: TrainingGameScore): number | null {
  if (score.status === "failed") return 0;
  if (score.status !== "complete") return null;
  if (typeof score.metrics.repCount === "number") {
    return Math.max(50, Math.min(100, Math.round(score.metrics.repCount * 10)));
  }
  return null;
}

function conditioningScore(score: TrainingGameScore): number | null {
  return weightedAverage([
    { value: normalize(score.metrics.consistencyScore), weight: 0.5 },
    { value: normalize(score.metrics.velocityScore), weight: 0.3 },
    { value: normalize(score.metrics.totalScore), weight: 0.2 },
  ]);
}

function strengthScore(score: TrainingGameScore): number | null {
  return weightedAverage([
    { value: normalize(score.metrics.velocityScore), weight: 0.45 },
    { value: normalize(score.metrics.formScore), weight: 0.25 },
    { value: normalize(score.metrics.totalScore), weight: 0.3 },
  ]);
}

function justLiftCategories(score: TrainingGameScore): Partial<Record<TrainingGameCategory, number | null>> {
  const power = normalize(
    score.metrics.velocityScore ??
      (score.metrics.peakVelocity != null ? score.metrics.peakVelocity * 10 : undefined)
  );
  return {
    total: normalize(score.metrics.totalScore),
    rhythm: normalize(score.metrics.rhythmScore),
    form: normalize(score.metrics.formScore),
    power,
    consistency: normalize(score.metrics.consistencyScore),
    range_of_motion: normalize(score.metrics.rangeOfMotionScore),
    rep_count: normalize(
      score.metrics.repCount != null ? Math.min(100, score.metrics.repCount * 10) : null
    ),
  };
}

function apocalypticCategories(
  score: TrainingGameScore
): Partial<Record<TrainingGameCategory, number | null>> {
  const completion = completionScore(score);
  return {
    total: normalize(score.metrics.totalScore),
    survival_readiness: weightedAverage([
      { value: normalize(score.metrics.totalScore), weight: 0.4 },
      { value: completion, weight: 0.25 },
      { value: conditioningScore(score), weight: 0.2 },
      { value: strengthScore(score), weight: 0.15 },
    ]),
    strength: strengthScore(score),
    conditioning: conditioningScore(score),
    completion,
    consistency: normalize(score.metrics.consistencyScore),
    rep_count: normalize(
      score.metrics.repCount != null ? Math.min(100, score.metrics.repCount * 10) : null
    ),
  };
}

function athleticTrialCategories(
  score: TrainingGameScore,
  challenge: TrainingGameChallenge
): Partial<Record<TrainingGameCategory, number | null>> {
  const speed = weightedAverage([
    { value: normalize(score.metrics.velocityScore), weight: 0.6 },
    { value: normalize(score.metrics.totalScore), weight: 0.4 },
  ]);
  const power = weightedAverage([
    { value: normalize(score.metrics.velocityScore), weight: 0.5 },
    { value: normalize(score.metrics.formScore), weight: 0.2 },
    { value: normalize(score.metrics.totalScore), weight: 0.3 },
  ]);
  const agility = weightedAverage([
    { value: normalize(score.metrics.rhythmScore), weight: 0.4 },
    { value: normalize(score.metrics.consistencyScore), weight: 0.4 },
    { value: normalize(score.metrics.formScore), weight: 0.2 },
  ]);
  const strength = strengthScore(score);
  const reaction = weightedAverage([
    { value: normalize(score.metrics.rhythmScore), weight: 0.55 },
    { value: normalize(score.metrics.tempoScore), weight: 0.45 },
  ]);
  const endurance = weightedAverage([
    { value: normalize(score.metrics.consistencyScore), weight: 0.6 },
    { value: normalize(score.metrics.totalScore), weight: 0.4 },
  ]);

  const byCategory: Partial<Record<TrainingGameCategory, number | null>> = {
    total: normalize(score.metrics.totalScore),
    attempt_score: normalize(score.metrics.totalScore),
    speed,
    power,
    agility,
    strength,
    reaction,
    endurance,
  };

  const weights = challenge.attributeWeights ?? {};
  const weighted = weightedAverage(
    (Object.entries(weights) as Array<[TrainingGameCategory, number]>).map(
      ([category, weight]) => ({ value: byCategory[category] ?? null, weight })
    )
  );
  byCategory.total = weighted ?? byCategory.total;
  return byCategory;
}

function buildCategoryRows(
  categories: Partial<Record<TrainingGameCategory, number | null>>
): Array<{ id: TrainingGameCategory; label: string; value: number | null; note?: string }> {
  return (Object.entries(categories) as Array<[TrainingGameCategory, number | null]>).map(
    ([id, value]) => ({
      id,
      label: id.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()),
      value,
      ...(value == null ? { note: "Not enough data" } : {}),
    })
  );
}

export function mapTrainingGameScoreToResultViewModel(input: {
  mode: TrainingGameMode;
  challenge: TrainingGameChallenge;
  attempt: TrainingGameAttempt;
  score: TrainingGameScore;
  personalBest: number | null;
}): TrainingGameResultViewModel {
  const { mode, challenge, attempt, score } = input;
  if (score.v2) {
    // V2 (behind the flag): rows come only from V2 measurements; nothing is derived for
    // speed, strength, reaction or endurance.
    const rows = v2CategoryRows(score.v2, mode.id);
    const total = rows.find((r) => r.id === "total")?.value ?? null;
    return {
      attempt: { ...attempt, score, totalScore: total ?? score.metrics.totalScore },
      mode,
      challenge,
      categoryBreakdown: rows,
      summary: score.feedback.summary,
      corrections: score.feedback.corrections,
      suggestedExercises: score.feedback.suggestedExercises,
      personalBest: input.personalBest,
    };
  }
  const categories =
    mode.id === "just-lift"
      ? justLiftCategories(score)
      : mode.id === "apocalyptic-training"
        ? apocalypticCategories(score)
        : athleticTrialCategories(score, challenge);

  return {
    attempt: { ...attempt, score, totalScore: categories.total ?? score.metrics.totalScore },
    mode,
    challenge,
    categoryBreakdown: buildCategoryRows(categories),
    summary: score.feedback.summary,
    corrections: score.feedback.corrections,
    suggestedExercises: score.feedback.suggestedExercises,
    personalBest: input.personalBest,
  };
}
