/**
 * Post-set summary for the live coach. Counts and existing guidance only:
 * no landmarks, frames or timestamps of body points are kept.
 */

import { getPrimaryCueForFault } from "@/modules/cues/library";
import { getFaultById } from "@/modules/faults/registry";
import type {
  LiveCoachEvent,
  LiveCoachState,
  LiveCoachStatus,
} from "@/lib/capture/live-coach-engine";
import type { LiveCoachOutputStats } from "@/lib/capture/live-coach-output";
import type { MovementId } from "@/types/movements";

export interface LiveCoachSummaryCue {
  cueId: string;
  faultId: string;
  faultName: string;
  text: string;
  shown: number;
  suppressedAfterRepeats: boolean;
  resolved: boolean;
}

export interface LiveCoachSummaryGuidance {
  faultId: string;
  faultName: string;
  explanation: string | null;
  cue: string | null;
}

export interface LiveCoachSummary {
  movementId: MovementId;
  available: boolean;
  unavailableMessage: string | null;
  durationMs: number;
  repsScored: number;
  repsUnscored: number;
  cues: LiveCoachSummaryCue[];
  /** Faults the analyzer saw on two or more scored reps, most often first. */
  repeatedObservations: { faultId: string; faultName: string; reps: number }[];
  tracking: {
    /** Share of active time with tracking good enough to judge, 0 to 100. */
    goodPercent: number;
    unreliablePercent: number;
    uncertainPercent: number;
    interruptions: number;
  };
  uncertainNotes: string[];
  guidance: LiveCoachSummaryGuidance[];
  outputs: LiveCoachOutputStats | null;
  exerciseChanges: number;
}

const GOOD: LiveCoachStatus[] = ["waiting_for_rep", "watching", "cue", "resolved"];

export function buildLiveCoachSummary(input: {
  state: LiveCoachState;
  events: readonly LiveCoachEvent[];
  statusTime: Readonly<Record<LiveCoachStatus, number>>;
  faultRepCounts: ReadonlyMap<string, number>;
  outputs?: LiveCoachOutputStats | null;
}): LiveCoachSummary {
  const { state, events, statusTime } = input;
  const movementId = state.movementId;
  const activeMs =
    Object.entries(statusTime)
      .filter(([status]) => status !== "paused" && status !== "unavailable")
      .reduce((sum, [, ms]) => sum + ms, 0) || 0;
  const pct = (ms: number) => (activeMs > 0 ? Math.round((ms / activeMs) * 100) : 0);
  const sum = (statuses: LiveCoachStatus[]) => statuses.reduce((total, s) => total + statusTime[s], 0);

  const cueMap = new Map<string, LiveCoachSummaryCue>();
  for (const event of events) {
    if (!event.cueId || !event.faultId) continue;
    if (event.movementId !== movementId) continue;
    let entry = cueMap.get(event.cueId);
    if (!entry) {
      const cue = getPrimaryCueForFault(movementId, event.faultId);
      entry = {
        cueId: event.cueId,
        faultId: event.faultId,
        faultName: getFaultById(movementId, event.faultId)?.name ?? event.faultId,
        text: cue?.shortCue ?? cue?.athleteCue ?? "",
        shown: 0,
        suppressedAfterRepeats: false,
        resolved: false,
      };
      cueMap.set(event.cueId, entry);
    }
    if (event.type === "cue_shown") entry.shown += 1;
    if (event.type === "cue_suppressed") entry.suppressedAfterRepeats = true;
    if (event.type === "cue_resolved") entry.resolved = true;
  }

  const repeatedObservations = [...input.faultRepCounts.entries()]
    .filter(([, reps]) => reps >= 2)
    .map(([faultId, reps]) => ({
      faultId,
      faultName: getFaultById(movementId, faultId)?.name ?? faultId,
      reps,
    }))
    .sort((a, b) => b.reps - a.reps || a.faultId.localeCompare(b.faultId));

  const repsScored = events.filter((e) => e.type === "rep_scored" && e.movementId === movementId).length;
  const repsUnscored = events.filter((e) => e.type === "rep_unscored" && e.movementId === movementId).length;
  // Finishing the set is not an interruption.
  const interruptions = events.filter((e) => e.type === "interrupted" && e.reason !== "set_finished").length;

  const uncertainNotes: string[] = [];
  if (repsUnscored > 0) {
    uncertainNotes.push(
      `${repsUnscored} rep${repsUnscored === 1 ? " was" : "s were"} not scored because the view wasn't clear enough.`
    );
  }
  if (sum(["tracking_unreliable"]) > 0) {
    uncertainNotes.push("Part of the set had body points out of view, so nothing was judged then.");
  }
  if (interruptions > 0) {
    uncertainNotes.push("The camera stopped during the set, so that part was not watched.");
  }

  const guidanceIds = new Set<string>([
    ...[...cueMap.values()].map((c) => c.faultId),
    ...repeatedObservations.map((r) => r.faultId),
  ]);
  const guidance: LiveCoachSummaryGuidance[] = [...guidanceIds].map((faultId) => {
    const fault = getFaultById(movementId, faultId);
    const cue = getPrimaryCueForFault(movementId, faultId);
    return {
      faultId,
      faultName: fault?.name ?? faultId,
      explanation: fault?.athleteExplanation ?? null,
      cue: cue?.detailedCue ?? cue?.athleteCue ?? null,
    };
  });

  return {
    movementId,
    available: state.availability.available,
    unavailableMessage: state.availability.available ? null : state.availability.message,
    durationMs: activeMs,
    repsScored,
    repsUnscored,
    cues: [...cueMap.values()],
    repeatedObservations,
    tracking: {
      goodPercent: pct(sum(GOOD)),
      unreliablePercent: pct(sum(["tracking_unreliable"])),
      uncertainPercent: pct(sum(["uncertain", "warming_up"])),
      interruptions,
    },
    uncertainNotes,
    guidance,
    outputs: input.outputs ?? null,
    exerciseChanges: events.filter((e) => e.type === "exercise_changed").length,
  };
}
