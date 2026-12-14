"use client";

/**
 * A camera game's own result (Vanta V2, behind the V2 flag): the result its rules decide
 * on, the measurements those rules care about, whether it could settle a close contest,
 * and the proof (the annotated video, Vanta Ghost and the report). Computed on this
 * device from the saved pose samples and the clip's own sound; nothing is stored.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { VantaGhostStudio, type GhostCandidatesFetch } from "@/components/vision/vanta-ghost-studio";
import type { RepVisionFetch } from "@/components/vision/stored-rep-vision";
import type { VantaVisionHandle } from "@/components/vision/vanta-vision-player";
import type { VisionReportContext } from "@/components/reports/vision-report-panel";
import { beatsFromVideoUrl, type VideoBeatsResult } from "@/lib/audio/video-beats";
import { evaluateGameResult, gameResultDefinition, resolveGameResultKey, type GameResultValue, type GameResultView } from "@/lib/game-results";
import type { GhostSubject } from "@/lib/ghost/references";
import { hudModeFor } from "@/lib/vision/hud";
import type { StoredVision } from "@/lib/vision/stored";

export interface GameResultPanelProps {
  repCaptureId: string;
  /** Which game this attempt was: the Arcade challenge id, or the Arena game and option. */
  game: { challengeId?: string | null; gameModeId?: string | null; arenaGame?: string | null; arenaOption?: string | null; objective?: string | null };
  /** The game's beat, when it has one. Beat times are read from the clip's own sound at this tempo. */
  targetBpm?: number | null;
  fetchVision: RepVisionFetch;
  listCandidates: GhostCandidatesFetch;
  report?: VisionReportContext;
  /** Injected in tests; reads the beat from the clip's sound by default. */
  readBeats?: (url: string, targetBpm: number) => Promise<VideoBeatsResult>;
}

const STATUS_TEXT: Record<GameResultValue["status"], string> = {
  measured: "",
  unavailable: "Not measured",
  withheld: "Withheld",
  review: "Waiting for coach review",
};

function ValueLine({ v }: { v: GameResultValue }) {
  return (
    <li className="flex items-baseline justify-between gap-3 py-1 text-sm" data-testid="game-result-metric">
      <span className="text-fg-muted">{v.label}</span>
      <span className="text-right">
        {v.status === "measured" || v.status === "review" ? (
          <span className="font-medium">
            {v.estimate ? "about " : ""}
            {v.display}
            {v.plusMinus ? <span className="text-fg-muted"> ±{v.plusMinus}</span> : null}
          </span>
        ) : (
          <span className="text-fg-muted">{STATUS_TEXT[v.status]}</span>
        )}
        {v.reason ? <span className="block text-xs text-fg-muted">{v.reason}</span> : null}
      </span>
    </li>
  );
}

export function GameResultCard({ view, onSeek, beatsNote }: { view: GameResultView; onSeek?: (tMs: number) => void; beatsNote?: string | null }) {
  const h = view.headline;
  const shown = h.status === "measured" || h.status === "review";
  return (
    <section aria-label={`${view.game} result`} className="space-y-3 rounded-md border border-edge/60 p-3" data-testid="game-result-card">
      <div className="space-y-1">
        <p className="label">{view.game}</p>
        <p className="text-xs text-fg-muted">{view.rules}</p>
      </div>

      <div data-testid="game-result-headline">
        <p className="text-xs text-fg-muted">{h.label}</p>
        {shown ? (
          <p className="text-2xl font-semibold">
            {h.estimate ? "about " : ""}
            {h.display}
            {h.plusMinus ? <span className="text-base font-normal text-fg-muted"> ±{h.plusMinus}</span> : null}
          </p>
        ) : (
          <p className="text-lg font-semibold text-fg-muted">No result</p>
        )}
        {h.reason ? <p className="text-xs text-fg-muted">{h.reason}</p> : null}
        {view.tier ? (
          <p className="mt-1 text-sm" data-testid="game-result-tier">
            Band: <span className="font-medium">{view.tier.label}</span>
            <span className="block text-xs text-fg-muted">{view.tier.basis}</span>
          </p>
        ) : null}
      </div>

      <div className="rounded-md bg-depth/40 p-2 text-xs" data-testid="game-result-settle" data-level={view.settle.level}>
        <p className="font-medium">{view.settle.label}</p>
        {view.settle.reasons.length ? (
          <ul className="mt-1 list-disc pl-4 text-fg-muted">
            {view.settle.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        ) : null}
      </div>

      {view.metrics.length ? (
        <ul className="divide-y divide-edge/40" aria-label="This game's measurements">
          {view.metrics.map((m) => (
            <ValueLine key={m.label} v={m} />
          ))}
        </ul>
      ) : null}

      {view.moments.length && onSeek ? (
        <div className="space-y-1" data-testid="game-result-moments">
          <p className="text-xs text-fg-muted">Watch the deciding moments</p>
          <div className="flex flex-wrap gap-1">
            {view.moments.map((mo) => (
              <Button key={mo.tMs} size="sm" variant="secondary" onClick={() => onSeek(mo.tMs)}>
                {mo.label} · {(mo.tMs / 1000).toFixed(2)} s
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      <details className="text-xs text-fg-muted">
        <summary className="cursor-pointer">Fair-attempt checks and reference data</summary>
        <ul className="mt-2 space-y-1" data-testid="game-result-checks">
          {view.capture.checks.map((c) => (
            <li key={c.label}>
              {c.ok === true ? "✓" : c.ok === false ? "✗" : "?"} {c.label}: {c.detail}
            </li>
          ))}
        </ul>
        {beatsNote ? <p className="mt-1">{beatsNote}</p> : null}
        <p className="mt-2">Setup this game asks for:</p>
        <ul className="list-disc pl-4">
          {view.capture.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
        <p className="mt-2">
          Measured with {view.reference.measurementProfile} {view.reference.measurementVersion}
          {view.reference.scoringProfile ? `, scored with ${view.reference.scoringProfile} (${view.reference.scoringVersion})` : ""}, rules {view.reference.rulesVersion}, {Math.round(view.reference.sampleRateHz)} fps, {view.reference.view} view
          {view.reference.confidence ? `, confidence ${view.reference.confidence.level}` : ""}.
        </p>
        {view.reference.beats ? <p>Beat: {view.reference.beats}</p> : null}
        {view.notes.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </details>
    </section>
  );
}

export function GameResultPanel({ repCaptureId, game, targetBpm, fetchVision, listCandidates, report, readBeats = beatsFromVideoUrl }: GameResultPanelProps) {
  const key = resolveGameResultKey(game);
  const def = key ? gameResultDefinition(key) : null;
  const wantsBeats = Boolean(def && (def.capture.needsBeats || [def.headline, ...def.metrics].some((s) => s.settle === "rhythm")));
  const playerRef = useRef<VantaVisionHandle>(null);
  const [subject, setSubject] = useState<GhostSubject | null>(null);
  const [beats, setBeats] = useState<{ timestampsMs: number[]; source: string } | null>(null);
  const [beatsNote, setBeatsNote] = useState<string | null>(null);
  const [vision, setVision] = useState<StoredVision | null>(null);

  const fetchWithContext = useCallback<RepVisionFetch>(
    async (id) => {
      const [r, c] = await Promise.all([fetchVision(id), listCandidates(id)]);
      if (c.ok) setSubject(c.list.subject);
      if (!r.ok) return r;
      if (wantsBeats) {
        if (targetBpm && targetBpm > 0) {
          const b = await readBeats(r.signedUrl, targetBpm);
          if (b.ok) {
            setBeats({ timestampsMs: [...b.grid.timestampsMs], source: b.source });
            setBeatsNote(null);
          } else {
            setBeats(null);
            setBeatsNote(b.detail);
          }
        } else setBeatsNote("No tempo was set for this attempt, so the beat can't be checked.");
      }
      return r;
    },
    [fetchVision, listCandidates, wantsBeats, targetBpm, readBeats]
  );

  const context = useMemo(
    () => ({
      cameraAngle: subject?.cameraAngle ?? null,
      challengeId: game.challengeId ?? subject?.challengeId ?? null,
      arenaGame: game.arenaGame ?? subject?.arenaGame ?? null,
      arenaOption: game.arenaOption ?? null,
      movementId: subject?.movementId ?? null,
      ...(beats ? { beats: { timestampsMs: beats.timestampsMs, clock: "video" as const, source: beats.source } } : {}),
      ...(def?.capture.needsBeats ? { rhythm: true } : {}),
    }),
    [subject, game.challengeId, game.arenaGame, game.arenaOption, beats, def]
  );

  const view = useMemo(
    () => (def && vision ? evaluateGameResult({ definition: def, record: vision.record, score: vision.score, beatsSource: beats?.source ?? null }) : null),
    [def, vision, beats]
  );
  const seek = useCallback((tMs: number) => {
    playerRef.current?.pause();
    playerRef.current?.seek(tMs);
  }, []);

  if (!def) return null;
  return (
    <section aria-label="This game's result" className="space-y-3" data-testid="game-result-panel">
      {view ? (
        <GameResultCard view={view} onSeek={seek} beatsNote={beatsNote} />
      ) : (
        <div className="space-y-1 rounded-md border border-edge/60 p-3 text-sm">
          <p className="label">{def.game}</p>
          <p className="text-fg-muted">Open the breakdown to see this game&apos;s result, measured from your video.</p>
        </div>
      )}
      <p className="text-xs text-fg-muted" data-testid="game-result-ranking-note">
        Rankings and personal bests still use the current score. This result is shown for checking and isn&apos;t saved.
      </p>
      <VantaGhostStudio
        key={`game-vision-${repCaptureId}`}
        repCaptureId={repCaptureId}
        fetchVision={fetchWithContext}
        listCandidates={listCandidates}
        context={context}
        mode={hudModeFor({ gameModeId: game.gameModeId ?? null, arenaGame: game.arenaGame ?? null })}
        hudExtras={beats ? { beats: beats.timestampsMs } : undefined}
        noteAuthor="athlete"
        viewer="athlete"
        report={report}
        playerRef={playerRef}
        onVision={setVision}
        tempoBpm={targetBpm ?? null}
      />
    </section>
  );
}
