"use client";

/**
 * Two stored reps side by side with shared controls. "Line up" puts each clip at its
 * own recorded movement start (or first rep), so the comparison starts at the same
 * point of the movement rather than the same second of video.
 */

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { HudMode } from "@/lib/vision/hud";
import type { StoredVision, StoredVisionInput } from "@/lib/vision/stored";
import { StoredRepVision, type RepVisionFetch } from "./stored-rep-vision";
import type { VantaVisionHandle } from "./vanta-vision-player";

export function alignmentPointMs(v: StoredVision | null): number | null {
  const onset = v?.record?.events.find((e) => e.kind === "movement_onset");
  if (onset) return onset.timestampMs;
  const rep = v?.record?.reps[0];
  return rep ? rep.startMs : null;
}

export function VisionSideBySide({
  before,
  after,
  fetchVision,
  mode,
}: {
  before: { repId: string; label: string; context: Omit<StoredVisionInput, "frames"> };
  after: { repId: string; label: string; context: Omit<StoredVisionInput, "frames"> };
  fetchVision: RepVisionFetch;
  mode: HudMode;
}) {
  const a = useRef<VantaVisionHandle>(null);
  const b = useRef<VantaVisionHandle>(null);
  const [va, setVa] = useState<StoredVision | null>(null);
  const [vb, setVb] = useState<StoredVision | null>(null);
  const [rate, setRate] = useState(1);
  const pa = alignmentPointMs(va);
  const pb = alignmentPointMs(vb);
  return (
    <div className="space-y-3" data-testid="vision-side-by-side">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => (a.current?.play(), b.current?.play())}>
          Play both
        </Button>
        <Button size="sm" variant="ghost" onClick={() => (a.current?.pause(), b.current?.pause())}>
          Pause both
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pa == null || pb == null}
          title={pa == null || pb == null ? "Needs a detected movement start in both clips" : undefined}
          onClick={() => {
            a.current?.pause();
            b.current?.pause();
            if (pa != null) a.current?.seek(pa);
            if (pb != null) b.current?.seek(pb);
          }}
        >
          Line up at movement start
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            const r = rate === 1 ? 0.5 : rate === 0.5 ? 0.25 : 1;
            setRate(r);
            a.current?.setRate(r);
            b.current?.setRate(r);
          }}
        >
          Speed {rate}×
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <p className="label">{before.label}</p>
          <StoredRepVision repCaptureId={before.repId} fetchVision={fetchVision} context={before.context} mode={mode} compact playerRef={a} onVision={setVa} />
        </div>
        <div className="space-y-1">
          <p className="label">{after.label}</p>
          <StoredRepVision repCaptureId={after.repId} fetchVision={fetchVision} context={after.context} mode={mode} compact playerRef={b} onVision={setVb} />
        </div>
      </div>
    </div>
  );
}
