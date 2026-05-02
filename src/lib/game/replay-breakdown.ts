import type { ChallengeAttemptSource } from "@/lib/game/challenge-attempts";

export type ReplayAttemptSnapshot = {
  challengeSlug: string;
  challengeName: string;
  targetBpm: number;
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  movementScore: number | null;
  fatigueDropPercent: number | null;
  source: ChallengeAttemptSource;
  confidence: number;
  createdAt: string;
  rawOutput?: Record<string, unknown> | null;
};

export type ReplayBreakdown = {
  challengeSlug: string;
  challengeName: string;
  rhythmScore: number | null;
  tempoAccuracy: number | null;
  targetBpm: number;
  detectedRepCount: number | null;
  avgRepDurationMs: number | null;
  timingMissMs: number | null;
  source: ChallengeAttemptSource;
  confidence: number;
  movementScore: number | null;
  fatigueDropPercent: number | null;
  rhythmDelta: number | null;
  tempoDelta: number | null;
  movementDelta: number | null;
  topCue: string | null;
  warning: string | null;
  latestAt: string;
};

function toNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function buildReplayBreakdown(input: {
  latest: ReplayAttemptSnapshot | null;
  previous?: ReplayAttemptSnapshot | null;
  topCue?: string | null;
}): ReplayBreakdown | null {
  const latest = input.latest;
  if (!latest) {
    return null;
  }

  const raw = latest.rawOutput ?? {};
  const rhythm = raw.rhythm && typeof raw.rhythm === "object" ? (raw.rhythm as Record<string, unknown>) : {};
  const detectedRepCount = toNumber(rhythm.detectedRepCount);
  const avgRepDurationMs = toNumber(rhythm.avgRepDurationMs);
  const timingMissMs = toNumber(rhythm.timingMissMs);
  const warningFromRaw =
    typeof rhythm.warning === "string" && rhythm.warning.length > 0 ? rhythm.warning : null;
  const sourceWarning =
    latest.source === "heuristic"
      ? "Heuristic rhythm estimate; validate with stronger timing signals when available."
      : latest.source === "demo"
        ? "Demo estimate only; not intended for benchmark decisions."
        : latest.source === "unavailable"
          ? "Timing data unavailable for this attempt."
          : null;
  const previous = input.previous ?? null;

  return {
    challengeSlug: latest.challengeSlug,
    challengeName: latest.challengeName,
    rhythmScore: latest.rhythmScore,
    tempoAccuracy: latest.tempoAccuracy,
    targetBpm: latest.targetBpm,
    detectedRepCount,
    avgRepDurationMs,
    timingMissMs,
    source: latest.source,
    confidence: latest.confidence,
    movementScore: latest.movementScore,
    fatigueDropPercent: latest.fatigueDropPercent,
    rhythmDelta:
      latest.rhythmScore != null && previous?.rhythmScore != null
        ? Number((latest.rhythmScore - previous.rhythmScore).toFixed(1))
        : null,
    tempoDelta:
      latest.tempoAccuracy != null && previous?.tempoAccuracy != null
        ? Number((latest.tempoAccuracy - previous.tempoAccuracy).toFixed(1))
        : null,
    movementDelta:
      latest.movementScore != null && previous?.movementScore != null
        ? Number((latest.movementScore - previous.movementScore).toFixed(1))
        : null,
    topCue: input.topCue ?? null,
    warning: warningFromRaw ?? sourceWarning,
    latestAt: latest.createdAt,
  };
}

