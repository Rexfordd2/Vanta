type ReviewPriorityInput = {
  confidenceScore: number | null;
  createdAt: string;
  pendingForAthlete: number;
};

const MAX_AGE_HOURS = 72;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function getAgeHours(createdAt: string): number {
  const time = new Date(createdAt).getTime();
  if (Number.isNaN(time)) {
    return 0;
  }
  return Math.max(0, (Date.now() - time) / (1000 * 60 * 60));
}

export function getReviewPriorityScore(input: ReviewPriorityInput): number {
  const confidence = clamp(Math.round(input.confidenceScore ?? 50), 0, 100);
  const confidenceUrgency = 100 - confidence;
  const ageUrgency = clamp(
    Math.round((getAgeHours(input.createdAt) / MAX_AGE_HOURS) * 100),
    0,
    100
  );
  const blockedUrgency = clamp((input.pendingForAthlete - 1) * 20, 0, 40);

  return clamp(
    Math.round(confidenceUrgency * 0.5 + ageUrgency * 0.35 + blockedUrgency * 0.15),
    0,
    100
  );
}

export function compareReviewPriority(
  left: ReviewPriorityInput,
  right: ReviewPriorityInput
): number {
  const delta = getReviewPriorityScore(right) - getReviewPriorityScore(left);
  if (delta !== 0) {
    return delta;
  }
  return right.createdAt.localeCompare(left.createdAt);
}
