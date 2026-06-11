"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { RepResultData } from "@/app/app/actions";

const LOW_CONFIDENCE_THRESHOLD = 35;

export function isRepUnconfident(data: Pick<
  RepResultData,
  | "confidenceKnown"
  | "confidenceScore"
  | "confidenceLevel"
  | "requiresReview"
  | "metricScores"
  | "videoGrading"
>): boolean {
  if (data.videoGrading && !data.videoGrading.sufficient) return true;
  if (!data.confidenceKnown) return false;
  if (data.confidenceScore <= LOW_CONFIDENCE_THRESHOLD) return true;
  if (data.confidenceLevel === "low" && data.metricScores.length === 0) return true;
  if (data.requiresReview && data.confidenceScore <= LOW_CONFIDENCE_THRESHOLD) return true;
  return false;
}

function mapReasons(data: RepResultData): string[] {
  const reasons: string[] = [];

  if (data.confidenceReasons.length > 0) {
    reasons.push(...data.confidenceReasons);
  }

  if (data.videoGrading?.insufficientReasons?.length) {
    reasons.push(...data.videoGrading.insufficientReasons);
  }

  const defaults = [
    "Full body may not be visible in frame",
    "Lighting may be too dark",
    "Camera may be too close",
    "Selected angle may not be ideal for this lift",
    "Movement may not be detected clearly",
    "Clip may be too short",
    "Athlete may leave frame during the set",
  ];

  if (reasons.length === 0) {
    return defaults.slice(0, 4);
  }

  return [...new Set(reasons)].slice(0, 6);
}

export interface UnconfidentClipGuidanceProps {
  data: RepResultData;
  gameModeId?: string | null;
  challengeId?: string | null;
  attemptId?: string | null;
}

/**
 * Actionable card when a clip could not be confidently graded.
 * Does not invent scores when confidence is too low.
 */
export function UnconfidentClipGuidance({
  data,
  gameModeId,
  challengeId,
  attemptId,
}: UnconfidentClipGuidanceProps) {
  const router = useRouter();

  if (!isRepUnconfident(data)) return null;

  const reasons = mapReasons(data);
  const gradeHref = `/app/grade?movement=${encodeURIComponent(data.movementId)}`;
  const sideAngleHref = `/app/grade?movement=${encodeURIComponent(data.movementId)}&angle=side`;
  const gameAttemptHref =
    attemptId != null
      ? (`/app/grade?movement=${encodeURIComponent(data.movementId)}&gameModeId=${encodeURIComponent(gameModeId ?? "")}&challengeId=${encodeURIComponent(challengeId ?? "")}&attemptId=${encodeURIComponent(attemptId)}` as Route)
      : null;

  return (
    <Card flush className="border border-signal-amber/25">
      <div className="space-y-4 p-4">
        <div>
          <p className="label mb-1 text-signal-amber">Could not confidently grade this clip</p>
          {data.confidenceKnown ? (
            <p className="text-sm text-fg">
              Confidence: {data.confidenceScore}/100 — too low for reliable grading.
            </p>
          ) : (
            <p className="text-sm text-fg">
              We do not have enough reliable signal from this capture to publish a score.
            </p>
          )}
          <p className="mt-2 text-xs text-fg-subtle">
            This is post-record analysis, not live scoring. Fix setup and try again.
          </p>
        </div>

        {reasons.length > 0 ? (
          <div>
            <p className="label mb-2">Probable causes</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-fg-muted">
              {reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <Button
            type="button"
            variant="primary"
            fullWidth
            onClick={() => router.push(gradeHref as Route)}
          >
            Re-record with setup guide
          </Button>
          <Button
            type="button"
            variant="secondary"
            fullWidth
            onClick={() => router.push(gradeHref as Route)}
          >
            Upload another clip
          </Button>
          <Button
            type="button"
            variant="ghost"
            fullWidth
            onClick={() => router.push(sideAngleHref as Route)}
          >
            Try side angle
          </Button>
          {gameAttemptHref ? (
            <Link href={gameAttemptHref} className="block">
              <Button type="button" variant="ghost" fullWidth>
                Return to game challenge
              </Button>
            </Link>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
