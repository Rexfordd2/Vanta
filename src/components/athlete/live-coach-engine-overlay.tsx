"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createLiveCoachEngine,
  type LiveCoachEngine,
  type LiveCoachState,
} from "@/lib/capture/live-coach-engine";
import {
  browserHapticAdapter,
  browserSpeechAdapter,
  createLiveCoachOutputs,
  type LiveCoachOutputs,
  type LiveCoachOutputSettings,
} from "@/lib/capture/live-coach-output";
import { buildLiveCoachSummary, type LiveCoachSummary } from "@/lib/capture/live-coach-summary";
import type { LivePoseLandmarks } from "@/lib/capture/capture-joint-map";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";

/** How often the overlay asks the engine for its state. The engine paces its own evaluations. */
const COACH_TICK_MS = 250;

export const LIVE_COACH_ENGINE_NOTE =
  "Experimental live feedback. Your grade still comes from the recorded clip.";

const STATUS_COPY: Record<Exclude<LiveCoachState["status"], "cue" | "unavailable">, string> = {
  paused: "Live feedback paused.",
  warming_up: "Live feedback is warming up. Stay in view.",
  tracking_unreliable: "No feedback until your whole body is in view.",
  waiting_for_rep: "Watching for a full rep.",
  watching: "Watching.",
  resolved: "That cue hasn't shown on your last reps.",
  uncertain: "Not sure from this view, so no cue.",
};

/** Statuses where nothing may be said aloud or felt: any speech in progress stops. */
const QUIET_STATUSES: ReadonlySet<LiveCoachState["status"]> = new Set([
  "paused",
  "unavailable",
  "tracking_unreliable",
  "uncertain",
  "warming_up",
]);

export function liveCoachStatusText(state: LiveCoachState): string {
  if (state.status === "cue" && state.cue) return state.cue.text;
  if (state.status === "unavailable") {
    return state.availability.available ? "Live feedback is off." : state.availability.message;
  }
  return STATUS_COPY[state.status as keyof typeof STATUS_COPY] ?? "";
}

/**
 * Feeds the Grade camera's existing pose snapshots into the live coach engine
 * (no second pose model), hands new cues to the chosen outputs, and builds
 * the set summary on finish(). Landmarks stay in memory and are dropped when
 * the camera stops.
 */
export function useLiveCoachEngine({
  enabled,
  cameraLive,
  movementId,
  cameraAngle,
  experimentalAllowed,
  output,
  now = () => performance.now(),
  outputs: outputsOverride,
}: {
  enabled: boolean;
  cameraLive: boolean;
  movementId: MovementId;
  cameraAngle: AnalysisCameraAngle;
  experimentalAllowed: boolean;
  output: LiveCoachOutputSettings;
  now?: () => number;
  outputs?: LiveCoachOutputs;
}): {
  push: (landmarks: LivePoseLandmarks | null) => void;
  state: LiveCoachState | null;
  finish: () => LiveCoachSummary | null;
  supports: { speech: boolean; haptics: boolean };
} {
  const engineRef = useRef<LiveCoachEngine | null>(null);
  const outputsRef = useRef<LiveCoachOutputs | null>(null);
  if (outputsRef.current == null) {
    outputsRef.current =
      outputsOverride ??
      createLiveCoachOutputs({ speech: browserSpeechAdapter(), haptics: browserHapticAdapter() });
  }
  const nowRef = useRef(now);
  nowRef.current = now;
  const outputRef = useRef(output);
  outputRef.current = output;
  const lastDeliveredRef = useRef<number | null>(null);
  const [state, setState] = useState<LiveCoachState | null>(null);
  const [supports] = useState(() => outputsRef.current!.supports());

  // One engine per enabled session. Exercise or angle changes go through
  // changeExercise so cue memory starts over and the change is logged.
  const initialRef = useRef({ movementId, cameraAngle, experimentalAllowed });
  initialRef.current = { movementId, cameraAngle, experimentalAllowed };
  useEffect(() => {
    if (!enabled) {
      engineRef.current = null;
      outputsRef.current?.cancel();
      setState(null);
      return;
    }
    const engine = createLiveCoachEngine(initialRef.current);
    engineRef.current = engine;
    setState(engine.state());
    return () => {
      outputsRef.current?.cancel();
      engine.reset();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, [enabled]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setState(engine.changeExercise(movementId, cameraAngle, nowRef.current()));
    lastDeliveredRef.current = null;
  }, [movementId, cameraAngle]);

  // Camera stopped after it was live: clear the window and stop any speech.
  const wasLiveRef = useRef(false);
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) {
      wasLiveRef.current = false;
      return;
    }
    if (cameraLive) {
      wasLiveRef.current = true;
      return;
    }
    if (!wasLiveRef.current) return;
    wasLiveRef.current = false;
    outputsRef.current?.cancel();
    setState(engine.interrupt("camera_stopped", nowRef.current()));
  }, [cameraLive, enabled]);

  // Page hidden (phone locked, app switched): same as a camera stop.
  useEffect(() => {
    if (!enabled || typeof document === "undefined") return;
    const onVisibility = () => {
      if (!document.hidden) return;
      const engine = engineRef.current;
      if (!engine) return;
      outputsRef.current?.cancel();
      setState(engine.interrupt("page_hidden", nowRef.current()));
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => {
      const engine = engineRef.current;
      if (!engine) return;
      const next = engine.tick(nowRef.current());
      if (next.status === "cue" && next.cue && lastDeliveredRef.current !== next.cue.shownAtMs) {
        lastDeliveredRef.current = next.cue.shownAtMs;
        outputsRef.current?.deliver(next.cue, outputRef.current);
      } else if (QUIET_STATUSES.has(next.status)) {
        outputsRef.current?.cancel();
      }
      setState((prev) =>
        prev &&
        prev.status === next.status &&
        prev.cue?.shownAtMs === next.cue?.shownAtMs &&
        prev.resolved?.atMs === next.resolved?.atMs &&
        prev.availability === next.availability
          ? prev
          : next
      );
    }, COACH_TICK_MS);
    return () => clearInterval(id);
  }, [enabled]);

  const push = useCallback((landmarks: LivePoseLandmarks | null) => {
    engineRef.current?.push(landmarks, nowRef.current());
  }, []);

  const finish = useCallback((): LiveCoachSummary | null => {
    const engine = engineRef.current;
    if (!engine) return null;
    const at = nowRef.current();
    engine.tick(at);
    outputsRef.current?.cancel();
    engine.interrupt("set_finished", at);
    const summary = buildLiveCoachSummary({
      state: engine.state(),
      events: engine.events(),
      statusTime: engine.statusTime(),
      faultRepCounts: engine.faultRepCounts(),
      outputs: outputsRef.current?.stats() ?? null,
    });
    engine.reset();
    lastDeliveredRef.current = null;
    setState(engine.state());
    return summary;
  }, []);

  return { push, state, finish, supports };
}

export function LiveCoachEngineOverlay({
  state,
  silent,
}: {
  state: LiveCoachState | null;
  silent: boolean;
}) {
  if (!state) return null;
  const cue = state.status === "cue" && !silent ? state.cue : null;
  const text = silent && state.status === "cue"
    ? "Silent mode. Your summary shows after the set."
    : liveCoachStatusText(state);
  return (
    <div
      className="pointer-events-none absolute inset-x-4 bottom-[calc(max(7.5rem,env(safe-area-inset-bottom))+1rem)] z-[7] flex flex-col items-center gap-1"
      data-testid="live-coach-engine"
    >
      <p
        className={
          cue
            ? "rounded-sm bg-black/80 px-4 py-2 text-center text-lg font-semibold text-white backdrop-blur-sm"
            : "rounded-sm bg-black/60 px-3 py-1.5 text-center text-xs text-white/80 backdrop-blur-sm"
        }
        data-testid="live-coach-engine-text"
        data-status={state.status}
        data-phase={state.phase ?? ""}
        role="status"
        aria-live="polite"
      >
        {text}
      </p>
      <p className="rounded-sm bg-black/50 px-2 py-0.5 text-center text-[10px] text-white/70">
        {LIVE_COACH_ENGINE_NOTE}
      </p>
    </div>
  );
}

function ToggleChip({
  label,
  pressed,
  onClick,
  testId,
}: {
  label: string;
  pressed: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      data-testid={testId}
      className={
        pressed
          ? "min-h-[36px] rounded-sm border border-white bg-white px-3 text-xs font-semibold text-black"
          : "min-h-[36px] rounded-sm border border-white/40 bg-black/40 px-3 text-xs text-white"
      }
    >
      {label}
    </button>
  );
}

/** Output choices. Voice and vibration only appear where the browser has them. */
export function LiveCoachOutputControls({
  value,
  onChange,
  supports,
}: {
  value: LiveCoachOutputSettings;
  onChange: (next: LiveCoachOutputSettings) => void;
  supports: { speech: boolean; haptics: boolean };
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-center gap-2"
      role="group"
      aria-label="Live feedback output"
      data-testid="live-coach-output-controls"
    >
      <ToggleChip
        label="Silent"
        pressed={value.silent}
        testId="live-coach-output-silent"
        onClick={() => onChange({ ...value, silent: !value.silent })}
      />
      {supports.speech ? (
        <ToggleChip
          label="Speak cues"
          pressed={value.speech && !value.silent}
          testId="live-coach-output-speech"
          onClick={() => onChange({ ...value, speech: !value.speech, silent: false })}
        />
      ) : null}
      {supports.haptics ? (
        <ToggleChip
          label="Vibrate"
          pressed={value.haptics && !value.silent}
          testId="live-coach-output-haptics"
          onClick={() => onChange({ ...value, haptics: !value.haptics, silent: false })}
        />
      ) : null}
    </div>
  );
}
