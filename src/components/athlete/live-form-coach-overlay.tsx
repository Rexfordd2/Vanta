"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createLiveFormCoach,
  type LiveFormCoach,
  type LiveFormCoachState,
} from "@/lib/capture/live-form-coach";
import type { LivePoseLandmarks } from "@/lib/capture/capture-joint-map";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";

/** How often the overlay asks the coach for its state. The coach itself paces evaluations. */
const COACH_TICK_MS = 250;

export const LIVE_FORM_COACH_BETA_NOTE =
  "Form coach beta. Cues only. Your grade still comes from the recorded clip.";

const STATUS_COPY: Record<Exclude<LiveFormCoachState["status"], "cue">, string> = {
  warming_up: "Form coach is warming up. Stay in view.",
  watching: "Form coach is watching.",
  needs_better_view: "Form coach needs a clearer full-body view.",
};

/**
 * Feeds live pose snapshots into the in-memory form coach and publishes its
 * state to React only when the shown cue or status changes. Landmarks stay in
 * memory and are dropped when the camera closes.
 */
export function useLiveFormCoach({
  enabled,
  movementId,
  cameraAngle,
  now = () => performance.now(),
}: {
  enabled: boolean;
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  now?: () => number;
}): { push: (landmarks: LivePoseLandmarks | null) => void; state: LiveFormCoachState | null } {
  const coachRef = useRef<LiveFormCoach | null>(null);
  const nowRef = useRef(now);
  nowRef.current = now;
  const [state, setState] = useState<LiveFormCoachState | null>(null);

  useEffect(() => {
    if (!enabled) {
      coachRef.current = null;
      setState(null);
      return;
    }
    const coach = createLiveFormCoach({ movementId, cameraAngle });
    coachRef.current = coach;
    setState(coach.state());
    const id = setInterval(() => {
      const next = coach.tick(nowRef.current());
      setState((prev) =>
        prev && prev.status === next.status && prev.cue?.cueId === next.cue?.cueId &&
        prev.cue?.shownAtMs === next.cue?.shownAtMs
          ? prev
          : next
      );
    }, COACH_TICK_MS);
    return () => {
      clearInterval(id);
      coach.reset();
      if (coachRef.current === coach) coachRef.current = null;
    };
  }, [enabled, movementId, cameraAngle]);

  const push = useCallback((landmarks: LivePoseLandmarks | null) => {
    coachRef.current?.push(landmarks, nowRef.current());
  }, []);

  return { push, state };
}

export function LiveFormCoachOverlay({ state }: { state: LiveFormCoachState | null }) {
  if (!state) return null;
  const cue = state.status === "cue" ? state.cue : null;
  return (
    <div
      className="pointer-events-none absolute inset-x-4 bottom-[calc(max(7.5rem,env(safe-area-inset-bottom))+1rem)] z-[7] flex flex-col items-center gap-1"
      data-testid="live-form-coach"
    >
      <p
        className={
          cue
            ? "rounded-sm bg-black/80 px-4 py-2 text-center text-lg font-semibold text-white backdrop-blur-sm"
            : "rounded-sm bg-black/60 px-3 py-1.5 text-center text-xs text-white/80 backdrop-blur-sm"
        }
        data-testid="live-form-coach-cue"
        data-status={state.status}
        role="status"
        aria-live="polite"
      >
        {cue ? cue.text : STATUS_COPY[state.status as Exclude<LiveFormCoachState["status"], "cue">]}
      </p>
      <p className="rounded-sm bg-black/50 px-2 py-0.5 text-center text-[10px] text-white/70">
        {LIVE_FORM_COACH_BETA_NOTE}
      </p>
    </div>
  );
}
