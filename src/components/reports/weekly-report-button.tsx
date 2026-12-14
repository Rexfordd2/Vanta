"use client";

/**
 * Weekly progress report from reps already on screen (athlete history or Coach OS).
 * Built on this device when asked; nothing is saved or uploaded.
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { buildWeeklyProgressReport, type WeeklyRep } from "@/lib/reports/build";
import type { ReportModel } from "@/lib/reports/types";
import { ReportView } from "./report-view";

export function WeeklyReportButton({
  title,
  team,
  reps,
  gradeBasis,
  label,
}: {
  /** Athlete display name, or the team's name. */
  title: string;
  team: boolean;
  reps: readonly WeeklyRep[];
  gradeBasis: "after_override" | "saved_automated";
  label?: string;
}) {
  const [model, setModel] = useState<ReportModel | null>(null);
  return (
    <div className="space-y-3" data-testid="weekly-report">
      <Button
        size="sm"
        variant="secondary"
        onClick={() => {
          const now = new Date();
          setModel(model ? null : buildWeeklyProgressReport({ generatedAt: now.toISOString(), weekEnding: now.toISOString().slice(0, 10), title, team, reps, gradeBasis }));
        }}
      >
        {model ? "Hide weekly report" : label ?? "Weekly progress report"}
      </Button>
      {model ? <ReportView model={model} /> : null}
    </div>
  );
}
