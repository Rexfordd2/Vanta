"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Button, focusRingClass, linkButtonClasses } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { extractClientPoseFromVideoFile } from "@/lib/capture/extract-client-pose-frames";
import { REP_ANALYSIS_LOOP_TIMEOUT_MS, REP_ANALYSIS_SAMPLE_HZ } from "@/lib/capture/pose-stage-budgets";
import {
  FREESTYLE,
  MEASURE_LABELS,
  getIdea,
  ideaSports,
  ideasForSport,
  surpriseIdea,
  type MovementIdea,
  type MovementKind,
} from "@/lib/movement-lab/challenges";
import { EXERCISE_IDEA_PREFIX, allExercises, exerciseIdea } from "@/lib/exercise-library/catalog";
import { gradeMovement, type MovementGradeResult } from "@/lib/movement-lab/general-grader";
import { loadRecords, recordTake, type LabRecords, type TakeReward } from "@/lib/movement-lab/rewards";
import { poseAt, skeletonLines } from "@/lib/rep-analysis/pose-skeleton";
import { cameraLabel } from "@/components/rep-analysis/rep-analysis-panel";
import type { LandmarkFrame } from "@/modules/analysis-adapters/types";

const KIND_LABEL: Record<MovementKind, string> = {
  reps: "Reps",
  hold: "Hold",
  power: "Power",
  range: "Range",
  flow: "Flow",
};

const LINE_CLASS = { left: "stroke-vanta-cyan", right: "stroke-vanta-lime", centre: "stroke-white/85" } as const;

function pill(active: boolean) {
  return cn(
    focusRingClass,
    "min-h-[2.5rem] rounded-sm border px-3 py-2 text-xs font-mono uppercase tracking-[0.12em]",
    active ? "border-signal-red bg-signal-red/10 text-fg" : "border-edge bg-depth text-fg-subtle"
  );
}

function measureList(idea: MovementIdea): string {
  return Object.entries(idea.weights)
    .filter(([, w]) => (w ?? 0) > 0)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .map(([id]) => MEASURE_LABELS[id as keyof typeof MEASURE_LABELS])
    .join(", ");
}

type Stage =
  | { kind: "browse" }
  | { kind: "idea"; idea: MovementIdea }
  | { kind: "reading"; idea: MovementIdea }
  | { kind: "failed"; idea: MovementIdea; message: string }
  | {
      kind: "done";
      idea: MovementIdea;
      frames: LandmarkFrame[];
      url: string;
      size: { width: number; height: number } | null;
      result: MovementGradeResult;
      reward: TakeReward | null;
    };

function IdeaCard({ idea, record, onPick }: { idea: MovementIdea; record?: { best: number } | undefined; onPick: () => void }) {
  return (
    <button
      type="button"
      data-testid={`idea-${idea.id}`}
      onClick={onPick}
      className={cn(
        focusRingClass,
        "flex w-full flex-col items-start gap-1 rounded-md border border-edge bg-depth px-4 py-3 text-left active:scale-[0.99] [@media(hover:hover)]:hover:border-edge-strong"
      )}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-vanta-lime">{KIND_LABEL[idea.kind]}</span>
        {record ? <span className="font-mono text-[10px] text-fg-subtle">Best {record.best}</span> : null}
      </span>
      <span className="text-sm font-semibold text-fg">{idea.title}</span>
      <span className="text-xs text-fg-muted">{idea.pitch}</span>
    </button>
  );
}

function ClipPicker({ disabled, onFile }: { disabled: boolean; onFile: (file: File | null) => void }) {
  const box = cn(
    focusRingClass,
    "flex min-h-[3.5rem] flex-1 cursor-pointer flex-col items-center justify-center rounded-md border border-dashed border-edge-strong bg-depth px-4 py-3 text-center active:scale-[0.99]",
    disabled && "pointer-events-none opacity-60"
  );
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <label className={box}>
        <span className="text-sm font-semibold text-fg">Film it now</span>
        <input
          type="file"
          accept="video/*"
          capture="environment"
          aria-label="Film it now"
          disabled={disabled}
          onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          className="sr-only"
        />
      </label>
      <label className={box}>
        <span className="text-sm font-semibold text-fg">Choose a clip</span>
        <input
          type="file"
          accept="video/*"
          aria-label="Choose a clip"
          disabled={disabled}
          onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          className="sr-only"
        />
      </label>
    </div>
  );
}

function LabVideo({ url, frames, size }: { url: string; frames: LandmarkFrame[]; size: { width: number; height: number } | null }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [ms, setMs] = useState(0);
  const [lines, setLines] = useState(true);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = ref.current;
      if (v) setMs(v.currentTime * 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const segments = useMemo(() => (lines ? skeletonLines(poseAt(frames, ms)) : []), [frames, ms, lines]);
  const aspect = size ? `${size.width} / ${size.height}` : "9 / 16";
  return (
    <div className="space-y-2">
      <div
        data-testid="lab-video"
        className="relative mx-auto max-h-[52vh] overflow-hidden rounded-md bg-black ring-1 ring-white/10"
        style={{ aspectRatio: aspect, width: `min(100%, calc(52vh * (${aspect})))` }}
      >
        <video ref={ref} src={url} playsInline muted loop controls preload="auto" className="absolute inset-0 h-full w-full object-fill" />
        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {segments.map((line) => (
            <line
              key={line.id}
              x1={line.from.x * 100}
              y1={line.from.y * 100}
              x2={line.to.x * 100}
              y2={line.to.y * 100}
              className={LINE_CLASS[line.side]}
              strokeWidth={3}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      </div>
      <button type="button" className={pill(lines)} aria-pressed={lines} onClick={() => setLines((v) => !v)}>
        Body lines
      </button>
    </div>
  );
}

const GRADE_TONE: Record<string, string> = {
  S: "text-vanta-lime",
  A: "text-vanta-lime",
  B: "text-vanta-cyan",
  C: "text-fg",
  D: "text-fg-muted",
};

export function Takeaway({ idea, result, reward }: { idea: MovementIdea; result: MovementGradeResult; reward: TakeReward | null }) {
  if (!result.graded) {
    return (
      <div data-testid="lab-not-graded" className="rounded-md border border-edge bg-depth p-4">
        <p className="font-display text-2xl font-bold text-fg">Not graded</p>
        <p className="mt-1 text-sm text-fg-muted">{result.reason}</p>
      </div>
    );
  }
  return (
    <div data-testid="lab-takeaway" className="space-y-3">
      <div className="flex items-end justify-between gap-3 rounded-md border border-edge bg-depth p-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-fg-subtle">{idea.title}</p>
          <p className="mt-1 text-sm text-fg">{result.strength?.text}</p>
          {result.fix ? (
            <p data-testid="lab-fix" className="mt-1 text-sm text-fg-muted">
              <span className="font-semibold text-fg">Next take: </span>
              {result.fix.text}
            </p>
          ) : null}
        </div>
        <div className="shrink-0 text-right">
          <p data-testid="lab-grade" className={cn("font-display text-5xl font-bold leading-none", GRADE_TONE[result.grade ?? "D"])}>
            {result.grade}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-fg">
            {result.score}
            <span className="text-fg-subtle">/100</span>
          </p>
          <p data-testid="lab-tier" className="font-mono text-[10px] uppercase tracking-[0.14em] text-fg-subtle">
            {result.tier} tier
          </p>
        </div>
      </div>

      {reward ? (
        <div data-testid="lab-reward" className="rounded-md border border-vanta-lime/40 bg-vanta-lime/[0.06] p-4">
          <p className="text-sm text-fg">
            {reward.newBest
              ? `New personal best on ${idea.title}.`
              : reward.previousBest == null
                ? `First take on ${idea.title}. That's your mark to beat.`
                : `Your best on ${idea.title} is ${reward.previousBest}.`}
          </p>
          {reward.badges.length ? (
            <ul className="mt-2 flex flex-wrap gap-2">
              {reward.badges.map((b) => (
                <li key={b.id} className="rounded-sm border border-vanta-lime/50 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-vanta-lime" title={b.detail}>
                  {b.title}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-2 text-[11px] text-fg-subtle">Bests are kept in this browser only.</p>
        </div>
      ) : null}

      <ul data-testid="lab-measures" className="space-y-2">
        {result.measures.map((m) => (
          <li key={m.id} className="rounded-sm border border-edge bg-depth px-3 py-2">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="text-fg">{m.label}</span>
              <span className="font-mono tabular-nums text-fg">{m.score ?? "–"}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-edge">
              <div className="h-1.5 rounded-full bg-vanta-lime" style={{ width: `${m.score ?? 0}%` }} />
            </div>
            <p className="mt-1 text-xs text-fg-subtle">{m.reason ?? m.display}</p>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-fg-subtle">
        A provisional lab grade from what the camera sees in 2D. It isn&apos;t your Vanta grade and isn&apos;t saved to your record.
      </p>
    </div>
  );
}

/**
 * Movement Lab: an ideas deck, then any clip graded on this device with the
 * general grader. The clip is never uploaded or saved; only personal bests
 * stay in this browser.
 */
export function MovementLabScreen({
  rand,
  initialSport,
  initialIdeaId,
}: {
  rand?: () => number;
  /** Sport filter to start on, e.g. from the solo setup. Unknown values fall back to "Any". */
  initialSport?: string | null;
  /** Idea to open straight away, e.g. the solo first session. Unknown ids show the deck. */
  initialIdeaId?: string | null;
} = {}) {
  const [stage, setStage] = useState<Stage>(() => {
    const idea = initialIdeaId ? (getIdea(initialIdeaId) ?? exerciseIdea(initialIdeaId)) : null;
    return idea ? { kind: "idea", idea } : { kind: "browse" };
  });
  const [sport, setSport] = useState<string>(() =>
    initialSport && ideaSports().includes(initialSport) ? initialSport : "Any"
  );
  const [records, setRecords] = useState<LabRecords>({});
  useEffect(() => setRecords(loadRecords()), []);

  const doneUrl = stage.kind === "done" ? stage.url : null;
  useEffect(() => {
    return () => {
      if (doneUrl) URL.revokeObjectURL(doneUrl);
    };
  }, [doneUrl]);

  const ideas = ideasForSport(sport);

  const onFile = async (idea: MovementIdea, file: File | null) => {
    if (!file) return;
    setStage({ kind: "reading", idea });
    const read = await extractClientPoseFromVideoFile(file, {
      cameraAngle: idea.view,
      denseSampleHz: REP_ANALYSIS_SAMPLE_HZ,
      timeoutMs: REP_ANALYSIS_LOOP_TIMEOUT_MS,
    });
    if (!read.ok || read.frames.length === 0) {
      setStage({
        kind: "failed",
        idea,
        message: "The body couldn't be tracked in this clip. Try one with the whole body in view and steady light.",
      });
      return;
    }
    const size = read.videoWidth > 0 && read.videoHeight > 0 ? { width: read.videoWidth, height: read.videoHeight } : null;
    const result = gradeMovement({ idea, frames: read.frames, videoSize: size });
    const reward = result.graded && result.score != null ? recordTake(idea.id, result.score) : null;
    if (reward) setRecords(reward.records);
    setStage({ kind: "done", idea, frames: read.frames, url: URL.createObjectURL(file), size, result, reward });
  };

  if (stage.kind === "done") {
    return (
      <div className="space-y-4" data-testid="movement-lab-screen">
        <LabVideo url={stage.url} frames={stage.frames} size={stage.size} />
        <Takeaway idea={stage.idea} result={stage.result} reward={stage.reward} />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="primary" onClick={() => setStage({ kind: "idea", idea: stage.idea })}>
            Go again
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setStage({ kind: "idea", idea: surpriseIdea(stage.idea.id, rand) })}>
            Try another idea
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setStage({ kind: "browse" })}>
            All ideas
          </Button>
        </div>
      </div>
    );
  }

  if (stage.kind !== "browse") {
    const { idea } = stage;
    return (
      <div className="space-y-4" data-testid="movement-lab-screen">
        <div data-testid="idea-detail" className="space-y-2 rounded-md border border-edge bg-depth p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-vanta-lime">{KIND_LABEL[idea.kind]}</p>
          <h2 className="text-lg font-semibold text-fg">{idea.title}</h2>
          <p className="text-sm text-fg-muted">{idea.howTo}</p>
          <p className="text-xs text-fg-subtle">
            Camera: {cameraLabel(idea.view)}, whole body in frame. Graded on {measureList(idea).toLowerCase()}.
          </p>
          {records[idea.id] ? <p className="text-xs text-fg-subtle">Your best: {records[idea.id]!.best}</p> : null}
        </div>
        <ClipPicker disabled={stage.kind === "reading"} onFile={(f) => void onFile(idea, f)} />
        <p className="text-xs text-fg-subtle">Read on this device. The clip is not uploaded or saved.</p>
        {stage.kind === "reading" ? <p className="text-sm text-fg-muted">Reading the clip on this device…</p> : null}
        {stage.kind === "failed" ? <p className="text-sm text-fg-muted">{stage.message}</p> : null}
        <div className="flex flex-wrap gap-2">
          {idea.id.startsWith(EXERCISE_IDEA_PREFIX) ? (
            <Link href="/app/grade/movement-lab/library" className={linkButtonClasses({ size: "sm" })} data-testid="back-to-library">
              Exercise library
            </Link>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => setStage({ kind: "browse" })}>
            All ideas
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5" data-testid="movement-lab-screen">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-fg">Film any movement, get a grade</h2>
        <p className="text-sm text-fg-muted">Pick an idea or go freestyle. Vanta reads the clip on this device and gives you a grade, a tier and one thing to fix.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={() => setStage({ kind: "idea", idea: surpriseIdea(null, rand) })} data-testid="surprise-me">
          Surprise me
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setStage({ kind: "idea", idea: FREESTYLE })} data-testid="freestyle">
          Freestyle
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2" data-testid="lab-library-links">
        <Link
          href="/app/grade/movement-lab/library"
          className={cn(focusRingClass, "flex flex-col gap-1 rounded-md border border-edge bg-depth px-4 py-3 active:scale-[0.99]")}
        >
          <span className="text-sm font-semibold text-fg">Exercise library</span>
          <span className="text-xs text-fg-muted">{allExercises().length} exercises, each with a camera grade. Search by name, level or intent.</span>
        </Link>
        <Link
          href="/app/grade/movement-lab/builder"
          className={cn(focusRingClass, "flex flex-col gap-1 rounded-md border border-edge bg-depth px-4 py-3 active:scale-[0.99]")}
        >
          <span className="text-sm font-semibold text-fg">Build a workout</span>
          <span className="text-xs text-fg-muted">Pick a goal, a level and an intent. Get a session in training order.</span>
        </Link>
      </div>

      <div role="group" aria-labelledby="ml-sport">
        <p id="ml-sport" className="label mb-2">
          Your sport
        </p>
        <div className="flex flex-wrap gap-2">
          {ideaSports().map((s) => (
            <button key={s} type="button" aria-pressed={sport === s} onClick={() => setSport(s)} className={pill(sport === s)}>
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2" data-testid="idea-deck">
        {ideas.map((idea) => (
          <IdeaCard key={idea.id} idea={idea} record={records[idea.id]} onPick={() => setStage({ kind: "idea", idea })} />
        ))}
      </div>
    </div>
  );
}
