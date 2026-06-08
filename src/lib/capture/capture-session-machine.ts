import type { LiveCaptureSession } from "@/lib/capture/media-recorder";

export type CaptureSessionState =
  | { phase: "idle" }
  | { phase: "requesting" }
  | { phase: "ready"; session: LiveCaptureSession }
  | { phase: "recording"; session: LiveCaptureSession; startedAtMs: number }
  | { phase: "stopped" };

export type CaptureSessionEvent =
  | { type: "request" }
  | { type: "ready"; session: LiveCaptureSession }
  | { type: "start_recording"; atMs: number }
  | { type: "stop" }
  | { type: "reset" };

export const initialCaptureSessionState: CaptureSessionState = { phase: "idle" };

/**
 * Small state reducer for live capture controls. Keeps state transitions
 * explicit and prevents impossible UI combinations during capture lifecycle.
 */
export function reduceCaptureSessionState(
  state: CaptureSessionState,
  event: CaptureSessionEvent
): CaptureSessionState {
  switch (event.type) {
    case "request":
      return { phase: "requesting" };
    case "ready":
      return { phase: "ready", session: event.session };
    case "start_recording":
      if (state.phase !== "ready") return state;
      return {
        phase: "recording",
        session: state.session,
        startedAtMs: event.atMs,
      };
    case "stop":
      if (state.phase !== "recording") return state;
      return { phase: "stopped" };
    case "reset":
      return { phase: "idle" };
    default:
      return state;
  }
}
