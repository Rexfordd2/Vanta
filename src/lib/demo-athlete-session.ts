"use client";

import type { AnalysisCameraAngle, MovementScoringResult } from "@/types/analysis";
import type { Achievement } from "@/types/achievements";
import type { Mission } from "@/types/missions";
import type { MovementId } from "@/types/movements";
import { ACHIEVEMENTS } from "@/modules/achievements";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import { getTrialDefinition } from "@/modules/trials";
import {
  manualReviewFallback,
  mockAnalysisEngine,
  stubAdapter,
} from "@/modules/analysis-adapters";
import { calculateSessionScore, calculateTrendScore } from "@/modules/session-trends";
import { assignMissionFromRep } from "@/modules/missions";
import { getScoringProfile } from "@/modules/scoring";

const STORAGE_KEY = "vanta.demo.athlete-session.v1";

export type DemoRepSource = "record" | "upload" | "model_only";
export type DemoAnalysisMode = "seeded" | "mock" | "manual-fallback";

export interface DemoRepRecord {
  repId: string;
  sessionId: string;
  movementId: MovementId;
  createdAt: string;
  source: DemoRepSource;
  cameraAngle: AnalysisCameraAngle;
  analysisMode: DemoAnalysisMode;
  retryOfRepId: string | null;
  result: MovementScoringResult;
  coachValidatedAt?: string | null;
  coachValidatedBy?: string | null;
}

export interface DemoSessionRecord {
  sessionId: string;
  movementId: MovementId;
  startedAt: string;
  finishedAt: string | null;
  repIds: string[];
  mission?: Mission;
}

export interface DemoAthleteState {
  version: 1;
  athleteName: string;
  athleteTag: string;
  lastMovementId: MovementId;
  currentSessionId: string | null;
  sessions: DemoSessionRecord[];
  reps: DemoRepRecord[];
}

export interface SubmitDemoRepInput {
  movementId: MovementId;
  source: DemoRepSource;
  cameraAngle: AnalysisCameraAngle;
  retryOfRepId?: string | null;
}

export interface DemoMovementProgress {
  movementId: MovementId;
  sessions: DemoSessionRecord[];
  reps: DemoRepRecord[];
  latestRep: DemoRepRecord | null;
  bestRep: DemoRepRecord | null;
  sessionScores: ReturnType<typeof calculateSessionScore>[];
  trend: ReturnType<typeof calculateTrendScore> | null;
  targetScore: number;
  trial: ReturnType<typeof getTrialDefinition>;
  currentMission: Mission;
  mostImproved: DemoImprovementEvent | null;
  correctionStreak: DemoCorrectionStreak;
  coachValidation: DemoCoachValidation | null;
}

export interface DemoComparisonSummary {
  before: DemoRepRecord;
  after: DemoRepRecord;
  deltaScore: number;
  improvedMetrics: Array<{ label: string; delta: number; after: number; before: number }>;
  slippedMetrics: Array<{ label: string; delta: number; after: number; before: number }>;
}

export interface DemoImprovementEvent extends DemoComparisonSummary {
  corrected: boolean;
}

export interface DemoCorrectionStreak {
  current: number;
  best: number;
}

export interface DemoCoachValidation {
  rep: DemoRepRecord;
  validatedAt: string;
  coachName: string;
}

export interface DemoSessionRewardSummary {
  mission: Mission;
  bestRep: DemoRepRecord | null;
  scoreDelta: number;
  correctedRepCount: number;
  nextMission: Mission | null;
  achievement: Achievement | null;
}

function uniqueId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;
}

function shiftMinutes(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
}

function metricObservationsFromResult(result: MovementScoringResult) {
  return result.metricScores.map((metric) => ({
    metricId: metric.metricId,
    score: metric.score,
    confidenceScore: metric.confidenceScore,
    rawValue: metric.rawValue ?? null,
  }));
}

function movementReps(state: DemoAthleteState, movementId: MovementId) {
  return state.reps
    .filter((rep) => rep.movementId === movementId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function getRepRecord(state: DemoAthleteState, repId: string) {
  return state.reps.find((rep) => rep.repId === repId) ?? null;
}

export function getSessionRecord(state: DemoAthleteState, sessionId: string) {
  return state.sessions.find((session) => session.sessionId === sessionId) ?? null;
}

export function getSessionRepRecords(state: DemoAthleteState, sessionId: string) {
  const session = getSessionRecord(state, sessionId);
  if (!session) {
    return [];
  }

  return session.repIds
    .map((repId) => getRepRecord(state, repId))
    .filter((rep): rep is DemoRepRecord => rep !== null);
}

export function getLatestRepForMovement(
  state: DemoAthleteState,
  movementId: MovementId
) {
  return movementReps(state, movementId).at(-1) ?? null;
}

function getBestRepFromRecords(reps: DemoRepRecord[]) {
  if (reps.length === 0) {
    return null;
  }

  return [...reps].sort((a, b) => {
    if (b.result.totalScore !== a.result.totalScore) {
      return b.result.totalScore - a.result.totalScore;
    }

    return a.createdAt.localeCompare(b.createdAt);
  })[0];
}

function createInitialMission(
  movementId: MovementId,
  assignedAt: string,
  basedOnRep: DemoRepRecord | null
): Mission {
  if (basedOnRep) {
    return assignMissionFromRep(basedOnRep.result, assignedAt);
  }

  const trial = getTrialDefinition(movementId);
  const targetScore = getScoringProfile(movementId).trialPassThreshold;

  return {
    id: uniqueId("mission"),
    movementId,
    type: "threshold",
    title: `${trial.title} Standard`,
    description: `${trial.sessionFocus} Hit ${targetScore}+ on a clean rep.`,
    targetScore,
    status: "pending",
    assignedAt,
    expiresAt: new Date(
      new Date(assignedAt).getTime() + 1000 * 60 * 60 * 48
    ).toISOString(),
  };
}

function getSessionMission(state: DemoAthleteState, session: DemoSessionRecord): Mission {
  if (session.mission) {
    return session.mission;
  }

  const priorRep =
    movementReps(state, session.movementId)
      .filter((rep) => rep.createdAt < session.startedAt)
      .at(-1) ?? null;

  return createInitialMission(session.movementId, session.startedAt, priorRep);
}

export function getImprovementEvents(
  state: DemoAthleteState,
  movementId?: MovementId
): DemoImprovementEvent[] {
  const reps = movementId
    ? movementReps(state, movementId)
    : [...state.reps].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return reps
    .filter((rep) => rep.retryOfRepId)
    .map((rep) => {
      const comparison = getDemoComparison(state, rep.repId);
      if (!comparison) {
        return null;
      }

      return {
        ...comparison,
        corrected: comparison.deltaScore > 0,
      };
    })
    .filter((event): event is DemoImprovementEvent => event !== null);
}

export function getCorrectionStreak(events: DemoImprovementEvent[]): DemoCorrectionStreak {
  let running = 0;
  let best = 0;

  for (const event of events) {
    if (event.corrected) {
      running += 1;
      best = Math.max(best, running);
    } else {
      running = 0;
    }
  }

  let current = 0;
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (!events[index].corrected) {
      break;
    }
    current += 1;
  }

  return { current, best };
}

function getCoachValidation(reps: DemoRepRecord[]): DemoCoachValidation | null {
  const validated = reps
    .filter(
      (rep): rep is DemoRepRecord & {
        coachValidatedAt: string;
        coachValidatedBy: string;
      } => Boolean(rep.coachValidatedAt && rep.coachValidatedBy)
    )
    .sort((a, b) => b.coachValidatedAt.localeCompare(a.coachValidatedAt));

  if (validated.length === 0) {
    return null;
  }

  return {
    rep: validated[0],
    validatedAt: validated[0].coachValidatedAt,
    coachName: validated[0].coachValidatedBy,
  };
}

function buildAchievement(
  code: Achievement["code"],
  earnedAt: string,
  movementId?: MovementId
): Achievement {
  const template = ACHIEVEMENTS.find((achievement) => achievement.code === code);

  if (!template) {
    throw new Error(`Unknown achievement template: ${code}`);
  }

  return {
    ...template,
    unlocked: true,
    earnedAt,
    movementId,
  };
}

function getSessionAchievement(
  state: DemoAthleteState,
  session: DemoSessionRecord,
  reps: DemoRepRecord[],
  bestRep: DemoRepRecord | null,
  correctedRepCount: number
): Achievement | null {
  const targetScore = getScoringProfile(session.movementId).trialPassThreshold;
  const priorReps = movementReps(state, session.movementId).filter(
    (rep) => rep.createdAt < session.startedAt
  );
  const priorBest = getBestRepFromRecords(priorReps)?.result.totalScore ?? null;
  const coachValidatedRep = reps.find((rep) => rep.coachValidatedAt);

  if (
    bestRep &&
    bestRep.result.totalScore >= targetScore &&
    (priorBest === null || priorBest < targetScore)
  ) {
    return buildAchievement("trial-cleared", bestRep.createdAt, session.movementId);
  }

  if (
    bestRep &&
    (priorBest === null || bestRep.result.totalScore > priorBest)
  ) {
    return buildAchievement("new-standard", bestRep.createdAt, session.movementId);
  }

  if (correctedRepCount > 0) {
    const improvedRep = getImprovementEvents(state, session.movementId).find(
      (event) => event.after.sessionId === session.sessionId && event.corrected
    );

    if (improvedRep) {
      return buildAchievement(
        "correction-applied",
        improvedRep.after.createdAt,
        session.movementId
      );
    }
  }

  if (coachValidatedRep?.coachValidatedAt) {
    return buildAchievement(
      "coach-validated",
      coachValidatedRep.coachValidatedAt,
      session.movementId
    );
  }

  return null;
}

export function getEarnedAchievements(
  state: DemoAthleteState,
  movementId?: MovementId
): Achievement[] {
  const movements = movementId ? [movementId] : ACTIVE_MOVEMENTS.map((movement) => movement.id);
  const achievements: Achievement[] = [];

  for (const currentMovementId of movements) {
    const reps = movementReps(state, currentMovementId);
    const bestRep = getBestRepFromRecords(reps);
    const targetScore = getScoringProfile(currentMovementId).trialPassThreshold;
    const correctedEvent = getImprovementEvents(state, currentMovementId).find(
      (event) => event.corrected
    );
    const coachValidation = getCoachValidation(reps);

    if (correctedEvent) {
      achievements.push(
        buildAchievement(
          "correction-applied",
          correctedEvent.after.createdAt,
          currentMovementId
        )
      );
    }

    if (bestRep) {
      const priorReps = reps.filter((rep) => rep.createdAt < bestRep.createdAt);
      const priorBest = getBestRepFromRecords(priorReps)?.result.totalScore ?? null;

      if (priorBest === null || bestRep.result.totalScore > priorBest) {
        achievements.push(
          buildAchievement("new-standard", bestRep.createdAt, currentMovementId)
        );
      }

      if (bestRep.result.totalScore >= targetScore) {
        achievements.push(
          buildAchievement("trial-cleared", bestRep.createdAt, currentMovementId)
        );
      }
    }

    if (coachValidation) {
      achievements.push(
        buildAchievement(
          "coach-validated",
          coachValidation.validatedAt,
          currentMovementId
        )
      );
    }
  }

  return achievements.sort((a, b) => {
    const aDate = a.earnedAt ?? "";
    const bDate = b.earnedAt ?? "";
    return bDate.localeCompare(aDate);
  });
}

export function getMovementProgress(
  state: DemoAthleteState,
  movementId: MovementId
): DemoMovementProgress {
  const sessions = state.sessions
    .filter((session) => session.movementId === movementId && session.repIds.length > 0)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const reps = movementReps(state, movementId);
  const bestRep = getBestRepFromRecords(reps);
  const sessionScores = sessions.map((session) =>
    calculateSessionScore(
      session.sessionId,
      movementId,
      getSessionRepRecords(state, session.sessionId).map((rep) => rep.result)
    )
  );
  const improvementEvents = getImprovementEvents(state, movementId);
  const openSession = state.currentSessionId
    ? getSessionRecord(state, state.currentSessionId)
    : null;
  const liveSession =
    openSession && openSession.movementId === movementId ? openSession : null;

  return {
    movementId,
    sessions,
    reps,
    latestRep: reps.at(-1) ?? null,
    bestRep,
    sessionScores,
    trend:
      sessionScores.length > 0 ? calculateTrendScore(movementId, sessionScores) : null,
    targetScore: getScoringProfile(movementId).trialPassThreshold,
    trial: getTrialDefinition(movementId),
    currentMission: liveSession
      ? getSessionMission(state, liveSession)
      : createInitialMission(movementId, bestRep?.createdAt ?? new Date().toISOString(), bestRep),
    mostImproved:
      [...improvementEvents]
        .filter((event) => event.corrected)
        .sort((a, b) => b.deltaScore - a.deltaScore)[0] ?? null,
    correctionStreak: getCorrectionStreak(improvementEvents),
    coachValidation: getCoachValidation(reps),
  };
}

export function getDemoComparison(
  state: DemoAthleteState,
  repId: string
): DemoComparisonSummary | null {
  const after = getRepRecord(state, repId);
  if (!after) {
    return null;
  }

  const reps = movementReps(state, after.movementId);
  const fallbackBefore =
    reps.filter((rep) => rep.createdAt < after.createdAt).at(-1) ?? null;
  const before = after.retryOfRepId
    ? getRepRecord(state, after.retryOfRepId)
    : fallbackBefore;

  if (!before) {
    return null;
  }

  const metricPairs = after.result.metricScores
    .map((metric) => {
      const beforeMetric = before.result.metricScores.find(
        (candidate) => candidate.metricId === metric.metricId
      );

      return {
        label: metric.label,
        delta: metric.score - (beforeMetric?.score ?? metric.score),
        before: beforeMetric?.score ?? metric.score,
        after: metric.score,
      };
    })
    .sort((a, b) => b.delta - a.delta);

  return {
    before,
    after,
    deltaScore: after.result.totalScore - before.result.totalScore,
    improvedMetrics: metricPairs.filter((metric) => metric.delta > 0).slice(0, 3),
    slippedMetrics: metricPairs.filter((metric) => metric.delta < 0).slice(0, 2),
  };
}

function createSeedRep(
  sessionId: string,
  movementId: MovementId,
  repId: string,
  createdAt: string,
  rawScore: number,
  rawConfidence: number,
  cameraAngle: AnalysisCameraAngle,
  source: DemoRepSource,
  retryOfRepId: string | null
): DemoRepRecord {
  const seeded = stubAdapter.adapt(
    {
      provider: "seeded-demo",
      modelVersion: "demo-1",
      movementId,
      rawScore,
      rawConfidence,
      processingMs: 1100,
    },
    repId
  ) as MovementScoringResult;

  return {
    repId,
    sessionId,
    movementId,
    createdAt,
    source,
    cameraAngle,
    analysisMode: "seeded",
    retryOfRepId,
    result: {
      ...seeded,
      analyzedAt: createdAt,
      notes: [...seeded.notes, "Seeded beta history."],
    },
  };
}

function createSeedState(): DemoAthleteState {
  const plans: Array<{
    sessionId: string;
    movementId: MovementId;
    startedAt: string;
    scores: number[];
    confidence: number;
    angle: AnalysisCameraAngle;
    validatedRepIndexes?: number[];
    coachName?: string;
  }> = [
    {
      sessionId: "seed-fsa-1",
      movementId: "first-step-acceleration",
      startedAt: "2026-03-14T15:00:00.000Z",
      scores: [56, 61],
      confidence: 0.9,
      angle: "side",
    },
    {
      sessionId: "seed-fsa-2",
      movementId: "first-step-acceleration",
      startedAt: "2026-03-29T15:00:00.000Z",
      scores: [64, 69],
      confidence: 0.91,
      angle: "side",
      validatedRepIndexes: [1],
      coachName: "Coach Hale",
    },
    {
      sessionId: "seed-sm-1",
      movementId: "sprint-mechanics",
      startedAt: "2026-03-17T15:00:00.000Z",
      scores: [54, 58],
      confidence: 0.86,
      angle: "side",
    },
    {
      sessionId: "seed-sm-2",
      movementId: "sprint-mechanics",
      startedAt: "2026-03-31T15:00:00.000Z",
      scores: [61, 66],
      confidence: 0.87,
      angle: "rear_45",
    },
    {
      sessionId: "seed-bjt-1",
      movementId: "basic-jump-takeoff",
      startedAt: "2026-03-19T15:00:00.000Z",
      scores: [57, 62],
      confidence: 0.88,
      angle: "side",
    },
    {
      sessionId: "seed-bjt-2",
      movementId: "basic-jump-takeoff",
      startedAt: "2026-04-01T15:00:00.000Z",
      scores: [66, 71],
      confidence: 0.89,
      angle: "side",
    },
    {
      sessionId: "seed-lm-1",
      movementId: "landing-mechanics",
      startedAt: "2026-03-21T15:00:00.000Z",
      scores: [60, 64],
      confidence: 0.88,
      angle: "front_45",
    },
    {
      sessionId: "seed-lm-2",
      movementId: "landing-mechanics",
      startedAt: "2026-04-03T15:00:00.000Z",
      scores: [68, 73],
      confidence: 0.9,
      angle: "front_45",
      validatedRepIndexes: [1],
      coachName: "Coach Hale",
    },
  ];

  const sessions: DemoSessionRecord[] = [];
  const reps: DemoRepRecord[] = [];

  for (const plan of plans) {
    const repIds = plan.scores.map((_, index) => `${plan.sessionId}-rep-${index + 1}`);

    sessions.push({
      sessionId: plan.sessionId,
      movementId: plan.movementId,
      startedAt: plan.startedAt,
      finishedAt: shiftMinutes(plan.startedAt, 10),
      repIds,
    });

    plan.scores.forEach((rawScore, index) => {
      const createdAt = shiftMinutes(plan.startedAt, index * 3);
      const rep = createSeedRep(
        plan.sessionId,
        plan.movementId,
        repIds[index],
        createdAt,
        rawScore,
        plan.confidence,
        plan.angle,
        index === 0 ? "record" : "upload",
        index > 0 ? repIds[index - 1] : null
      );

      reps.push(
        plan.validatedRepIndexes?.includes(index)
          ? {
              ...rep,
              coachValidatedAt: shiftMinutes(createdAt, 6),
              coachValidatedBy: plan.coachName ?? "Coach",
            }
          : rep
      );
    });
  }

  return {
    version: 1,
    athleteName: "Jayden Brooks",
    athleteTag: "Beta Squad",
    lastMovementId: "first-step-acceleration",
    currentSessionId: null,
    sessions,
    reps,
  };
}

export function loadDemoAthleteState(): DemoAthleteState {
  if (typeof window === "undefined") {
    return createSeedState();
  }

  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (!stored) {
    const seeded = createSeedState();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
    return seeded;
  }

  try {
    return JSON.parse(stored) as DemoAthleteState;
  } catch {
    const seeded = createSeedState();
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
    return seeded;
  }
}

export function saveDemoAthleteState(state: DemoAthleteState) {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function ensureSession(
  state: DemoAthleteState,
  movementId: MovementId
): { state: DemoAthleteState; session: DemoSessionRecord } {
  const currentSession = state.currentSessionId
    ? getSessionRecord(state, state.currentSessionId)
    : null;

  if (
    currentSession &&
    currentSession.finishedAt === null &&
    currentSession.movementId === movementId
  ) {
    return { state, session: currentSession };
  }

  const session: DemoSessionRecord = {
    sessionId: uniqueId("session"),
    movementId,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    repIds: [],
    mission: createInitialMission(
      movementId,
      new Date().toISOString(),
      getLatestRepForMovement(state, movementId)
    ),
  };

  const nextState = {
    ...state,
    currentSessionId: session.sessionId,
    lastMovementId: movementId,
    sessions: [...state.sessions, session],
  };

  return { state: nextState, session };
}

export function submitDemoRep(
  state: DemoAthleteState,
  input: SubmitDemoRepInput
): { state: DemoAthleteState; rep: DemoRepRecord; session: DemoSessionRecord } {
  const ensured = ensureSession(state, input.movementId);
  const historicalResults = movementReps(ensured.state, input.movementId)
    .slice(-2)
    .map((rep) => rep.result);
  const repId = uniqueId("rep");
  const baseResult = mockAnalysisEngine.analyze({
    repId,
    movementId: input.movementId,
    cameraAngle: input.cameraAngle,
    previousResults: historicalResults,
  }) as MovementScoringResult;

  const shouldFallback =
    input.source === "upload" && baseResult.confidenceRating.level === "low";

  const result = shouldFallback
    ? (manualReviewFallback.analyze({
        repId,
        movementId: input.movementId,
        metricObservations: metricObservationsFromResult(baseResult),
        detectedFaultIds: baseResult.detectedFaults.map((fault) => fault.faultId),
        previousResults: historicalResults,
        confidenceOverride: 28,
        rawPayload: "Manual fallback created from low-confidence upload.",
      }) as MovementScoringResult)
    : baseResult;

  const createdAt = new Date().toISOString();
  const rep: DemoRepRecord = {
    repId,
    sessionId: ensured.session.sessionId,
    movementId: input.movementId,
    createdAt,
    source: input.source,
    cameraAngle: input.cameraAngle,
    analysisMode: shouldFallback ? "manual-fallback" : "mock",
    retryOfRepId: input.retryOfRepId ?? null,
    result: {
      ...result,
      analyzedAt: createdAt,
    },
  };

  const sessions = ensured.state.sessions.map((session) =>
    session.sessionId === ensured.session.sessionId
      ? { ...session, repIds: [...session.repIds, rep.repId] }
      : session
  );

  const nextState = {
    ...ensured.state,
    lastMovementId: input.movementId,
    sessions,
    reps: [...ensured.state.reps, rep],
  };

  return {
    state: nextState,
    rep,
    session: sessions.find((session) => session.sessionId === ensured.session.sessionId)!,
  };
}

export function finishDemoSession(state: DemoAthleteState, sessionId: string) {
  return {
    ...state,
    currentSessionId: state.currentSessionId === sessionId ? null : state.currentSessionId,
    sessions: state.sessions.map((session) =>
      session.sessionId === sessionId && session.finishedAt === null
        ? { ...session, finishedAt: new Date().toISOString() }
        : session
    ),
  };
}

export function resetDemoAthleteState() {
  const seeded = createSeedState();
  saveDemoAthleteState(seeded);
  return seeded;
}

export function getNextMission(state: DemoAthleteState, sessionId: string) {
  const reps = getSessionRepRecords(state, sessionId);
  const bestRep = getBestRepFromRecords(reps);
  return bestRep ? assignMissionFromRep(bestRep.result, bestRep.createdAt) : null;
}

export function getSessionRewardSummary(
  state: DemoAthleteState,
  sessionId: string
): DemoSessionRewardSummary | null {
  const session = getSessionRecord(state, sessionId);
  if (!session) {
    return null;
  }

  const reps = getSessionRepRecords(state, sessionId);
  const bestRep = getBestRepFromRecords(reps);
  const firstScore = reps[0]?.result.totalScore ?? 0;
  const correctedRepCount = getImprovementEvents(state, session.movementId).filter(
    (event) => event.after.sessionId === sessionId && event.corrected
  ).length;

  return {
    mission: getSessionMission(state, session),
    bestRep,
    scoreDelta: bestRep ? bestRep.result.totalScore - firstScore : 0,
    correctedRepCount,
    nextMission: getNextMission(state, sessionId),
    achievement: getSessionAchievement(state, session, reps, bestRep, correctedRepCount),
  };
}

export function getSessionShareText(state: DemoAthleteState, sessionId: string): string {
  const session = getSessionRecord(state, sessionId);
  const reward = getSessionRewardSummary(state, sessionId);

  if (!session || !reward) {
    return "Just Lift";
  }

  const trial = getTrialDefinition(session.movementId);

  return [
    `Just Lift • ${trial.title}`,
    `Best rep: ${reward.bestRep?.result.totalScore ?? "—"}`,
    `Score delta: ${reward.scoreDelta >= 0 ? "+" : ""}${reward.scoreDelta}`,
    `Corrected reps: ${reward.correctedRepCount}`,
    reward.nextMission
      ? `Next mission: ${reward.nextMission.title} (${reward.nextMission.targetScore}+)`
      : "Next mission: Build the next clean rep",
  ].join("\n");
}

export function getProgressShareText(
  state: DemoAthleteState,
  movementId: MovementId
): string {
  const progress = getMovementProgress(state, movementId);

  return [
    `Just Lift • ${progress.trial.title}`,
    `Best rep: ${progress.bestRep?.result.totalScore ?? "—"}`,
    `Trend: ${
      progress.trend
        ? `${progress.trend.direction} ${progress.trend.deltaScore >= 0 ? "+" : ""}${progress.trend.deltaScore}`
        : "building baseline"
    }`,
    `Correction streak: ${progress.correctionStreak.current}`,
    progress.coachValidation
      ? `Coach validation: ${progress.coachValidation.coachName}`
      : "Coach validation: pending",
  ].join("\n");
}

export function getTodayFocus(state: DemoAthleteState) {
  const movementSummaries = ACTIVE_MOVEMENTS.map((movement) => ({
    movement,
    progress: getMovementProgress(state, movement.id),
  }));

  const openSession =
    state.currentSessionId !== null ? getSessionRecord(state, state.currentSessionId) : null;

  if (openSession) {
    const latestRep = getSessionRepRecords(state, openSession.sessionId).at(-1) ?? null;
    const movement =
      ACTIVE_MOVEMENTS.find((item) => item.id === openSession.movementId) ?? ACTIVE_MOVEMENTS[0];
    if (!movement) {
      throw new Error("No active movements configured");
    }
    return {
      movement,
      label: "Live session",
      summary: latestRep?.result.primaryCue?.athleteCue ?? movement.athletePrompt,
      targetScore: getScoringProfile(movement.id).trialPassThreshold,
      latestRep,
    };
  }

  const weakest = [...movementSummaries].sort((a, b) => {
    const aScore = a.progress.trend?.latestScore ?? 0;
    const bScore = b.progress.trend?.latestScore ?? 0;
    return aScore - bScore;
  })[0];

  return {
    movement: weakest.movement,
    label: "Today's focus",
    summary:
      weakest.progress.latestRep?.result.primaryCue?.athleteCue ??
      weakest.movement.athletePrompt,
    targetScore: weakest.progress.targetScore,
    latestRep: weakest.progress.latestRep,
  };
}
