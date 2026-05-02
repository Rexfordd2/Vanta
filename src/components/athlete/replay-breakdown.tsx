"use client";

import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricRow } from "@/components/ui/metric-row";
import type { ReplayBreakdown } from "@/lib/game/replay-breakdown";

export function AthleteReplayBreakdown({
  breakdown,
}: {
  breakdown: ReplayBreakdown | null;
}) {
  if (!breakdown) {
    return (
      <Card flush>
        <div className="p-4">
          <EmptyState
            title="No replay breakdown yet."
            description="Replay what happened. Fix one thing. Run it back."
            compact
          />
        </div>
      </Card>
    );
  }

  return (
    <Card flush>
      <div className="p-4">
        <p className="label mb-3">Just Lift replay breakdown</p>
        <MetricRow label="Rhythm score" value={breakdown.rhythmScore ?? "—"} />
        <MetricRow label="Tempo accuracy" value={breakdown.tempoAccuracy ?? "—"} />
        <MetricRow label="Target BPM" value={breakdown.targetBpm} />
        <MetricRow label="Detected reps" value={breakdown.detectedRepCount ?? "—"} />
        <MetricRow
          label="Avg rep duration"
          value={
            breakdown.avgRepDurationMs != null
              ? `${breakdown.avgRepDurationMs.toFixed(1)} ms`
              : "—"
          }
        />
        <MetricRow
          label="Timing miss"
          value={
            breakdown.timingMissMs != null
              ? `${breakdown.timingMissMs.toFixed(1)} ms`
              : "—"
          }
        />
        <MetricRow
          label="Source / confidence"
          value={`${breakdown.source} · ${Math.round(breakdown.confidence * 100)}%`}
        />
        <MetricRow label="Movement score" value={breakdown.movementScore ?? "—"} />
        <MetricRow
          label="Fatigue drop"
          value={
            breakdown.fatigueDropPercent != null
              ? `${breakdown.fatigueDropPercent.toFixed(1)}%`
              : "—"
          }
        />
        <MetricRow
          label="Previous deltas"
          value={`R ${breakdown.rhythmDelta == null ? "—" : `${breakdown.rhythmDelta >= 0 ? "+" : ""}${breakdown.rhythmDelta}`} · T ${breakdown.tempoDelta == null ? "—" : `${breakdown.tempoDelta >= 0 ? "+" : ""}${breakdown.tempoDelta}`} · M ${breakdown.movementDelta == null ? "—" : `${breakdown.movementDelta >= 0 ? "+" : ""}${breakdown.movementDelta}`}`}
        />
        <MetricRow
          label="Top cue"
          value={breakdown.topCue ?? "No cue yet - score another clean attempt."}
        />
        {breakdown.warning && (
          <p className="text-vanta-ash text-xs mt-3">{breakdown.warning}</p>
        )}
      </div>
    </Card>
  );
}

