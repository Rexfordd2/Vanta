export type ArcadeCompetitionLaneId =
  | "open"
  | "climb"
  | "lock-in"
  | "crew";

export type ArcadeCompetitionTone =
  | "verified"
  | "positive"
  | "stable"
  | "info";

export type ArcadeCompetitionLane = {
  id: ArcadeCompetitionLaneId;
  name: string;
  boardLabel: string;
  tone: ArcadeCompetitionTone;
  winCondition: string;
  athleteEdge: string;
  evidenceRule: string;
};

export const ARCADE_COMPETITION_LANES: readonly ArcadeCompetitionLane[] = [
  {
    id: "open",
    name: "Open",
    boardLabel: "Best score",
    tone: "verified",
    winCondition: "Highest verified score on the same challenge wins.",
    athleteEdge:
      "The pure performance board for athletes chasing the top end.",
    evidenceRule:
      "Same challenge, same scoring profile, reliable evidence only.",
  },
  {
    id: "climb",
    name: "Climb",
    boardLabel: "Most improved",
    tone: "positive",
    winCondition:
      "Largest headroom-adjusted improvement from a locked personal baseline wins.",
    athleteEdge:
      "A developing athlete can beat a stronger athlete by improving more relative to their own starting point.",
    evidenceRule:
      "Baseline requires three reliable attempts before competition scoring.",
  },
  {
    id: "lock-in",
    name: "Lock-In",
    boardLabel: "Most repeatable",
    tone: "stable",
    winCondition:
      "Lowest score spread across the qualifying attempt window wins.",
    athleteEdge:
      "Consistency becomes its own competitive advantage even without the highest absolute score.",
    evidenceRule:
      "Requires at least three reliable attempts on the same challenge.",
  },
  {
    id: "crew",
    name: "Crew",
    boardLabel: "Team contribution",
    tone: "info",
    winCondition:
      "Verified capped contributions build toward a shared event goal.",
    athleteEdge:
      "Participation matters without allowing unlimited volume to overpower quality.",
    evidenceRule:
      "Only a capped number of qualifying attempts can add contribution points each day.",
  },
];

export const ARCADE_REWARD_CONTRACT = {
  progressionCurrency: {
    name: "Arcade XP",
    purchasable: false,
    cashRedeemable: false,
    transferable: false,
    affectsPrizeOdds: false,
  },
  qualityBonusAttemptCapPerDay: 3,
  sponsoredPurses: {
    athleteEntryFeeAllowed: false,
    participantFundedPoolAllowed: false,
    sponsorFundedPrizePoolAllowed: true,
    platformFundedPrizePoolAllowed: true,
    officialRulesRequired: true,
    ageAndRegionEligibilityRequired: true,
    verifiedEvidenceRequired: true,
  },
  rivalChallenges: {
    realMoneyWageringEnabled: false,
    participantStakeEnabled: false,
    transferableValueEnabled: false,
    sameChallengeRequired: true,
    supportedLanes: ["open", "climb", "lock-in"] as const,
  },
  engagement: {
    brittleDailyStreakRequired: false,
    unlimitedVolumeBonusAllowed: false,
    rewardQualityBeforeVolume: true,
  },
} as const;

export const ARCADE_EARNINGS_VISION = {
  endState:
    "Verified athletes can earn recurring sponsor-funded income by maintaining high standings across event and season boards.",
  earningSources: [
    "event purse payouts",
    "season board bonuses",
    "brand performance bounties",
    "team and community event prizes",
    "direct sponsor opportunities unlocked by verified performance",
  ] as const,
  currentStatus: "roadmap" as const,
};

const MIN_BASELINE_ATTEMPTS = 3;
const LOCK_IN_RANGE_PENALTY = 8;

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function isValidScore(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

export function lockCompetitionBaseline(
  reliableScores: readonly number[]
): number | null {
  const firstThree = reliableScores.slice(0, MIN_BASELINE_ATTEMPTS);
  if (
    firstThree.length < MIN_BASELINE_ATTEMPTS ||
    !firstThree.every(isValidScore)
  ) {
    return null;
  }

  const sorted = [...firstThree].sort((a, b) => a - b);
  return sorted[1] ?? null;
}

export function scoreClimbLane(input: {
  baselineScores: readonly number[];
  currentScore: number;
}): {
  baselineScore: number;
  rawImprovement: number;
  laneScore: number;
} | null {
  if (!isValidScore(input.currentScore)) return null;

  const baselineScore = lockCompetitionBaseline(input.baselineScores);
  if (baselineScore == null) return null;

  const rawImprovement = input.currentScore - baselineScore;
  if (rawImprovement <= 0) {
    return { baselineScore, rawImprovement, laneScore: 0 };
  }

  const remainingHeadroom = Math.max(1, 100 - baselineScore);
  const laneScore = clampScore((rawImprovement / remainingHeadroom) * 100);

  return { baselineScore, rawImprovement, laneScore };
}

export function scoreLockInLane(
  reliableScores: readonly number[]
): {
  range: number;
  laneScore: number;
} | null {
  if (
    reliableScores.length < MIN_BASELINE_ATTEMPTS ||
    !reliableScores.every(isValidScore)
  ) {
    return null;
  }

  const min = Math.min(...reliableScores);
  const max = Math.max(...reliableScores);
  const range = max - min;

  return {
    range,
    laneScore: clampScore(100 - range * LOCK_IN_RANGE_PENALTY),
  };
}

export function scoreCrewContribution(
  qualifiedAttemptsToday: number
): number {
  if (!Number.isFinite(qualifiedAttemptsToday) || qualifiedAttemptsToday <= 0) {
    return 0;
  }

  const qualifyingAttempts = Math.min(
    Math.floor(qualifiedAttemptsToday),
    ARCADE_REWARD_CONTRACT.qualityBonusAttemptCapPerDay
  );

  return qualifyingAttempts * 10;
}

export function isCompetitionEvidenceEligible(input: {
  known: boolean;
  level: "low" | "medium" | "high" | null;
  requiresReview: boolean;
}): boolean {
  return input.known && input.level === "high" && !input.requiresReview;
}
