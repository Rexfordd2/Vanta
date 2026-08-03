/**
 * Redacted pose-stage telemetry — counts, booleans, durations, categories only.
 */

export type PoseStageName =
  | "file_selected"
  | "video_object_created"
  | "metadata_loaded"
  | "dimensions_ready"
  | "duration_ready"
  | "pose_init_started"
  | "wasm_ready"
  | "model_ready"
  | "warmup_completed"
  | "samples_generated"
  | "seeks_attempted"
  | "seeks_completed"
  | "draws_completed"
  | "inference_started"
  | "inference_completed"
  | "landmark_frames"
  | "usable_frames"
  | "sidecar_serialize_started"
  | "sidecar_serialized"
  | "analysis_request_started"
  | "analysis_request_completed"
  | "server_pose_ack";

export interface PoseStageEvent {
  stage: PoseStageName;
  ok: boolean;
  elapsedMs: number;
  cumulativeMs: number;
  count?: number;
  bytes?: number;
  category?: string;
}

export interface PoseStageTelemetrySnapshot {
  events: PoseStageEvent[];
  startedAtMs: number;
  lastCategory?: string;
}

export function createPoseStageTelemetry(): {
  mark: (
    stage: PoseStageName,
    opts?: { ok?: boolean; count?: number; bytes?: number; category?: string }
  ) => void;
  snapshot: () => PoseStageTelemetrySnapshot;
} {
  const startedAtMs =
    typeof performance !== "undefined" ? performance.now() : Date.now();
  const events: PoseStageEvent[] = [];

  return {
    mark(stage, opts) {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const cumulativeMs = Math.round(now - startedAtMs);
      const prev = events.length > 0 ? events[events.length - 1]!.cumulativeMs : 0;
      const event: PoseStageEvent = {
        stage,
        ok: opts?.ok !== false,
        elapsedMs: Math.max(0, cumulativeMs - prev),
        cumulativeMs,
        ...(opts?.count != null ? { count: opts.count } : {}),
        ...(opts?.bytes != null ? { bytes: opts.bytes } : {}),
        ...(opts?.category ? { category: opts.category } : {}),
      };
      events.push(event);
      if (typeof process !== "undefined" && process.env.NODE_ENV !== "production") {
        // Dev/Preview-safe structured log — no PII / landmarks.
        console.info("[pose-stage]", {
          stage: event.stage,
          ok: event.ok,
          elapsedMs: event.elapsedMs,
          cumulativeMs: event.cumulativeMs,
          count: event.count,
          bytes: event.bytes,
          category: event.category,
        });
      }
    },
    snapshot() {
      return {
        events: events.slice(),
        startedAtMs,
        lastCategory: events.filter((e) => e.category).at(-1)?.category,
      };
    },
  };
}

export function telemetryDurationMs(
  snap: PoseStageTelemetrySnapshot,
  from: PoseStageName,
  to: PoseStageName
): number {
  const a = snap.events.find((e) => e.stage === from);
  const b = [...snap.events].reverse().find((e) => e.stage === to);
  if (!a || !b) return 0;
  return Math.max(0, b.cumulativeMs - a.cumulativeMs);
}
