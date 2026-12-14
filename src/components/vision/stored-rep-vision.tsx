"use client";

/**
 * Vanta Vision for a stored rep. Loads only after the viewer asks (no signed URL is
 * minted until then), then replays the private video with overlays rebuilt on this
 * device from the pose samples saved beside it.
 */

import { useCallback, useRef, useState } from "react";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";
import { Button } from "@/components/ui/button";
import { hudShowsPose, type HudInput, type HudMode } from "@/lib/vision/hud";
import { anglesForProfile } from "@/lib/vision/readings";
import { buildStoredVision, STORED_PROVENANCE, type StoredVision, type StoredVisionInput } from "@/lib/vision/stored";
import type { CoachAnnotation } from "@/lib/vision/annotations";
import type { SceneGhostInput } from "@/lib/vision/scene";
import { VantaVisionPlayer, type VantaVisionHandle } from "./vanta-vision-player";

export type RepVisionFetch = (repCaptureId: string) => Promise<{ ok: true; signedUrl: string; expiresInSeconds: number; poseFrames: LandmarkFrame[] | null } | { ok: false; reason: string }>;

const REASONS: Record<string, string> = {
  unauthenticated: "Sign in again to open this breakdown.",
  not_found: "This rep couldn't be found.",
  forbidden: "You don't have access to this rep.",
  missing_video: "This rep has no saved video.",
  rate_limited: "Too many requests. Try again in a minute.",
  unsupported: "The breakdown isn't available here.",
};

export function StoredRepVision({
  repCaptureId,
  fetchVision,
  context,
  mode,
  hudExtras,
  noteAuthor,
  compact,
  onTime,
  playerRef,
  onVision,
  ghost,
  onReady,
}: {
  repCaptureId: string;
  fetchVision: RepVisionFetch;
  context: Omit<StoredVisionInput, "frames">;
  mode: HudMode;
  hudExtras?: Omit<HudInput, "mode" | "tMs" | "record" | "score" | "deviations">;
  noteAuthor?: CoachAnnotation["author"];
  compact?: boolean;
  onTime?: (t: number) => void;
  playerRef?: React.Ref<VantaVisionHandle>;
  onVision?: (v: StoredVision) => void;
  /** Vanta Ghost reference drawn over this rep. */
  ghost?: SceneGhostInput | null;
  /** The clip's signed URL once opened, for on-device stills in reports. */
  onReady?: (url: string) => void;
}) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; url: string; frames: LandmarkFrame[] | null }>({ kind: "idle" });
  const [vision, setVision] = useState<StoredVision | null>(null);
  const contextRef = useRef(context);
  contextRef.current = context;

  const open = useCallback(async () => {
    setState({ kind: "loading" });
    const r = await fetchVision(repCaptureId);
    if (!r.ok) return setState({ kind: "error", message: REASONS[r.reason] ?? "The breakdown couldn't load." });
    setState({ kind: "ready", url: r.signedUrl, frames: r.poseFrames });
    onReady?.(r.signedUrl);
  }, [fetchVision, repCaptureId, onReady]);

  const sourceFor = useCallback(
    (video: HTMLVideoElement) => {
      if (state.kind !== "ready" || !state.frames) return null;
      const v = buildStoredVision({ ...contextRef.current, frames: state.frames }, { displayWidth: video.videoWidth, displayHeight: video.videoHeight, durationMs: video.duration * 1000, sourceFrameRateHz: null });
      setVision(v);
      onVision?.(v);
      return v.source;
    },
    [state, onVision]
  );

  if (state.kind !== "ready") {
    return (
      <div className="space-y-2">
        <Button size="sm" variant="secondary" onClick={open} disabled={state.kind === "loading"}>
          {state.kind === "loading" ? "Loading breakdown…" : "Open Vanta Vision breakdown"}
        </Button>
        {state.kind === "error" ? <p className="text-sm text-fg-muted">{state.message}</p> : null}
      </div>
    );
  }
  return (
    <VantaVisionPlayer
      ref={playerRef}
      src={state.url}
      source={sourceFor}
      record={vision?.record ?? null}
      score={vision?.score ?? null}
      mode={mode}
      hudExtras={hudExtras}
      angleIds={hudShowsPose(mode) ? anglesForProfile(vision?.profile ?? null) : []}
      provenance={state.frames ? STORED_PROVENANCE : "No pose samples were saved with this video, so only the video and game readouts are shown."}
      noteAuthor={noteAuthor}
      compact={compact}
      onTime={onTime}
      ghost={ghost}
    />
  );
}
