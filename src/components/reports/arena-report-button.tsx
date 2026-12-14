"use client";

/**
 * Arena attempt summary from the result the athlete is looking at, plus the saved
 * attempt's date, versions and React rounds (read-only, own attempt only).
 * Built on this device when asked; nothing is saved or uploaded.
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getArenaReportDataAction, getAthleteReportNameAction } from "@/app/app/report-actions";
import type { ArenaPackResultView } from "@/app/app/arena-pack-actions";
import { buildArenaSummaryReport } from "@/lib/reports/build";
import type { ReportModel } from "@/lib/reports/types";
import { ReportView } from "./report-view";

export function ArenaReportButton({ result }: { result: ArenaPackResultView }) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "error" } | { kind: "ready"; model: ReportModel }>({ kind: "idle" });

  async function open() {
    if (state.kind === "ready") return setState({ kind: "idle" });
    setState({ kind: "loading" });
    const [saved, name] = await Promise.all([getArenaReportDataAction(result.attemptId), getAthleteReportNameAction()]);
    if (!saved.ok) return setState({ kind: "error" });
    const model = buildArenaSummaryReport({
      generatedAt: new Date().toISOString(),
      athleteName: name.ok ? name.name : "Athlete",
      gameName: result.gameName,
      challengeName: result.challengeName,
      optionLabel: result.optionLabel,
      createdAt: saved.data.createdAt,
      score: result.score,
      displayScore: result.displayScore,
      prStatus: result.prStatus,
      previousBest: result.previousBest,
      measurementLabel: result.measurementLabel,
      measurementClass: result.measurementClass,
      scoringVersion: saved.data.scoringVersion,
      rulesVersion: saved.data.rulesVersion,
      comparableKey: result.comparableKey,
      medianMs: result.medianMs,
      techniqueScore: result.techniqueScore,
      reactRounds: result.gameSlug === "react" ? saved.data.reactRounds : null,
      limitations: result.limitations,
      safetyCopy: result.safetyCopy,
    });
    setState({ kind: "ready", model });
  }

  return (
    <div className="space-y-3" data-testid="arena-report">
      <Button type="button" variant="ghost" className="w-full" onClick={open} disabled={state.kind === "loading"}>
        {state.kind === "loading" ? "Building report…" : state.kind === "ready" ? "Hide attempt report" : "Attempt report (PDF)"}
      </Button>
      {state.kind === "error" ? <p className="text-sm text-fg-muted">The saved attempt couldn&apos;t be read, so there&apos;s no report.</p> : null}
      {state.kind === "ready" ? <ReportView model={state.model} /> : null}
    </div>
  );
}
