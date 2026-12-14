"use client";

import type { GhostCandidate } from "@/lib/ghost";
import type { StoredAssessment } from "@/lib/reports/build";
import { buildStoredVision } from "@/lib/vision/stored";
import type { RepVisionFetch } from "./stored-rep-vision";

function videoMeta(url: string): Promise<{ w: number; h: number; durationMs: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    v.playsInline = true;
    v.onloadedmetadata = () => {
      resolve({ w: v.videoWidth, h: v.videoHeight, durationMs: v.duration * 1000 });
      v.removeAttribute("src");
      v.load();
    };
    v.onerror = () => reject(new Error("unreadable"));
    v.src = url;
  });
}

/** Rebuilds one of the athlete's own stored attempts on this device. Null when it can't be measured here. */
export async function loadStoredAttempt(fetchVision: RepVisionFetch, c: GhostCandidate, movementLabel: string): Promise<StoredAssessment | null> {
  const r = await fetchVision(c.repId);
  if (!r.ok || !r.poseFrames?.length) return null;
  try {
    const m = await videoMeta(r.signedUrl);
    const v = buildStoredVision(
      { frames: r.poseFrames, cameraAngle: c.cameraAngle, challengeId: c.challengeId, arenaGame: c.arenaGame, movementId: c.movementId },
      { displayWidth: m.w, displayHeight: m.h, durationMs: m.durationMs, sourceFrameRateHz: null },
    );
    return { repId: c.repId, capturedAt: c.capturedAt, movementLabel, record: v.record, score: v.score };
  } catch {
    return null;
  }
}
