"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { CoachReportData } from "@/lib/coach/report-data";

function formatDate(iso: string) {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function CoachReportPreview({ data }: { data: CoachReportData }) {
  return (
    <Card flush className="print-report border-signal-blue/30">
      <div className="p-4 flex items-center justify-between border-b border-vanta-steel">
        <div>
          <p className="label">{data.brand} coach report</p>
          <p className="text-vanta-white text-lg font-semibold">
            {data.athleteName}
          </p>
          <p className="text-vanta-smoke text-xs">
            Generated {formatDate(data.generatedAt)}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="no-print"
          onClick={() => window.print()}
        >
          Print / Save PDF
        </Button>
      </div>

      <div className="p-4 grid grid-cols-1 lg:grid-cols-2 gap-4 text-sm">
        <div className="space-y-1">
          <p className="text-vanta-ash">Athlete: {data.athleteName}</p>
          <p className="text-vanta-ash">Email: {data.athleteEmail ?? "Not available"}</p>
          <p className="text-vanta-ash">Coach: {data.coachName ?? "Not available"}</p>
          <p className="text-vanta-ash">Exercise: {data.exerciseType}</p>
          <p className="text-vanta-ash">Analyzed: {formatDate(data.analyzedAt)}</p>
        </div>
        <div className="space-y-1">
          <p className="text-vanta-white">Movement score: {data.movementScore ?? "Not enough data yet"}</p>
          <p className="text-vanta-ash">Score label: {data.movementScoreLabel}</p>
          <p className="text-vanta-ash">Top issue: {data.topIssue ?? "Not enough data yet"}</p>
          <p className="text-vanta-ash">Load: {data.loadLabel ?? "Not enough data yet"}</p>
          <p className="text-vanta-ash">Velocity: {data.velocitySummary}</p>
        </div>
      </div>

      <div className="px-4 pb-4 space-y-3 text-sm">
        <div>
          <p className="label mb-1">Feedback items</p>
          {data.feedbackItems.map((item) => (
            <p key={item} className="text-vanta-ash">{item}</p>
          ))}
        </div>
        <div>
          <p className="label mb-1">Coaching note</p>
          <p className="text-vanta-ash">{data.coachingNote ?? "Not enough data yet"}</p>
          <p className="text-vanta-ash mt-1">Correction drill: {data.correctionDrill ?? "Not enough data yet"}</p>
        </div>
        {data.coachComments.length > 0 && (
          <div>
            <p className="label mb-1">Coach comments</p>
            {data.coachComments.map((comment) => (
              <div key={comment.id} className="border border-vanta-steel/60 rounded-sm p-2 mb-2">
                <p className="text-vanta-ash">{comment.body}</p>
                <p className="text-vanta-smoke text-xs">{formatDate(comment.createdAt)}</p>
              </div>
            ))}
          </div>
        )}
        <div>
          <p className="label mb-1">Analysis context</p>
          <p className="text-vanta-ash">Source: {data.analysisSource}</p>
          <p className="text-vanta-ash">Confidence: {data.analysisConfidence}</p>
        </div>
        <p className="text-vanta-smoke text-xs">{data.privacyNote}</p>
      </div>
    </Card>
  );
}
