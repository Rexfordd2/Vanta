"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { EXPORT_PRESETS, type ExportPresetId } from "@/lib/vision/geometry";
import { downloadExport, exportAnnotatedMp4, exportFileName, isAnnotatedExportSupported, shareExport, type ExportRange, type ExportResult } from "@/lib/vision/export";
import type { SceneInput } from "@/lib/vision/scene";

type Phase = { kind: "idle" } | { kind: "rendering"; progress: number } | { kind: "done"; result: ExportResult; name: string } | { kind: "error"; message: string };

/**
 * Renders an annotated MP4 on this device. The file is never uploaded: Save writes it
 * to the device, and Share opens the device's share sheet only when tapped.
 */
export function VisionExportPanel({ src, scene, highlight }: { src: string; scene: SceneInput; highlight: { label: string; range: ExportRange } | null }) {
  const [preset, setPreset] = useState<ExportPresetId>("social_portrait");
  const [useHighlight, setUseHighlight] = useState(false);
  const [slow, setSlow] = useState(false);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [shareNote, setShareNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const supported = typeof window !== "undefined" && isAnnotatedExportSupported();

  useEffect(() => () => abortRef.current?.abort(), []);

  async function render() {
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setShareNote(null);
    setPhase({ kind: "rendering", progress: 0 });
    // A separate muted element, so rendering never moves the player the athlete is watching.
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    video.src = src;
    try {
      await new Promise<void>((resolve, reject) => {
        video.addEventListener("loadeddata", () => resolve(), { once: true });
        video.addEventListener("error", () => reject(new Error("Couldn't load the clip for rendering.")), { once: true });
      });
      const result = await exportAnnotatedMp4({
        video,
        scene,
        preset: EXPORT_PRESETS[preset],
        range: useHighlight && highlight ? highlight.range : null,
        speed: slow ? 0.5 : 1,
        signal: abort.signal,
        onProgress: (p) => setPhase({ kind: "rendering", progress: p }),
      });
      setPhase({ kind: "done", result, name: exportFileName(preset) });
    } catch (e) {
      setPhase(abort.signal.aborted ? { kind: "idle" } : { kind: "error", message: e instanceof Error ? e.message : "Rendering failed." });
    } finally {
      video.removeAttribute("src");
      video.load();
    }
  }

  if (!supported) {
    return <p className="text-sm text-fg-muted">This browser can&apos;t render video files. The latest Chrome or Safari can.</p>;
  }

  return (
    <div className="space-y-3" data-testid="vision-export">
      <p className="label">Download annotated video</p>
      <div className="flex flex-wrap gap-3 text-sm">
        <label className="flex items-center gap-1 text-fg-muted">
          Size
          <select value={preset} onChange={(e) => setPreset(e.target.value as ExportPresetId)} className="rounded border border-edge bg-raised px-1 py-0.5 text-fg">
            {Object.values(EXPORT_PRESETS).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {highlight ? (
          <label className="flex items-center gap-1 text-fg-muted">
            <input type="checkbox" checked={useHighlight} onChange={(e) => setUseHighlight(e.target.checked)} />
            Only {highlight.label}
          </label>
        ) : null}
        <label className="flex items-center gap-1 text-fg-muted">
          <input type="checkbox" checked={slow} onChange={(e) => setSlow(e.target.checked)} />
          Half speed
        </label>
      </div>
      {phase.kind === "rendering" ? (
        <div className="flex items-center gap-3">
          <progress max={1} value={phase.progress} className="flex-1" aria-label="Rendering progress" />
          <Button size="sm" variant="ghost" onClick={() => abortRef.current?.abort()}>
            Cancel
          </Button>
        </div>
      ) : (
        <Button size="sm" onClick={render}>
          Render video
        </Button>
      )}
      {phase.kind === "error" ? <p className="text-sm text-signal-red">{phase.message}</p> : null}
      {phase.kind === "done" ? (
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">
            Ready: {phase.result.width}×{phase.result.height}, {(phase.result.durationMs / 1000).toFixed(2)} s, {(phase.result.blob.size / 1_048_576).toFixed(1)} MB.
            {phase.result.check.presentedTimeFrames < phase.result.check.frames ? " This browser didn't report exact frame times for every frame, so overlay timing may be off by up to one frame." : ""}
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => downloadExport(phase.result.blob, phase.name)}>
              Save to device
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={async () => {
                const r = await shareExport(phase.result.blob, phase.name);
                setShareNote(r === "unsupported" ? "Sharing isn't available in this browser. Save it, then share from your device." : null);
              }}
            >
              Share…
            </Button>
          </div>
          {shareNote ? <p className="text-xs text-fg-subtle">{shareNote}</p> : null}
        </div>
      ) : null}
      <p className="text-xs text-fg-subtle">Rendered on this device and never uploaded. Exports have no sound.</p>
    </div>
  );
}
