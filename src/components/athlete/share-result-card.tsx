"use client";

import { useMemo, useState } from "react";
import { BRAND } from "@/config/brand";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export interface ShareResultCardData {
  exerciseLabel: string;
  movementScore: number;
  movementScoreLabel: string;
  topIssue: string | null;
  topCue: string | null;
  analyzedAtIso: string;
  analysisSource: string;
  analysisConfidencePercent: number | null;
  velocityAvgMps: number | null;
}

export function buildShareResultSummary(input: ShareResultCardData): string {
  const date = new Date(input.analyzedAtIso).toLocaleDateString("en-US");
  const velocityLine =
    input.velocityAvgMps != null
      ? `Velocity (avg): ${input.velocityAvgMps.toFixed(2)} m/s (beta estimate)`
      : "Velocity (avg): not available";

  return [
    `${BRAND.name} Result Card`,
    `Exercise: ${input.exerciseLabel}`,
    `Movement score: ${input.movementScore} (${input.movementScoreLabel})`,
    `Top issue: ${input.topIssue ?? "No major issue flagged"}`,
    `Top cue: ${input.topCue ?? "Keep rep shape consistent"}`,
    `Date: ${date}`,
    `Analysis source: ${input.analysisSource}`,
    `Analysis confidence: ${
      input.analysisConfidencePercent != null
        ? `${Math.round(input.analysisConfidencePercent)}%`
        : "not available"
    }`,
    velocityLine,
    "Privacy: summary only, no private video links included.",
  ].join("\n");
}

export function ShareResultCard({ data }: { data: ShareResultCardData }) {
  const [copied, setCopied] = useState(false);
  const summary = useMemo(() => buildShareResultSummary(data), [data]);

  async function copySummary() {
    if (!navigator?.clipboard) return;
    await navigator.clipboard.writeText(summary);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <Card flush>
      <div className="p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="label mb-1">{BRAND.name}</p>
            <p className="text-vanta-white text-base font-semibold">Shareable result card</p>
            <p className="text-vanta-smoke text-xs mt-1">
              Text summary only. Private video URLs are never shared.
            </p>
          </div>
          <Button type="button" variant="secondary" onClick={() => void copySummary()}>
            {copied ? "Copied" : "Copy summary"}
          </Button>
        </div>

        <div className="border border-vanta-steel rounded-sm bg-vanta-obsidian px-3 py-3 text-xs text-vanta-ash whitespace-pre-line">
          {summary}
        </div>

        <div className="flex items-center justify-between gap-2">
          <p className="text-vanta-smoke text-xs">Image export is not enabled in this beta build.</p>
          <Button type="button" variant="ghost" disabled>
            Image export TODO
          </Button>
        </div>
      </div>
    </Card>
  );
}
