"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MetricRow } from "@/components/ui/metric-row";
import { EmptyState } from "@/components/ui/empty-state";
import { FLAGS } from "@/config/feature-flags";
import {
  buildBeatGrid,
  sanitizeMetronomeBpm,
  sanitizeBeatsPerRep,
  sanitizeSubdivision,
  sanitizeMovementPhase,
  type MetronomeSubdivision,
  type MetronomeMovementPhase,
  type BeatGrid,
} from "@/lib/game/metronome";
import { computeRhythmScore } from "@/lib/game/rhythm-scoring";
import {
  submitChallengeAttemptAction,
  listPersonalChallengeAttemptsAction,
  listPersonalChallengeLeaderboardAction,
  listMusicBankTracksAction,
  type ChallengeAttemptDto,
  type PersonalLeaderboardEntryDto,
  type MusicBankTrackDto,
} from "@/app/app/actions";

// ─── Constants ────────────────────────────────────────────────────────────────

const BPM_MIN = 20;
const BPM_MAX = 240;
const DEFAULT_BPM = 60;
const METRONOME_SLUG = "metronome-free";
const METRONOME_NAME = "Metronome";
const METRONOME_EXERCISE_TYPE = "custom_other";
const AUDIO_CLICK_DURATION_S = 0.04;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatMs(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

function formatTempoDescription(bpm: number): string {
  if (bpm < 40) return "Largo";
  if (bpm < 60) return "Larghetto";
  if (bpm < 66) return "Adagio";
  if (bpm < 76) return "Andante";
  if (bpm < 108) return "Moderato";
  if (bpm < 120) return "Allegretto";
  if (bpm < 156) return "Allegro";
  if (bpm < 176) return "Vivace";
  if (bpm < 200) return "Presto";
  return "Prestissimo";
}

// ─── Audio click via Web Audio API ───────────────────────────────────────────

function createAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    return new (window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)();
  } catch {
    return null;
  }
}

function scheduleClick(ctx: AudioContext, timeS: number, isAccent: boolean) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.frequency.value = isAccent ? 880 : 440;
  gain.gain.setValueAtTime(0.5, timeS);
  gain.gain.exponentialRampToValueAtTime(0.001, timeS + AUDIO_CLICK_DURATION_S);

  osc.start(timeS);
  osc.stop(timeS + AUDIO_CLICK_DURATION_S);
}

// ─── Types ───────────────────────────────────────────────────────────────────

type MetronomeStatus = "idle" | "running" | "paused";

interface RepTimestamp {
  capturedAt: number;
}

// ─── Component ───────────────────────────────────────────────────────────────

export function MetronomeModeScreen() {
  // Settings
  const [bpmInput, setBpmInput] = useState(String(DEFAULT_BPM));
  const [bpm, setBpm] = useState(DEFAULT_BPM);
  const [subdivision, setSubdivision] = useState<MetronomeSubdivision>("1/1");
  const [beatsPerRep, setBeatsPerRep] = useState(1);
  const [movementPhase, setMovementPhase] =
    useState<MetronomeMovementPhase>("full_rep");

  // Playback state
  const [status, setStatus] = useState<MetronomeStatus>("idle");
  const [beatCount, setBeatCount] = useState(0);
  const [isPulsing, setIsPulsing] = useState(false);

  // Rep tracking
  const [repTimestamps, setRepTimestamps] = useState<RepTimestamp[]>([]);

  // Score / save state
  const [scoredResult, setScoredResult] = useState<ReturnType<
    typeof computeRhythmScore
  > | null>(null);
  const [scorePending, setScorePending] = useState(false);
  const [savePending, setSavePending] = useState(false);
  const [scoreError, setScoreError] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);

  // Leaderboard
  const [attempts, setAttempts] = useState<ChallengeAttemptDto[]>([]);
  const [leaderboard, setLeaderboard] = useState<PersonalLeaderboardEntryDto[]>(
    []
  );

  const [musicBankTracks, setMusicBankTracks] = useState<MusicBankTrackDto[]>(
    []
  );
  const [selectedMusicTrackId, setSelectedMusicTrackId] = useState<string | null>(
    null
  );

  // Refs (stable across renders)
  const audioCtxRef = useRef<AudioContext | null>(null);
  const schedulerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextBeatTimeRef = useRef<number>(0);
  const beatCountRef = useRef(0);
  const statusRef = useRef<MetronomeStatus>("idle");
  const gridRef = useRef<BeatGrid | null>(null);

  // ── Derived ───────────────────────────────────────────────────────────────

  const safeBpm = sanitizeMetronomeBpm(bpm);
  const safeBeatsPerRep = sanitizeBeatsPerRep(beatsPerRep);
  const grid = buildBeatGrid({
    bpm: safeBpm,
    subdivision,
    beatsPerRep: safeBeatsPerRep,
    movementPhase,
  });

  const isRunning = status === "running";
  const hasScore = scoredResult != null;

  // ── Load leaderboard for metronome attempts on mount ─────────────────────

  useEffect(() => {
    if (FLAGS.demoMode || !FLAGS.gameMode) return;

    let cancelled = false;
    Promise.all([
      listPersonalChallengeAttemptsAction(120),
      listPersonalChallengeLeaderboardAction(),
    ])
      .then(([attemptRows, leaderboardRows]) => {
        if (!cancelled) {
          setAttempts(attemptRows.filter((a) => a.challengeSlug === METRONOME_SLUG));
          setLeaderboard(
            leaderboardRows.filter((e) => e.challengeSlug === METRONOME_SLUG)
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAttempts([]);
          setLeaderboard([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (FLAGS.demoMode || !FLAGS.gameMode) return;

    let cancelled = false;
    listMusicBankTracksAction()
      .then((rows) => {
        if (!cancelled) setMusicBankTracks(rows);
      })
      .catch(() => {
        if (!cancelled) setMusicBankTracks([]);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // ── Scheduler ─────────────────────────────────────────────────────────────

  const schedule = useCallback(() => {
    const ctx = audioCtxRef.current;
    if (!ctx || !gridRef.current) return;

    const scheduleAheadS = 0.1;
    const currentTime = ctx.currentTime;

    while (nextBeatTimeRef.current < currentTime + scheduleAheadS) {
      const localBeatCount = beatCountRef.current;
      const isAccent = localBeatCount % gridRef.current.beatsPerRep === 0;
      scheduleClick(ctx, nextBeatTimeRef.current, isAccent);

      const beatTime = nextBeatTimeRef.current;
      const delayMs = (beatTime - ctx.currentTime) * 1000;
      const clampedDelay = Math.max(0, delayMs);
      setTimeout(() => {
        if (statusRef.current === "running") {
          setBeatCount((prev) => prev + 1);
          setIsPulsing(true);
          setTimeout(() => setIsPulsing(false), 80);
        }
      }, clampedDelay);

      beatCountRef.current += 1;
      nextBeatTimeRef.current += gridRef.current.subdivisionIntervalMs / 1000;
    }

    schedulerTimerRef.current = setTimeout(schedule, 25);
  }, []);

  const stopScheduler = useCallback(() => {
    if (schedulerTimerRef.current !== null) {
      clearTimeout(schedulerTimerRef.current);
      schedulerTimerRef.current = null;
    }
  }, []);

  const start = useCallback(() => {
    let ctx = audioCtxRef.current;
    if (!ctx) {
      ctx = createAudioContext();
      audioCtxRef.current = ctx;
    }
    if (!ctx) return;

    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    gridRef.current = grid;
    beatCountRef.current = 0;
    nextBeatTimeRef.current = ctx.currentTime + 0.05;
    statusRef.current = "running";
    setStatus("running");
    setBeatCount(0);
    schedule();
  }, [grid, schedule]);

  const pause = useCallback(() => {
    statusRef.current = "paused";
    setStatus("paused");
    stopScheduler();
  }, [stopScheduler]);

  const reset = useCallback(() => {
    statusRef.current = "idle";
    setStatus("idle");
    stopScheduler();
    setBeatCount(0);
    setIsPulsing(false);
    setRepTimestamps([]);
    setScoredResult(null);
    setScoreError(null);
    setSaveNote(null);
  }, [stopScheduler]);

  // Update the ref used by the scheduler when grid changes without restart
  useEffect(() => {
    if (status === "running") {
      gridRef.current = grid;
    }
  }, [grid, status]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      stopScheduler();
      audioCtxRef.current?.close().catch(() => undefined);
    };
  }, [stopScheduler]);

  // ── BPM input handlers ────────────────────────────────────────────────────

  function handleSliderChange(e: React.ChangeEvent<HTMLInputElement>) {
    const v = Number(e.target.value);
    setBpm(v);
    setBpmInput(String(v));
  }

  function handleBpmInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    setBpmInput(e.target.value);
  }

  function handleBpmInputCommit() {
    const parsed = Number(bpmInput);
    const safe = sanitizeMetronomeBpm(Number.isNaN(parsed) ? 0 : parsed);
    setBpm(safe);
    setBpmInput(String(safe));
  }

  function handleBpmInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") handleBpmInputCommit();
  }

  function applyMusicBankTrack(track: MusicBankTrackDto | null) {
    setSelectedMusicTrackId(track?.id ?? null);
    if (track?.bpm != null) {
      const safe = sanitizeMetronomeBpm(track.bpm);
      setBpm(safe);
      setBpmInput(String(safe));
    }
  }

  // ── Rep marking ───────────────────────────────────────────────────────────

  function markRep() {
    setRepTimestamps((prev) => [...prev, { capturedAt: Date.now() }]);
  }

  // ── Score attempt ─────────────────────────────────────────────────────────

  async function handleScoreAttempt() {
    setScoreError(null);
    setSaveNote(null);

    if (repTimestamps.length < 2) {
      setScoreError(
        "Mark at least two reps first so timing can be evaluated."
      );
      return;
    }

    setScorePending(true);
    try {
      const timestamps = repTimestamps.map((r) => r.capturedAt);
      const result = computeRhythmScore({
        targetBpm: safeBpm,
        repTimestampsMs: timestamps,
        source: "heuristic",
        confidence: 0.6,
      });
      setScoredResult(result);
    } catch {
      setScoreError("Could not score this attempt right now.");
    } finally {
      setScorePending(false);
    }
  }

  // ── Save attempt ──────────────────────────────────────────────────────────

  async function handleSaveAttempt() {
    if (!scoredResult) return;
    if (FLAGS.demoMode) {
      setScoreError("Demo mode can score metronome attempts, but does not persist them.");
      return;
    }
    if (scoredResult.justLiftScore == null) {
      setScoreError(
        "Save unavailable: timing data is unavailable, so metronome score is intentionally hidden."
      );
      return;
    }

    setSavePending(true);
    setScoreError(null);
    setSaveNote(null);

    try {
      const selectedTrack =
        selectedMusicTrackId != null
          ? musicBankTracks.find((t) => t.id === selectedMusicTrackId)
          : undefined;
      const musicBankTrackPayload = selectedTrack
        ? { id: selectedTrack.id, slug: selectedTrack.slug, title: selectedTrack.title }
        : undefined;

      const saved = await submitChallengeAttemptAction({
        repAnalysisId: null,
        challengeSlug: METRONOME_SLUG,
        challengeName: METRONOME_NAME,
        exerciseType: METRONOME_EXERCISE_TYPE,
        targetBpm: safeBpm,
        rhythmScore: scoredResult.justLiftScore,
        tempoAccuracy: scoredResult.tempoAccuracy,
        movementScore: null,
        velocityAvgMps: null,
        fatigueDropPercent: null,
        source: scoredResult.source,
        confidence: scoredResult.confidence,
        rawOutput: {
          rhythm: scoredResult,
          metronomeSettings: {
            bpm: safeBpm,
            subdivision,
            beatsPerRep: safeBeatsPerRep,
            movementPhase,
          },
          repTimestampsMs: repTimestamps.map((r) => r.capturedAt),
          scoreModel: "Metronome: tempo accuracy from rep timing vs target BPM.",
          ...(musicBankTrackPayload
            ? { musicBankTrack: musicBankTrackPayload }
            : {}),
        },
      });

      if (!saved.ok) {
        setScoreError(saved.error);
        return;
      }

      const [attemptRows, leaderboardRows] = await Promise.all([
        listPersonalChallengeAttemptsAction(120),
        listPersonalChallengeLeaderboardAction(),
      ]);
      setAttempts(attemptRows.filter((a) => a.challengeSlug === METRONOME_SLUG));
      setLeaderboard(
        leaderboardRows.filter((e) => e.challengeSlug === METRONOME_SLUG)
      );
      setSaveNote("Attempt saved. Replay what happened. Fix one thing. Run it back.");
    } catch {
      setScoreError("Save failed. Keep this score on screen and try again.");
    } finally {
      setSavePending(false);
    }
  }

  // ── Early return guard ────────────────────────────────────────────────────

  if (!FLAGS.gameMode) {
    return (
      <>
        <AthleteHeader
          title="Metronome"
          back={{ href: "/app/trials", label: "Just Lift" }}
        />
        <main className="flex-1 px-4 py-8">
          <EmptyState
            title="Just Lift is off."
            description="Metronome mode requires game mode. Core analyzer flows remain active."
            action={{ label: "Back to home", href: "/app" }}
          />
        </main>
      </>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const prevBest =
    leaderboard.find((e) => e.challengeSlug === METRONOME_SLUG)?.bestRhythmScore ??
    null;

  const saveDisabledReason = FLAGS.demoMode
    ? "Save is disabled in demo mode."
    : !scoredResult
      ? "Score the attempt first."
      : scoredResult.justLiftScore == null
        ? "No timing data yet. Mark at least two reps and score the attempt."
        : null;

  return (
    <>
      <AthleteHeader
        title="Metronome"
        back={{ href: "/app/trials", label: "Just Lift" }}
      />
      <main className="flex-1 px-4 py-5 flex flex-col gap-5">
        {/* Header card */}
        <Card accent="blue" flush>
          <div className="p-4">
            <p className="text-vanta-white text-xl font-semibold">
              Adjustable Metronome
            </p>
            <p className="text-vanta-smoke text-sm mt-1">
              Set your BPM, start the beat, mark reps, score the attempt.
            </p>
            <p className="text-vanta-ash text-xs mt-1">
              Move with control. Match the beat. Fix one thing. Run it back.
            </p>
          </div>
        </Card>

        {/* BPM controls */}
        <section>
          <p className="label mb-3">BPM</p>
          <Card flush>
            <div className="p-4 flex flex-col gap-4">
              {/* Visual pulse indicator */}
              <div className="flex items-center gap-4">
                <div
                  aria-hidden
                  className={`w-6 h-6 rounded-full transition-all duration-75 ${
                    isPulsing && isRunning
                      ? "bg-signal-red scale-125"
                      : "bg-vanta-steel"
                  }`}
                />
                <div>
                  <p className="text-vanta-white text-3xl font-mono font-bold leading-none">
                    {safeBpm}
                  </p>
                  <p className="text-vanta-smoke text-xs font-mono mt-0.5">
                    {formatTempoDescription(safeBpm)} · beat {grid.beatIntervalMs >= 1000
                      ? formatMs(grid.beatIntervalMs)
                      : `${Math.round(grid.beatIntervalMs)} ms`}
                  </p>
                </div>
                {isRunning && (
                  <p
                    className="ml-auto text-vanta-smoke text-xs font-mono tabular-nums"
                    aria-live="polite"
                    aria-label="Beat count"
                  >
                    beat {beatCount + 1}
                  </p>
                )}
              </div>

              {/* Slider */}
              <input
                type="range"
                min={BPM_MIN}
                max={BPM_MAX}
                step={1}
                value={bpm}
                onChange={handleSliderChange}
                disabled={isRunning}
                className="w-full accent-signal-red disabled:opacity-40"
                aria-label="BPM slider"
              />
              <div className="flex items-center gap-2">
                <label
                  className="text-vanta-smoke text-xs font-mono uppercase tracking-widest whitespace-nowrap"
                  htmlFor="metronome-bpm-input"
                >
                  Manual BPM
                </label>
                <input
                  id="metronome-bpm-input"
                  type="number"
                  min={BPM_MIN}
                  max={BPM_MAX}
                  value={bpmInput}
                  onChange={handleBpmInputChange}
                  onBlur={handleBpmInputCommit}
                  onKeyDown={handleBpmInputKeyDown}
                  disabled={isRunning}
                  className="w-24 px-2 py-1 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm font-mono disabled:opacity-40"
                />
              </div>
            </div>
          </Card>
        </section>

        {!FLAGS.demoMode && musicBankTracks.length > 0 && (
          <section>
            <p className="label mb-3">Music bank</p>
            <Card flush>
              <div className="p-4 flex flex-col gap-2">
                <p className="text-vanta-smoke text-xs">
                  Pick a track to suggest BPM. You can still adjust BPM manually.
                </p>
                <div className="flex flex-col gap-2">
                  <Button
                    variant={selectedMusicTrackId === null ? "primary" : "secondary"}
                    size="sm"
                    fullWidth
                    onClick={() => applyMusicBankTrack(null)}
                    disabled={isRunning}
                  >
                    No bank track
                  </Button>
                  {musicBankTracks.map((track) => (
                    <Button
                      key={track.id}
                      variant={
                        selectedMusicTrackId === track.id ? "primary" : "secondary"
                      }
                      size="sm"
                      fullWidth
                      onClick={() => applyMusicBankTrack(track)}
                      disabled={isRunning}
                    >
                      <span className="flex w-full justify-between gap-2 text-left">
                        <span className="truncate">{track.title}</span>
                        {track.bpm != null && (
                          <span className="font-mono shrink-0 tabular-nums">
                            {track.bpm} BPM
                          </span>
                        )}
                      </span>
                    </Button>
                  ))}
                </div>
              </div>
            </Card>
          </section>
        )}

        {/* Playback controls */}
        <section>
          <p className="label mb-3">Playback</p>
          <Card flush>
            <div className="p-4 flex flex-col gap-3">
              <div className="grid grid-cols-3 gap-2">
                <Button
                  variant="primary"
                  fullWidth
                  onClick={start}
                  disabled={isRunning}
                >
                  Start
                </Button>
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={pause}
                  disabled={!isRunning}
                >
                  Pause
                </Button>
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={reset}
                >
                  Reset
                </Button>
              </div>
              {isRunning && (
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={markRep}
                >
                  Mark rep ({repTimestamps.length} marked)
                </Button>
              )}
              {!isRunning && repTimestamps.length > 0 && (
                <p className="text-vanta-smoke text-xs">
                  {repTimestamps.length} rep{repTimestamps.length !== 1 ? "s" : ""} marked. Score the attempt below.
                </p>
              )}
            </div>
          </Card>
        </section>

        {/* Movement settings */}
        <section>
          <p className="label mb-3">Movement settings</p>
          <Card flush>
            <div className="p-4 flex flex-col gap-4">
              {/* Subdivision */}
              <div>
                <p className="text-vanta-smoke text-xs font-mono uppercase tracking-widest mb-2">
                  Subdivision
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {(["1/1", "1/2", "1/4"] as MetronomeSubdivision[]).map(
                    (sub) => (
                      <Button
                        key={sub}
                        variant={subdivision === sub ? "primary" : "secondary"}
                        size="sm"
                        fullWidth
                        onClick={() => setSubdivision(sanitizeSubdivision(sub))}
                        disabled={isRunning}
                      >
                        {sub}
                      </Button>
                    )
                  )}
                </div>
              </div>

              {/* Beats per rep */}
              <div>
                <label
                  htmlFor="beats-per-rep"
                  className="text-vanta-smoke text-xs font-mono uppercase tracking-widest"
                >
                  Beats per rep
                </label>
                <input
                  id="beats-per-rep"
                  type="number"
                  min={1}
                  max={16}
                  value={beatsPerRep}
                  onChange={(e) =>
                    setBeatsPerRep(
                      sanitizeBeatsPerRep(Number(e.target.value))
                    )
                  }
                  disabled={isRunning}
                  className="mt-1 w-20 px-2 py-1 bg-vanta-charcoal border border-vanta-steel rounded-sm text-vanta-white text-sm font-mono disabled:opacity-40"
                />
              </div>

              {/* Movement phase */}
              <div>
                <p className="text-vanta-smoke text-xs font-mono uppercase tracking-widest mb-2">
                  Movement phase
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ["full_rep", "Full Rep"],
                      ["eccentric", "Eccentric"],
                      ["concentric", "Concentric"],
                      ["isometric", "Isometric"],
                    ] as [MetronomeMovementPhase, string][]
                  ).map(([val, label]) => (
                    <Button
                      key={val}
                      variant={movementPhase === val ? "primary" : "secondary"}
                      size="sm"
                      fullWidth
                      onClick={() =>
                        setMovementPhase(sanitizeMovementPhase(val))
                      }
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              {/* Beat grid metrics */}
              <MetricRow
                label="Target rep duration"
                value={formatMs(grid.targetRepDurationMs)}
                sublabel={`${safeBeatsPerRep} beat${safeBeatsPerRep !== 1 ? "s" : ""} @ ${safeBpm} BPM · subdivision ${subdivision}`}
              />
            </div>
          </Card>
        </section>

        {/* Score + save */}
        <section>
          <p className="label mb-3">Score attempt</p>
          <Card flush>
            <div className="p-4 flex flex-col gap-3">
              <p className="text-vanta-ash text-xs">
                Start the metronome, mark each rep as you complete it, then
                pause and score to see how well you matched the beat.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Button
                  variant="primary"
                  fullWidth
                  onClick={() => void handleScoreAttempt()}
                  disabled={scorePending || repTimestamps.length < 2}
                >
                  {scorePending ? "Scoring..." : "Score attempt"}
                </Button>
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => void handleSaveAttempt()}
                  disabled={
                    !scoredResult ||
                    savePending ||
                    FLAGS.demoMode ||
                    scoredResult.justLiftScore == null
                  }
                >
                  {savePending ? "Saving..." : "Save attempt"}
                </Button>
              </div>
              {saveDisabledReason && !scoreError && (
                <p className="text-vanta-ash text-xs">{saveDisabledReason}</p>
              )}
              {scoreError && (
                <p className="text-signal-amber text-xs" role="alert">
                  {scoreError}
                </p>
              )}
              {saveNote && (
                <p className="text-signal-green text-xs">{saveNote}</p>
              )}
            </div>
          </Card>
        </section>

        {/* Result panel */}
        {hasScore && (
          <section>
            <p className="label mb-3">Result</p>
            <Card flush>
              <div className="p-4">
                <MetricRow
                  label="Just Lift score"
                  value={scoredResult.justLiftScore ?? "—"}
                />
                <MetricRow
                  label="Rhythm score"
                  value={scoredResult.rhythmScore ?? "—"}
                />
                <MetricRow
                  label="Tempo accuracy"
                  value={scoredResult.tempoAccuracy ?? "—"}
                />
                <MetricRow
                  label="Reps evaluated"
                  value={scoredResult.detectedRepCount}
                />
                <MetricRow
                  label="Timing miss"
                  value={
                    scoredResult.timingMissMs != null
                      ? `${scoredResult.timingMissMs.toFixed(1)} ms`
                      : "—"
                  }
                />
                <MetricRow label="Target BPM" value={scoredResult.targetBpm} />
                <MetricRow
                  label="Avg rep duration"
                  value={
                    scoredResult.avgRepDurationMs != null
                      ? formatMs(scoredResult.avgRepDurationMs)
                      : "—"
                  }
                />
                {scoredResult.warning && (
                  <p className="text-vanta-ash text-xs mt-2">
                    {scoredResult.warning}
                  </p>
                )}
              </div>
            </Card>
          </section>
        )}

        {/* Beat this next */}
        {hasScore && (
          <section>
            <p className="label mb-3">Beat this next</p>
            <Card flush>
              <div className="p-4">
                <MetricRow label="Previous best" value={prevBest ?? "—"} />
                <MetricRow
                  label="Current score"
                  value={scoredResult.justLiftScore ?? "—"}
                />
                {prevBest != null && scoredResult.justLiftScore != null && (
                  <MetricRow
                    label="Delta"
                    value={(() => {
                      const d = Number(
                        (scoredResult.justLiftScore - prevBest).toFixed(1)
                      );
                      return `${d >= 0 ? "+" : ""}${d}`;
                    })()}
                  />
                )}
                <MetricRow
                  label="Suggested target"
                  value={
                    scoredResult.justLiftScore != null
                      ? `${Math.min(99, Math.max(40, Math.round(scoredResult.justLiftScore + 2)))}`
                      : "Score an attempt first."
                  }
                />
              </div>
            </Card>
          </section>
        )}

        {/* Personal attempts */}
        {!FLAGS.demoMode && attempts.length > 0 && (
          <section>
            <p className="label mb-3">Your metronome attempts</p>
            <Card flush>
              <div className="p-4 flex flex-col gap-2">
                {attempts.slice(0, 10).map((attempt) => (
                  <div
                    key={attempt.id}
                    className="flex items-center justify-between text-sm"
                  >
                    <span className="text-vanta-smoke font-mono">
                      {new Date(attempt.createdAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })}{" "}
                      · {attempt.targetBpm} BPM
                    </span>
                    <span className="text-vanta-white font-mono font-bold">
                      {attempt.rhythmScore ?? "—"}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </section>
        )}
      </main>
    </>
  );
}
