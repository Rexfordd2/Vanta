import { Card } from "@/components/ui/card";
import type { BodyReactionResultView } from "@/app/app/arena-pack-actions";

function ms(value: number | null): string {
  return value == null ? "—" : `${value.toLocaleString("en-US")} ms`;
}

/**
 * The body reaction results: camera-estimated response times, always labelled
 * as camera estimates and never as laboratory measures.
 */
export function BodyReactionBreakdown({ view }: { view: BodyReactionResultView }) {
  const rows: Array<[string, string]> = [
    ["Valid rounds", `${view.valid} of ${view.trials}`],
    ["Invalid rounds", String(view.invalid)],
    ["Median", ms(view.medianMs)],
    ["Best valid", ms(view.bestMs)],
    ["Consistency (typical spread)", view.consistencyMs == null ? "—" : `± ${view.consistencyMs} ms`],
    ["False starts", String(view.falseStarts)],
    [
      "Direction accuracy",
      view.directionAccuracyPct == null ? "—" : `${view.directionAccuracyPct}%`,
    ],
    ["Tracking interruptions", String(view.trackingInterruptions)],
  ];
  if (view.missed > 0) rows.push(["Missed cues", String(view.missed)]);
  if (view.lowConfidence > 0) rows.push(["Unclear moves", String(view.lowConfidence)]);
  return (
    <Card flush>
      <div className="space-y-3 p-5" data-testid="body-reaction-breakdown">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-subtle">{view.label}</p>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-xs text-fg-subtle">{label}</dt>
              <dd className="text-right font-mono text-sm tabular-nums text-fg">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-fg-subtle">
          Cue: {view.cueMode === "visual_sound" ? "visual + tone" : "visual"} · Measured by: {view.measurementSource}
        </p>
        <p className="text-xs text-fg-subtle">
          These times run from the frame that showed the cue to the camera frame where your move began. They
          include the camera&apos;s own delay, nothing is subtracted, and they are not laboratory reaction times.
          Rounds need at least three valid moves for a median.
        </p>
      </div>
    </Card>
  );
}
