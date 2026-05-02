import type { AnalysisCameraAngle, MovementScoringResult } from "@/types/analysis";
import type { DetectedFault, FaultDefinition } from "@/types/faults";
import type { RecommendedCue } from "@/types/cues";
import type { MovementId } from "@/types/movements";
import type { LoadInput } from "@/types/load-input";
import type { CoachingNote } from "@/lib/coach/coaching-note-types";
import type { VelocityMetrics } from "@/lib/analysis/velocity-metrics";
import { ACTIVE_MOVEMENTS } from "@/modules/movements";
import { CUE_LIBRARY, getCuesForFault } from "@/modules/cues/library";
import { getFaultById, getFaultsForMovement } from "@/modules/faults";
import { assignMissionFromRep } from "@/modules/missions";
import { getMovementProfile } from "@/modules/movement-profiles";
import { getScoringProfile } from "@/modules/scoring";
import { mockAnalysisEngine } from "@/modules/analysis-adapters";

export const COACH_WORKSPACE_STORAGE_KEY = "vanta.coach.workspace.v1";

export type CoachRepSource = "live-upload" | "demo-upload";
export type CoachReviewState = "pending" | "approved" | "overridden";
export type CoachMissionState = "assigned" | "in_progress" | "completed";

export interface CoachAthleteProfile {
  id: string;
  name: string;
  email?: string;
  team: string;
  sport: string;
  position: string;
  classYear: number;
  primaryMovementId: MovementId;
  headline: string;
  focusLabel: string;
}

export interface CoachRepRecord {
  repId: string;
  athleteId: string;
  movementId: MovementId;
  createdAt: string;
  cameraAngle: AnalysisCameraAngle;
  source: CoachRepSource;
  clipLabel: string;
  result: MovementScoringResult;
  /** Supabase Storage object path for the raw video (null when not uploaded). */
  videoPath?: string | null;
  /** Bucket that holds the video (e.g. "rep-videos"). */
  storageBucket?: string | null;
  /** Optional exercise mode tagged at capture time (sprint, squat, etc.). */
  exerciseType?: string | null;
  /** Optional load metadata captured with the rep. */
  loadInput?: LoadInput | null;
  /** Analysis provider label for safe coach context. */
  analysisSource?: string | null;
  /** Optional top issue from feedback extraction. */
  topIssue?: string | null;
  /** Optional velocity metrics shown when confidence is sufficient. */
  velocityMetrics?: VelocityMetrics | null;
  /** Deterministic coaching note persisted from analysis payload. */
  coachingNote?: CoachingNote | null;
}

export interface CoachReviewDecision {
  repId: string;
  status: Exclude<CoachReviewState, "pending">;
  reviewedAt: string;
  correctedScore?: number;
  correctedFaultId?: string;
  correctedCueId?: string;
  note?: string;
}

export interface CoachMissionRecord {
  id: string;
  athleteId: string;
  movementId: MovementId;
  title: string;
  description: string;
  targetScore: number;
  status: CoachMissionState;
  dueAt: string;
  createdAt: string;
  completionRate: number;
  basedOnRepId?: string;
}

export interface CoachChallengeAttemptRecord {
  id: string;
  athleteId: string;
  challengeSlug: string;
  challengeName: string;
  exerciseType: string;
  targetBpm: number;
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  movementScore: number | null;
  fatigueDropPercent: number | null;
  source: "pose" | "velocity" | "heuristic" | "demo" | "unavailable";
  confidence: number;
  createdAt: string;
}

export interface CoachChallengeInsightSummary {
  challengeSlug: string;
  challengeName: string;
  bestRhythmScore: number | null;
  latestRhythmScore: number | null;
  latestMovementScore: number | null;
  latestSource: CoachChallengeAttemptRecord["source"];
  latestConfidence: number;
  latestAt: string;
  attemptCount: number;
}

export interface CoachWorkspaceState {
  version: 1;
  coachName: string;
  teamName: string;
  athletes: CoachAthleteProfile[];
  reps: CoachRepRecord[];
  challengeAttempts: CoachChallengeAttemptRecord[];
  missions: CoachMissionRecord[];
  reviews: Record<string, CoachReviewDecision>;
  athleteNotes: Record<string, string>;
}

export interface EffectiveRepView {
  rep: CoachRepRecord;
  review: CoachReviewDecision | null;
  status: CoachReviewState;
  score: number;
  fault: DetectedFault | null;
  cue: RecommendedCue | null;
}

export interface CoachAthleteSummary {
  athlete: CoachAthleteProfile;
  latestRep: EffectiveRepView | null;
  reviewCount: number;
  bestScore: number | null;
  averageScore: number | null;
  deltaFromBaseline: number;
  recurringFault: string | null;
  consistencyIndex: number;
  activeMission: CoachMissionRecord | null;
}

export interface CoachDashboardData {
  rosterSize: number;
  pendingReviewCount: number;
  athletesNeedingReview: number;
  missionCompletionRate: number;
  recentUploadsAwaitingReview: EffectiveRepView[];
  fastestImprovers: CoachAthleteSummary[];
  commonFaults: Array<{ name: string; count: number }>;
  lowConsistencyAthletes: CoachAthleteSummary[];
  missionSummary: Array<{ label: string; value: number }>;
}

export interface CoachAthleteDetailData {
  athlete: CoachAthleteProfile;
  summary: CoachAthleteSummary;
  reps: EffectiveRepView[];
  movementTrend: Array<{ label: string; score: number; confidence: number }>;
  recurringFault: string | null;
  activeMission: CoachMissionRecord | null;
  latestClips: EffectiveRepView[];
  challengeInsights: CoachChallengeInsightSummary[];
  latestNote: string;
}

export interface CoachInsightsData {
  teamAverage: number;
  missionCompletionRate: number;
  athleteMovementAverages: Array<{
    athlete: CoachAthleteProfile;
    values: Record<MovementId, number | null>;
  }>;
  faultPatterns: Array<{ name: string; count: number; share: number }>;
  completionByMovement: Array<{ movementId: MovementId; name: string; rate: number }>;
}

interface SeedRepPlan {
  repId: string;
  movementId: MovementId;
  createdAt: string;
  score: number;
  confidence: number;
  source: CoachRepSource;
  cameraAngle: AnalysisCameraAngle;
  faultIndex?: number;
  clipLabel: string;
}

interface SeedAthletePlan {
  athlete: CoachAthleteProfile;
  reps: SeedRepPlan[];
  mission: {
    targetScore: number;
    status: CoachMissionState;
    completionRate: number;
    dueAt: string;
  };
  note: string;
}

function clampScore(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function minutesAfter(iso: string, minutes: number) {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
}

function getMovementName(movementId: MovementId) {
  return ACTIVE_MOVEMENTS.find((movement) => movement.id === movementId)?.name ?? movementId;
}

function getCueById(movementId: MovementId, cueId: string) {
  return (CUE_LIBRARY[movementId] ?? []).find((cue) => cue.id === cueId);
}

function buildMetricObservations(score: number, confidence: number, movementId: MovementId) {
  const profile = getMovementProfile(movementId);
  return profile.metricDefinitions.map((metric, index) => ({
    metricId: metric.id,
    score: clampScore(score - index * 2 + ((index % 3) - 1) * 2),
    confidenceScore: clampScore(confidence - (index % 4) * 3),
    rawValue: clampScore(score - index),
  }));
}

function buildSeedRep(
  athleteId: string,
  plan: SeedRepPlan,
  previousResults: MovementScoringResult[]
): CoachRepRecord {
  const faults = getFaultsForMovement(plan.movementId);
  const faultId =
    faults[Math.min(plan.faultIndex ?? 0, Math.max(faults.length - 1, 0))]?.id;
  const result = mockAnalysisEngine.analyze({
    repId: plan.repId,
    movementId: plan.movementId,
    cameraAngle: plan.cameraAngle,
    metricObservations: buildMetricObservations(
      plan.score,
      plan.confidence,
      plan.movementId
    ),
    detectedFaultIds: faultId ? [faultId] : undefined,
    confidenceOverride: plan.confidence,
    previousResults,
  }) as MovementScoringResult;

  return {
    repId: plan.repId,
    athleteId,
    movementId: plan.movementId,
    createdAt: plan.createdAt,
    cameraAngle: plan.cameraAngle,
    source: plan.source,
    clipLabel: plan.clipLabel,
    result: {
      ...result,
      analyzedAt: plan.createdAt,
      publishedToAthlete: !result.confidenceRating.requiresReview,
      notes: [
        ...result.notes,
        plan.source === "live-upload"
          ? "Captured from athlete upload."
          : "Seeded investor demo upload.",
      ],
    },
  };
}

function buildMission(
  athleteId: string,
  rep: CoachRepRecord,
  plan: SeedAthletePlan["mission"]
): CoachMissionRecord {
  const baseMission = assignMissionFromRep(rep.result, rep.createdAt);
  return {
    id: `mission-${athleteId}`,
    athleteId,
    movementId: rep.movementId,
    title: baseMission.title,
    description: baseMission.description,
    targetScore: plan.targetScore,
    status: plan.status,
    dueAt: plan.dueAt,
    createdAt: rep.createdAt,
    completionRate: plan.completionRate,
    basedOnRepId: rep.repId,
  };
}

function buildSeedWorkspace(): CoachWorkspaceState {
  const athletePlans: SeedAthletePlan[] = [
    {
      athlete: {
        id: "athlete-marcus-hill",
        name: "Marcus Hill",
        team: "Northside Falcons",
        sport: "Football",
        position: "WR",
        classYear: 2027,
        primaryMovementId: "first-step-acceleration",
        headline: "Fast start, still leaks rise on rep two.",
        focusLabel: "Explode low for the first two steps.",
      },
      reps: [
        {
          repId: "rep-marcus-1",
          movementId: "first-step-acceleration",
          createdAt: "2026-03-18T16:10:00.000Z",
          score: 58,
          confidence: 84,
          source: "live-upload",
          cameraAngle: "side",
          faultIndex: 0,
          clipLabel: "March accel rep",
        },
        {
          repId: "rep-marcus-2",
          movementId: "first-step-acceleration",
          createdAt: "2026-03-31T16:20:00.000Z",
          score: 67,
          confidence: 82,
          source: "live-upload",
          cameraAngle: "rear_45",
          faultIndex: 0,
          clipLabel: "March review rep",
        },
        {
          repId: "rep-marcus-3",
          movementId: "first-step-acceleration",
          createdAt: "2026-04-05T16:40:00.000Z",
          score: 76,
          confidence: 89,
          source: "live-upload",
          cameraAngle: "side",
          faultIndex: 1,
          clipLabel: "Latest accel clip",
        },
      ],
      mission: {
        targetScore: 82,
        status: "in_progress",
        completionRate: 68,
        dueAt: "2026-04-11T23:00:00.000Z",
      },
      note:
        "Responds to simple first-step language. Keep the cue short and stay on projection, not volume.",
    },
    {
      athlete: {
        id: "athlete-avery-chen",
        name: "Avery Chen",
        team: "Northside Falcons",
        sport: "Football",
        position: "DB",
        classYear: 2028,
        primaryMovementId: "landing-mechanics",
        headline: "Control is improving, still soft on the stick.",
        focusLabel: "Own the landing and freeze the finish.",
      },
      reps: [
        {
          repId: "rep-avery-1",
          movementId: "landing-mechanics",
          createdAt: "2026-03-20T15:10:00.000Z",
          score: 61,
          confidence: 86,
          source: "demo-upload",
          cameraAngle: "front_45",
          faultIndex: 0,
          clipLabel: "Baseline landing",
        },
        {
          repId: "rep-avery-2",
          movementId: "landing-mechanics",
          createdAt: "2026-04-01T15:20:00.000Z",
          score: 68,
          confidence: 41,
          source: "live-upload",
          cameraAngle: "front",
          faultIndex: 0,
          clipLabel: "Front-angle landing",
        },
        {
          repId: "rep-avery-3",
          movementId: "landing-mechanics",
          createdAt: "2026-04-05T15:42:00.000Z",
          score: 73,
          confidence: 88,
          source: "live-upload",
          cameraAngle: "front_45",
          faultIndex: 1,
          clipLabel: "Latest landing clip",
        },
      ],
      mission: {
        targetScore: 77,
        status: "assigned",
        completionRate: 42,
        dueAt: "2026-04-12T23:00:00.000Z",
      },
      note:
        "Shows up well on front-45. When the angle drifts front-only, coach should tighten the fault before athlete sees it.",
    },
    {
      athlete: {
        id: "athlete-noah-patel",
        name: "Noah Patel",
        team: "Northside Falcons",
        sport: "Football",
        position: "RB",
        classYear: 2027,
        primaryMovementId: "sprint-mechanics",
        headline: "High upside, but the rep quality swings too much session to session.",
        focusLabel: "Make the fast rep repeatable.",
      },
      reps: [
        {
          repId: "rep-noah-1",
          movementId: "sprint-mechanics",
          createdAt: "2026-03-17T17:10:00.000Z",
          score: 78,
          confidence: 83,
          source: "live-upload",
          cameraAngle: "side",
          faultIndex: 0,
          clipLabel: "Strong sprint rep",
        },
        {
          repId: "rep-noah-2",
          movementId: "sprint-mechanics",
          createdAt: "2026-04-03T17:25:00.000Z",
          score: 61,
          confidence: 44,
          source: "demo-upload",
          cameraAngle: "front",
          faultIndex: 1,
          clipLabel: "Noisy sprint angle",
        },
        {
          repId: "rep-noah-3",
          movementId: "sprint-mechanics",
          createdAt: "2026-04-05T17:46:00.000Z",
          score: 82,
          confidence: 85,
          source: "live-upload",
          cameraAngle: "side",
          faultIndex: 0,
          clipLabel: "Latest sprint clip",
        },
      ],
      mission: {
        targetScore: 85,
        status: "in_progress",
        completionRate: 74,
        dueAt: "2026-04-13T23:00:00.000Z",
      },
      note:
        "When he rushes the setup, the rep falls apart. Good candidate for mission tightening instead of more volume.",
    },
    {
      athlete: {
        id: "athlete-elijah-carter",
        name: "Elijah Carter",
        team: "Northside Falcons",
        sport: "Football",
        position: "CB",
        classYear: 2028,
        primaryMovementId: "first-step-acceleration",
        headline: "The clearest improvement story on the roster this week.",
        focusLabel: "Keep stacking the clean first step.",
      },
      reps: [
        {
          repId: "rep-elijah-1",
          movementId: "first-step-acceleration",
          createdAt: "2026-03-15T14:10:00.000Z",
          score: 48,
          confidence: 80,
          source: "demo-upload",
          cameraAngle: "side",
          faultIndex: 0,
          clipLabel: "Baseline start",
        },
        {
          repId: "rep-elijah-2",
          movementId: "first-step-acceleration",
          createdAt: "2026-03-28T14:22:00.000Z",
          score: 57,
          confidence: 81,
          source: "live-upload",
          cameraAngle: "rear_45",
          faultIndex: 1,
          clipLabel: "Midpoint start",
        },
        {
          repId: "rep-elijah-3",
          movementId: "first-step-acceleration",
          createdAt: "2026-04-06T14:36:00.000Z",
          score: 69,
          confidence: 87,
          source: "live-upload",
          cameraAngle: "side",
          faultIndex: 1,
          clipLabel: "Latest start clip",
        },
      ],
      mission: {
        targetScore: 73,
        status: "completed",
        completionRate: 100,
        dueAt: "2026-04-10T23:00:00.000Z",
      },
      note:
        "Use him on the dashboard as proof that the loop drives change. The cue is landing clean for him fast.",
    },
    {
      athlete: {
        id: "athlete-sofia-martinez",
        name: "Sofia Martinez",
        team: "Northside Falcons",
        sport: "Soccer",
        position: "Wing",
        classYear: 2029,
        primaryMovementId: "landing-mechanics",
        headline: "Uploads are coming in, but the camera angle is forcing coach review.",
        focusLabel: "Lock cleaner front-45 clips before raising the target.",
      },
      reps: [
        {
          repId: "rep-sofia-1",
          movementId: "landing-mechanics",
          createdAt: "2026-04-02T18:04:00.000Z",
          score: 63,
          confidence: 39,
          source: "live-upload",
          cameraAngle: "front",
          faultIndex: 0,
          clipLabel: "Front upload 1",
        },
        {
          repId: "rep-sofia-2",
          movementId: "landing-mechanics",
          createdAt: "2026-04-06T18:14:00.000Z",
          score: 66,
          confidence: 36,
          source: "live-upload",
          cameraAngle: "front",
          faultIndex: 1,
          clipLabel: "Front upload 2",
        },
      ],
      mission: {
        targetScore: 72,
        status: "assigned",
        completionRate: 28,
        dueAt: "2026-04-12T23:00:00.000Z",
      },
      note:
        "Needs camera-angle cleanup before the model can carry more of the load. Great example of coach amplification, not replacement.",
    },
    {
      athlete: {
        id: "athlete-jada-lewis",
        name: "Jada Lewis",
        team: "Northside Falcons",
        sport: "Basketball",
        position: "Guard",
        classYear: 2027,
        primaryMovementId: "basic-jump-takeoff",
        headline: "Power shows up fast, but the latest clip still needs a coach decision.",
        focusLabel: "Clean the load before chasing a bigger score.",
      },
      reps: [
        {
          repId: "rep-jada-1",
          movementId: "basic-jump-takeoff",
          createdAt: "2026-03-26T13:14:00.000Z",
          score: 71,
          confidence: 82,
          source: "live-upload",
          cameraAngle: "side",
          faultIndex: 0,
          clipLabel: "Power baseline",
        },
        {
          repId: "rep-jada-2",
          movementId: "basic-jump-takeoff",
          createdAt: "2026-04-06T13:24:00.000Z",
          score: 59,
          confidence: 33,
          source: "demo-upload",
          cameraAngle: "front",
          faultIndex: 1,
          clipLabel: "Latest jump upload",
        },
      ],
      mission: {
        targetScore: 75,
        status: "assigned",
        completionRate: 35,
        dueAt: "2026-04-12T23:00:00.000Z",
      },
      note:
        "Explosive athlete. Use the mission panel to keep the assignment technical instead of just asking for another max jump.",
    },
  ];

  const athletes = athletePlans.map((plan) => plan.athlete);
  const reps: CoachRepRecord[] = [];
  const missions: CoachMissionRecord[] = [];
  const athleteNotes: Record<string, string> = {};

  for (const plan of athletePlans) {
    athleteNotes[plan.athlete.id] = plan.note;
    const previousByMovement = new Map<MovementId, MovementScoringResult[]>();
    const orderedPlans = [...plan.reps].sort((left, right) =>
      left.createdAt.localeCompare(right.createdAt)
    );

    const builtReps = orderedPlans.map((repPlan) => {
      const previous = previousByMovement.get(repPlan.movementId) ?? [];
      const rep = buildSeedRep(plan.athlete.id, repPlan, previous);
      previousByMovement.set(repPlan.movementId, [...previous, rep.result].slice(-3));
      return rep;
    });

    reps.push(...builtReps);
    missions.push(buildMission(plan.athlete.id, builtReps[builtReps.length - 1], plan.mission));
  }

  const reviews: Record<string, CoachReviewDecision> = {};
  const averyOverrideFault =
    getFaultsForMovement("landing-mechanics")[1]?.id ??
    getFaultsForMovement("landing-mechanics")[0]?.id;
  const averyOverrideCue = averyOverrideFault
    ? getCuesForFault("landing-mechanics", averyOverrideFault)[0]?.id
    : undefined;
  reviews["rep-avery-2"] = {
    repId: "rep-avery-2",
    status: "overridden",
    reviewedAt: minutesAfter("2026-04-01T15:20:00.000Z", 28),
    correctedScore: 71,
    correctedFaultId: averyOverrideFault,
    correctedCueId: averyOverrideCue,
    note: "Front angle softened the read. Keeping the fault but raising the score and tightening the cue.",
  };

  reviews["rep-noah-2"] = {
    repId: "rep-noah-2",
    status: "approved",
    reviewedAt: minutesAfter("2026-04-03T17:25:00.000Z", 19),
    note: "Confidence was low, but the app's fault/cue were directionally right.",
  };

  return {
    version: 1,
    coachName: "Coach Rivera",
    teamName: "Northside Falcons",
    athletes,
    reps: reps.sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    challengeAttempts: [],
    missions,
    reviews,
    athleteNotes,
  };
}

export function createCoachWorkspaceSeed(): CoachWorkspaceState {
  return buildSeedWorkspace();
}

export function loadCoachWorkspaceState(): CoachWorkspaceState {
  if (typeof window === "undefined") {
    return createCoachWorkspaceSeed();
  }

  const stored = window.localStorage.getItem(COACH_WORKSPACE_STORAGE_KEY);
  if (!stored) {
    const seed = createCoachWorkspaceSeed();
    window.localStorage.setItem(COACH_WORKSPACE_STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }

  try {
    return JSON.parse(stored) as CoachWorkspaceState;
  } catch {
    const seed = createCoachWorkspaceSeed();
    window.localStorage.setItem(COACH_WORKSPACE_STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }
}

export function persistCoachWorkspaceState(state: CoachWorkspaceState) {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(COACH_WORKSPACE_STORAGE_KEY, JSON.stringify(state));
}

export function resetCoachWorkspaceState() {
  const seed = createCoachWorkspaceSeed();
  persistCoachWorkspaceState(seed);
  return seed;
}

function toDetectedFault(
  movementId: MovementId,
  faultId: string,
  fallback: DetectedFault | null
): DetectedFault | null {
  const fault = getFaultById(movementId, faultId);
  if (!fault) {
    return fallback;
  }

  return {
    faultId: fault.id,
    movementId,
    name: fault.name,
    severity: fault.severity,
    metricId: fault.metricId,
    impactScore: fallback?.impactScore ?? 34,
    confidenceScore: fallback?.confidenceScore ?? 78,
    observation:
      fallback?.observation ?? fault.athleteExplanation ?? fault.description,
  };
}

function toRecommendedCue(
  movementId: MovementId,
  cueId: string,
  fallback: RecommendedCue | null
): RecommendedCue | null {
  const cue = getCueById(movementId, cueId);
  if (!cue) {
    return fallback;
  }

  return {
    cueId: cue.id,
    movementId,
    faultId: cue.faultId,
    athleteCue: cue.athleteCue,
    shortCue: cue.shortCue,
    detailedCue: cue.detailedCue,
    coachNote: cue.coachNote,
    priority: cue.priority,
    reason: fallback?.reason ?? `Addresses ${cue.faultId}.`,
  };
}

export function getEffectiveRepView(
  state: CoachWorkspaceState,
  rep: CoachRepRecord
): EffectiveRepView {
  const review = state.reviews[rep.repId] ?? null;
  const status: CoachReviewState =
    review?.status ??
    (rep.result.confidenceRating.requiresReview ? "pending" : "approved");
  const fallbackFault = rep.result.primaryFault;
  const fault =
    review?.correctedFaultId && review.status === "overridden"
      ? toDetectedFault(rep.movementId, review.correctedFaultId, fallbackFault)
      : fallbackFault;
  const faultCueFallback =
    fault && fault.faultId !== rep.result.primaryFault?.faultId
      ? (() => {
          const defaultCue = getCuesForFault(rep.movementId, fault.faultId)[0];
          return defaultCue
            ? toRecommendedCue(rep.movementId, defaultCue.id, rep.result.primaryCue)
            : rep.result.primaryCue;
        })()
      : rep.result.primaryCue;
  const cue =
    review?.correctedCueId && review.status === "overridden"
      ? toRecommendedCue(rep.movementId, review.correctedCueId, faultCueFallback)
      : faultCueFallback;

  return {
    rep,
    review,
    status,
    score:
      review?.status === "overridden" && typeof review.correctedScore === "number"
        ? clampScore(review.correctedScore)
        : rep.result.totalScore,
    fault,
    cue,
  };
}

export function getEffectiveRepsForAthlete(
  state: CoachWorkspaceState,
  athleteId: string
) {
  return state.reps
    .filter((rep) => rep.athleteId === athleteId)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .map((rep) => getEffectiveRepView(state, rep));
}

export function getActiveMission(
  state: CoachWorkspaceState,
  athleteId: string
): CoachMissionRecord | null {
  return (
    state.missions.find(
      (mission) =>
        mission.athleteId === athleteId && mission.status !== "completed"
    ) ?? null
  );
}

function average(values: number[]) {
  if (values.length === 0) {
    return null;
  }
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function getRecurringFaultName(reps: EffectiveRepView[]) {
  const counts = new Map<string, number>();
  for (const rep of reps) {
    if (!rep.fault) {
      continue;
    }
    counts.set(rep.fault.name, (counts.get(rep.fault.name) ?? 0) + 1);
  }

  return [...counts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ?? null;
}

function getConsistencyIndex(reps: EffectiveRepView[]) {
  const values = reps.slice(0, 4).map((rep) => rep.score);
  if (values.length <= 1) {
    return 100;
  }
  return clampScore(100 - (Math.max(...values) - Math.min(...values)) * 4);
}

export function getAthleteSummary(
  state: CoachWorkspaceState,
  athlete: CoachAthleteProfile
): CoachAthleteSummary {
  const reps = getEffectiveRepsForAthlete(state, athlete.id);
  const scores = reps.map((rep) => rep.score);
  const latestRep = reps[0] ?? null;
  const baseline = reps.at(-1)?.score ?? latestRep?.score ?? 0;
  return {
    athlete,
    latestRep,
    reviewCount: reps.filter((rep) => rep.status === "pending").length,
    bestScore: scores.length > 0 ? Math.max(...scores) : null,
    averageScore: average(scores),
    deltaFromBaseline: latestRep ? latestRep.score - baseline : 0,
    recurringFault: getRecurringFaultName(reps),
    consistencyIndex: getConsistencyIndex(reps),
    activeMission: getActiveMission(state, athlete.id),
  };
}

export function getAthleteSummaries(state: CoachWorkspaceState) {
  return state.athletes.map((athlete) => getAthleteSummary(state, athlete));
}

export function getReviewQueue(state: CoachWorkspaceState) {
  return state.reps
    .map((rep) => getEffectiveRepView(state, rep))
    .filter((rep) => rep.status === "pending")
    .sort((left, right) => right.rep.createdAt.localeCompare(left.rep.createdAt));
}

export function getDashboardData(state: CoachWorkspaceState): CoachDashboardData {
  const summaries = getAthleteSummaries(state);
  const pending = getReviewQueue(state);
  const effectiveReps = state.reps.map((rep) => getEffectiveRepView(state, rep));
  const faultCounts = new Map<string, number>();

  for (const rep of effectiveReps) {
    if (!rep.fault) {
      continue;
    }
    faultCounts.set(rep.fault.name, (faultCounts.get(rep.fault.name) ?? 0) + 1);
  }

  const missionSummary = [
    {
      label: "Complete",
      value: state.missions.filter((mission) => mission.status === "completed").length,
    },
    {
      label: "In play",
      value: state.missions.filter((mission) => mission.status === "in_progress").length,
    },
    {
      label: "Assigned",
      value: state.missions.filter((mission) => mission.status === "assigned").length,
    },
  ];

  return {
    rosterSize: state.athletes.length,
    pendingReviewCount: pending.length,
    athletesNeedingReview: new Set(pending.map((rep) => rep.rep.athleteId)).size,
    missionCompletionRate: Math.round(
      (state.missions.filter((mission) => mission.status === "completed").length /
        state.missions.length) *
        100
    ),
    recentUploadsAwaitingReview: pending.slice(0, 4),
    fastestImprovers: [...summaries]
      .sort((left, right) => right.deltaFromBaseline - left.deltaFromBaseline)
      .slice(0, 3),
    commonFaults: [...faultCounts.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 4)
      .map(([name, count]) => ({ name, count })),
    lowConsistencyAthletes: [...summaries]
      .sort((left, right) => left.consistencyIndex - right.consistencyIndex)
      .slice(0, 3),
    missionSummary,
  };
}

export function getAthleteDetailData(
  state: CoachWorkspaceState,
  athleteId: string
): CoachAthleteDetailData | null {
  const athlete = state.athletes.find((candidate) => candidate.id === athleteId);
  if (!athlete) {
    return null;
  }

  const summary = getAthleteSummary(state, athlete);
  const reps = getEffectiveRepsForAthlete(state, athlete.id);
  const movementReps = reps
    .filter((rep) => rep.rep.movementId === athlete.primaryMovementId)
    .reverse();

  return {
    athlete,
    summary,
    reps,
    movementTrend: movementReps.map((rep, index) => ({
      label: `Rep ${index + 1}`,
      score: rep.score,
      confidence: rep.rep.result.confidenceScore,
    })),
    recurringFault: summary.recurringFault,
    activeMission: summary.activeMission,
    latestClips: reps.slice(0, 3),
    challengeInsights: getChallengeInsightsForAthlete(state, athlete.id),
    latestNote: state.athleteNotes[athlete.id] ?? "",
  };
}

export function getChallengeInsightsForAthlete(
  state: CoachWorkspaceState,
  athleteId: string
): CoachChallengeInsightSummary[] {
  const attempts = state.challengeAttempts
    .filter((attempt) => attempt.athleteId === athleteId)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const grouped = new Map<string, CoachChallengeInsightSummary>();

  for (const attempt of attempts) {
    const existing = grouped.get(attempt.challengeSlug);
    if (!existing) {
      grouped.set(attempt.challengeSlug, {
        challengeSlug: attempt.challengeSlug,
        challengeName: attempt.challengeName,
        bestRhythmScore: attempt.rhythmScore,
        latestRhythmScore: attempt.rhythmScore,
        latestMovementScore: attempt.movementScore,
        latestSource: attempt.source,
        latestConfidence: attempt.confidence,
        latestAt: attempt.createdAt,
        attemptCount: 1,
      });
      continue;
    }

    const bestScore =
      existing.bestRhythmScore == null
        ? attempt.rhythmScore
        : attempt.rhythmScore == null
          ? existing.bestRhythmScore
          : Math.max(existing.bestRhythmScore, attempt.rhythmScore);
    grouped.set(attempt.challengeSlug, {
      ...existing,
      bestRhythmScore: bestScore,
      attemptCount: existing.attemptCount + 1,
    });
  }

  return [...grouped.values()].sort((left, right) => {
    const leftBest = left.bestRhythmScore ?? -1;
    const rightBest = right.bestRhythmScore ?? -1;
    if (rightBest !== leftBest) return rightBest - leftBest;
    return right.latestAt.localeCompare(left.latestAt);
  });
}

export function getInsightsData(state: CoachWorkspaceState): CoachInsightsData {
  const effectiveReps = state.reps.map((rep) => getEffectiveRepView(state, rep));
  const teamAverage = average(effectiveReps.map((rep) => rep.score)) ?? 0;
  const athleteMovementAverages = state.athletes.map((athlete) => {
    const values = Object.fromEntries(
      ACTIVE_MOVEMENTS.map((movement) => {
        const scores = effectiveReps
          .filter(
            (rep) =>
              rep.rep.athleteId === athlete.id && rep.rep.movementId === movement.id
          )
          .map((rep) => rep.score);
        return [movement.id, average(scores)];
      })
    ) as Record<MovementId, number | null>;

    return {
      athlete,
      values,
    };
  });

  const faultCounts = new Map<string, number>();
  for (const rep of effectiveReps) {
    if (!rep.fault) {
      continue;
    }
    faultCounts.set(rep.fault.name, (faultCounts.get(rep.fault.name) ?? 0) + 1);
  }

  const totalFaultCount = [...faultCounts.values()].reduce((sum, value) => sum + value, 0);
  const completionByMovement = ACTIVE_MOVEMENTS.map((movement) => {
    const movementMissions = state.missions.filter(
      (mission) => mission.movementId === movement.id
    );
    const completed = movementMissions.filter(
      (mission) => mission.status === "completed"
    ).length;
    return {
      movementId: movement.id,
      name: movement.name,
      rate:
        movementMissions.length > 0
          ? Math.round((completed / movementMissions.length) * 100)
          : 0,
    };
  });

  return {
    teamAverage,
    missionCompletionRate: Math.round(
      (state.missions.filter((mission) => mission.status === "completed").length /
        state.missions.length) *
        100
    ),
    athleteMovementAverages,
    faultPatterns: [...faultCounts.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 5)
      .map(([name, count]) => ({
        name,
        count,
        share: totalFaultCount > 0 ? Math.round((count / totalFaultCount) * 100) : 0,
      })),
    completionByMovement,
  };
}

export function createMissionForAthlete(
  state: CoachWorkspaceState,
  athleteId: string
): CoachWorkspaceState {
  const latestRep = state.reps.find((rep) => rep.athleteId === athleteId);
  if (!latestRep) {
    return state;
  }

  const effective = getEffectiveRepView(state, latestRep);
  const scoringProfile = getScoringProfile(latestRep.movementId);
  const base = assignMissionFromRep(
    {
      ...latestRep.result,
      totalScore: effective.score,
      primaryFault: effective.fault,
      primaryCue: effective.cue,
    },
    new Date().toISOString()
  );

  const nextMission: CoachMissionRecord = {
    id: `mission-${athleteId}-${Date.now()}`,
    athleteId,
    movementId: latestRep.movementId,
    title: base.title,
    description: base.description,
    targetScore: Math.max(
      base.targetScore,
      Math.min(100, Math.max(scoringProfile.trialPassThreshold, effective.score + 4))
    ),
    status: "assigned",
    dueAt: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString(),
    createdAt: new Date().toISOString(),
    completionRate: 0,
    basedOnRepId: latestRep.repId,
  };

  return {
    ...state,
    missions: [
      ...state.missions.filter(
        (mission) => mission.athleteId !== athleteId || mission.status === "completed"
      ),
      nextMission,
    ],
  };
}

export function updateMissionForAthlete(
  state: CoachWorkspaceState,
  athleteId: string,
  updates: Partial<Pick<CoachMissionRecord, "targetScore" | "status" | "description" | "title">>
): CoachWorkspaceState {
  const existing = getActiveMission(state, athleteId);
  if (!existing) {
    return createMissionForAthlete(state, athleteId);
  }

  return {
    ...state,
    missions: state.missions.map((mission) =>
      mission.id === existing.id
        ? {
            ...mission,
            ...updates,
            targetScore:
              typeof updates.targetScore === "number"
                ? clampScore(updates.targetScore)
                : mission.targetScore,
            completionRate:
              updates.status === "completed" ? 100 : mission.completionRate,
          }
        : mission
    ),
  };
}

export function updateAthleteNote(
  state: CoachWorkspaceState,
  athleteId: string,
  note: string
): CoachWorkspaceState {
  return {
    ...state,
    athleteNotes: {
      ...state.athleteNotes,
      [athleteId]: note,
    },
  };
}

export function approveRepReview(
  state: CoachWorkspaceState,
  repId: string,
  note?: string
): CoachWorkspaceState {
  return {
    ...state,
    reviews: {
      ...state.reviews,
      [repId]: {
        repId,
        status: "approved",
        reviewedAt: new Date().toISOString(),
        note,
      },
    },
  };
}

export function overrideRepReview(
  state: CoachWorkspaceState,
  repId: string,
  payload: {
    correctedScore: number;
    correctedFaultId?: string;
    correctedCueId?: string;
    note?: string;
  }
): CoachWorkspaceState {
  return {
    ...state,
    reviews: {
      ...state.reviews,
      [repId]: {
        repId,
        status: "overridden",
        reviewedAt: new Date().toISOString(),
        correctedScore: clampScore(payload.correctedScore),
        correctedFaultId: payload.correctedFaultId,
        correctedCueId: payload.correctedCueId,
        note: payload.note,
      },
    },
  };
}

export function getMovementTarget(movementId: MovementId) {
  return getScoringProfile(movementId).trialPassThreshold;
}

export function getFaultOptions(movementId: MovementId): FaultDefinition[] {
  return getFaultsForMovement(movementId);
}

export function getMovementLabel(movementId: MovementId) {
  return getMovementName(movementId);
}
