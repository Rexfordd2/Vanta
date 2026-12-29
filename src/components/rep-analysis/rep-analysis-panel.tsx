"use client";

import { useId, useState, type Dispatch } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AiNote, AnalyzedRep, RepAnalysis, RepCheck, RepVerdict, TravelSample, TravelUnit } from "@/lib/rep-analysis/rep-analysis";
import type { JointReading } from "@/lib/rep-analysis/rep-joints";
import { formatClock, type CoachReview, type CoachReviewAction } from "@/lib/rep-analysis/coach-notes";
import { scoreTone, SCORE_TONE_CLASSES } from "@/lib/rep-analysis/analysis-live";

const CAMERA_LABELS: Record<string, string> = {
  front: "Front",
  front_45: "Front 45°",
  side: "Side",
  rear: "Rear",
  rear_45: "Rear 45°",
  three_quarter: "Three quarter",
};

export function cameraLabel(angle: string): string {
  return CAMERA_LABELS[angle] ?? angle;
}

/** The rep the playhead sits in, or the last rep that started before it. */
export function repAtTime(reps: readonly AnalyzedRep[], ms: number): AnalyzedRep | null {
  let found: AnalyzedRep | null = null;
  for (const rep of reps) {
    if (rep.startMs <= ms) found = rep;
    if (ms >= rep.startMs && ms <= rep.endMs) return rep;
  }
  return found ?? reps[0] ?? null;
}

/** The latest phase reached at this time within the rep, or null before the first one. */
export function phaseAtTime(rep: AnalyzedRep | null, ms: number): string | null {
  if (!rep) return null;
  let current: string | null = null;
  for (const phase of rep.phases) if (phase.timestampMs <= ms) current = phase.id;
  return current;
}

function Section({ title, children, testId }: { title: string; children: React.ReactNode; testId: string }) {
  return (
    <section data-testid={testId} className="border-t border-edge/60 pt-3">
      <h3 className="label mb-2">{title}</h3>
      {children}
    </section>
  );
}

export function RepHeader({ analysis, rep }: { analysis: RepAnalysis; rep: AnalyzedRep | null }) {
  const total = analysis.reps.length;
  return (
    <header data-testid="rep-header" className="flex items-start justify-between gap-3">
      <div>
        <p className="text-base font-semibold text-fg">{analysis.exercise?.title ?? analysis.movementId}</p>
        <p className="text-xs text-fg-subtle">
          {cameraLabel(analysis.cameraAngle)} view · {total === 0 ? "no reps found" : `rep ${rep?.index ?? 1} of ${total}`}
        </p>
      </div>
      <div className="text-right">
        <p className="font-mono text-2xl text-fg" aria-label="Set score">
          {analysis.setScore == null ? "—" : analysis.setScore}
          <span className="text-sm text-fg-subtle">/100</span>
        </p>
        <p className="text-[11px] text-fg-subtle">
          Set score from {analysis.scoredCount} scored {analysis.scoredCount === 1 ? "rep" : "reps"}
        </p>
      </div>
    </header>
  );
}

export function PhaseBar({ phases, current }: { phases: { id: string; label: string }[]; current: string | null }) {
  return (
    <ol data-testid="phase-bar" className="flex gap-1" aria-label="Phases">
      {phases.map((phase) => {
        const lit = phase.id === current;
        return (
          <li
            key={phase.id}
            aria-current={lit ? "step" : undefined}
            className={cn(
              "flex-1 rounded-sm border px-1.5 py-1 text-center text-[11px]",
              lit ? "border-signal-red bg-signal-red/15 text-fg" : "border-edge bg-depth text-fg-subtle"
            )}
          >
            {phase.label}
          </li>
        );
      })}
    </ol>
  );
}

export function RepCards({
  reps,
  activeIndex,
  onSelect,
}: {
  reps: readonly AnalyzedRep[];
  activeIndex: number | null;
  onSelect: (rep: AnalyzedRep) => void;
}) {
  if (reps.length === 0) {
    return (
      <p data-testid="rep-cards" className="text-sm text-fg-subtle">
        No full rep was found. Try a clip with the whole movement in view.
      </p>
    );
  }
  return (
    <div data-testid="rep-cards" className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1">
      {reps.map((rep) => {
        const tone = SCORE_TONE_CLASSES[scoreTone(rep.score)];
        const active = rep.index === activeIndex;
        return (
          <button
            key={rep.index}
            type="button"
            onClick={() => onSelect(rep)}
            aria-pressed={active}
            aria-label={`Rep ${rep.index}, ${rep.scored ? `score ${rep.score}` : "not scored"}`}
            className={cn(
              "min-w-[4.75rem] snap-start rounded-md border px-2.5 py-2 text-left transition-colors active:scale-[0.98]",
              active ? cn("border-transparent bg-raised ring-2", tone.ring) : "border-edge bg-depth"
            )}
          >
            <span className="block text-[11px] text-fg-subtle">Rep {rep.index}</span>
            <span className={cn("block font-display text-2xl font-bold leading-tight tabular-nums", rep.scored ? "text-fg" : "text-fg-subtle")}>
              {rep.scored ? rep.score : "—"}
            </span>
            {rep.scored ? (
              <span className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-edge">
                <span className={cn("block h-full rounded-full", tone.fill)} style={{ width: `${Math.max(0, Math.min(100, rep.score ?? 0))}%` }} />
              </span>
            ) : (
              <span className="block text-[10px] text-fg-subtle">not scored</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const GRAPH_W = 320;
const GRAPH_H = 140;

function path(samples: readonly TravelSample[], pick: (s: TravelSample) => number | null, x: (ms: number) => number, y: (v: number) => number) {
  let d = "";
  let pen = false;
  for (const s of samples) {
    const v = pick(s);
    if (v == null) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${x(s.timestampMs).toFixed(1)},${y(v).toFixed(1)} `;
    pen = true;
  }
  return d.trim();
}

export function TravelGraph({
  travel,
  unit,
  durationMs,
  currentMs,
  reps = [],
}: {
  travel: readonly TravelSample[];
  unit: TravelUnit;
  durationMs: number;
  currentMs: number;
  /** Optional: rep spans, numbered along the top. */
  reps?: readonly AnalyzedRep[];
}) {
  const clipId = useId().replace(/:/g, "");
  const values = travel.map((s) => s.value).filter((v): v is number => v != null);
  const speeds = travel.map((s) => s.speed).filter((v): v is number => v != null);
  if (values.length < 2) {
    return (
      <p data-testid="travel-graph" className="text-sm text-fg-subtle">
        Waiting: the hips weren&apos;t tracked well enough to draw travel.
      </p>
    );
  }
  const span = Math.max(durationMs, travel[travel.length - 1]?.timestampMs ?? 1, 1);
  const x = (ms: number) => (ms / span) * GRAPH_W;
  const top = GRAPH_H * 0.58;
  const vMin = Math.min(0, ...values);
  const vMax = Math.max(0, ...values);
  const yTravel = (v: number) => 6 + (1 - (v - vMin) / Math.max(vMax - vMin, 1e-6)) * (top - 12);
  const sAbs = Math.max(...speeds.map(Math.abs), 1e-6);
  const speedTop = top + 6;
  const speedMid = speedTop + (GRAPH_H - speedTop - 4) / 2;
  const ySpeed = (v: number) => speedMid - (v / sAbs) * ((GRAPH_H - speedTop - 4) / 2);
  const travelUnit = unit === "cm" ? "cm" : "% height";
  const speedUnit = unit === "cm" ? "m/s" : "% height/s";
  const markerX = Math.min(GRAPH_W, Math.max(0, x(currentMs)));
  const travelPath = path(travel, (s) => s.value, x, yTravel);
  const speedPath = path(travel, (s) => s.speed, x, ySpeed);
  let nowValue: number | null = null;
  let nowGap = Infinity;
  for (const s of travel) {
    const gap = Math.abs(s.timestampMs - currentMs);
    if (s.value != null && gap < nowGap) {
      nowGap = gap;
      nowValue = s.value;
    }
  }
  if (nowGap > 250) nowValue = null;
  return (
    <figure data-testid="travel-graph" className="space-y-1">
      <svg viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`} className="h-auto w-full" role="img" aria-label={`Hip travel in ${travelUnit} and speed in ${speedUnit} over time`}>
        <defs>
          <clipPath id={`played-${clipId}`}>
            <rect x={0} y={0} width={markerX} height={GRAPH_H} />
          </clipPath>
        </defs>
        {reps.map((rep) => (
          <g key={rep.index} data-testid={`graph-rep-${rep.index}`}>
            <rect
              x={x(rep.startMs)}
              y={0}
              width={Math.max(x(rep.endMs) - x(rep.startMs), 1)}
              height={GRAPH_H}
              className={currentMs >= rep.startMs && currentMs <= rep.endMs ? "fill-fg/[0.06]" : "fill-transparent"}
            />
            <text x={x(rep.startMs) + 2} y={9} className="fill-fg-subtle font-mono" fontSize={8}>
              {rep.index}
            </text>
          </g>
        ))}
        <line x1={0} x2={GRAPH_W} y1={yTravel(0)} y2={yTravel(0)} className="stroke-edge" strokeWidth={0.5} />
        <path d={travelPath} fill="none" className="stroke-vanta-cyan/30" strokeWidth={1.6} />
        <path d={travelPath} fill="none" className="stroke-vanta-cyan" strokeWidth={1.8} clipPath={`url(#played-${clipId})`} />
        <line x1={0} x2={GRAPH_W} y1={speedMid} y2={speedMid} className="stroke-edge" strokeWidth={0.5} />
        {speeds.length >= 2 ? (
          <>
            <path d={speedPath} fill="none" className="stroke-signal-red/25" strokeWidth={1.2} />
            <path d={speedPath} fill="none" className="stroke-signal-red" strokeWidth={1.3} clipPath={`url(#played-${clipId})`} />
          </>
        ) : null}
        <line data-testid="graph-marker" x1={markerX} x2={markerX} y1={0} y2={GRAPH_H} className="stroke-fg" strokeWidth={1} />
        {nowValue != null ? (
          <circle data-testid="graph-now" cx={markerX} cy={yTravel(nowValue)} r={3} className="fill-vanta-cyan stroke-canvas" strokeWidth={1} />
        ) : null}
      </svg>
      <figcaption className="flex justify-between text-[11px] text-fg-subtle">
        <span className="flex items-center gap-1">
          <span className="inline-block h-1.5 w-3 rounded-full bg-vanta-cyan" aria-hidden /> Hip travel ({travelUnit}, up is +)
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-1.5 w-3 rounded-full bg-signal-red" aria-hidden /> Speed ({speedUnit})
        </span>
      </figcaption>
    </figure>
  );
}

export function JointList({ readings }: { readings: readonly JointReading[] }) {
  return (
    <ol data-testid="joint-list" className="space-y-1">
      {readings.map((r) => (
        <li key={r.id} className="flex items-center justify-between text-sm">
          <span className="flex items-center gap-2">
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-signal-red text-[11px] font-semibold text-white">
              {r.number}
            </span>
            {r.label}
          </span>
          <span className="font-mono text-fg">{r.value ?? "waiting"}</span>
        </li>
      ))}
      <li className="text-[11px] text-fg-subtle">Angles are what the camera sees (2D), not measured in 3D.</li>
    </ol>
  );
}

function seconds(value: { label: string; seconds: number | null; reason?: string } | null) {
  if (!value) return null;
  return (
    <div key={value.label} className="flex justify-between text-sm">
      <dt>{value.label}</dt>
      <dd className="font-mono text-fg" title={value.reason}>
        {value.seconds == null ? "waiting" : `${value.seconds.toFixed(2)} s`}
      </dd>
    </div>
  );
}

export function RepNumbersList({ rep, unit }: { rep: AnalyzedRep | null; unit: TravelUnit }) {
  if (!rep) return <p data-testid="rep-numbers" className="text-sm text-fg-subtle">Waiting for a rep.</p>;
  const n = rep.numbers;
  const speedUnit = unit === "cm" ? "m/s" : "% height/s";
  return (
    <dl data-testid="rep-numbers" className="space-y-1">
      {seconds(n.lowering)}
      {seconds(n.pause)}
      {seconds(n.lift)}
      <div className="flex justify-between text-sm">
        <dt>Peak speed</dt>
        <dd className="font-mono text-fg">{n.peakSpeed == null ? "waiting" : `${n.peakSpeed.toFixed(2)} ${speedUnit}`}</dd>
      </div>
      <div className="flex justify-between text-sm">
        <dt>Average lowering speed</dt>
        <dd className="font-mono text-fg">
          {n.averageLoweringSpeed == null ? "waiting" : `${n.averageLoweringSpeed.toFixed(2)} ${speedUnit}`}
        </dd>
      </div>
      {n.reason ? <p className="text-[11px] text-fg-subtle">{n.reason}</p> : null}
    </dl>
  );
}

const CHECK_STYLE: Record<RepCheck["status"], string> = {
  pass: "text-signal-green",
  fail: "text-signal-red",
  waiting: "text-fg-subtle",
};

export function RepChecksList({ checks }: { checks: readonly RepCheck[] }) {
  return (
    <ul data-testid="rep-checks" className="space-y-1">
      {checks.map((check) => (
        <li key={check.faultId} className="flex justify-between gap-2 text-sm">
          <span>{check.label}</span>
          <span className={cn("font-mono text-xs uppercase", CHECK_STYLE[check.status])} title={check.reason}>
            {check.status}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function VerdictBar({ verdict, review }: { verdict: RepVerdict; review: CoachReview }) {
  const tone =
    verdict.tone === "fix"
      ? "border-signal-red bg-signal-red/15"
      : verdict.tone === "good"
        ? "border-signal-green bg-signal-green/15"
        : "border-edge bg-depth";
  return (
    <div data-testid="verdict-bar" className={cn("rounded-sm border px-3 py-2", tone)}>
      <p className="text-[11px] uppercase tracking-[0.12em] text-fg-subtle">AI verdict</p>
      <p className="text-sm font-semibold text-fg">{verdict.text}</p>
      {verdict.measured ? <p className="text-xs text-fg-muted">Measured: {verdict.measured}</p> : null}
      {verdict.target ? <p className="text-xs text-fg-muted">Target: {verdict.target}</p> : null}
      {verdict.repsSeen ? <p className="text-xs text-fg-subtle">Seen on {verdict.repsSeen} scored {verdict.repsSeen === 1 ? "rep" : "reps"}</p> : null}
      {review.verdict.kind === "agree" ? <p className="mt-1 text-xs text-fg">Coach agrees with the AI verdict.</p> : null}
      {review.verdict.kind === "override" ? (
        <p className="mt-1 text-xs text-fg">
          <span className="font-semibold">Coach verdict:</span> {review.verdict.text}
        </p>
      ) : null}
    </div>
  );
}

export function UnscoredReps({ reps, onSelect }: { reps: readonly AnalyzedRep[]; onSelect: (rep: AnalyzedRep) => void }) {
  const unscored = reps.filter((r) => !r.scored);
  return (
    <div data-testid="unscored-reps">
      <p className="text-xs font-semibold text-fg">Reps the AI couldn&apos;t score</p>
      {unscored.length === 0 ? (
        <p className="text-xs text-fg-subtle">None.</p>
      ) : (
        <ul className="space-y-1">
          {unscored.map((rep) => (
            <li key={rep.index} className="text-xs">
              <button type="button" className="underline" onClick={() => onSelect(rep)}>
                Rep {rep.index}
              </button>
              : {rep.notScoredReason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

let noteCounter = 0;

export function NotesPanel({
  aiNotes,
  reps,
  review,
  dispatch,
  currentMs,
  activeRep,
  onSeek,
}: {
  aiNotes: readonly AiNote[];
  reps: readonly AnalyzedRep[];
  review: CoachReview;
  dispatch: Dispatch<CoachReviewAction>;
  currentMs: number;
  activeRep: AnalyzedRep | null;
  onSeek: (ms: number) => void;
}) {
  const [text, setText] = useState("");
  const [pin, setPin] = useState<"rep" | "time">("rep");
  const [override, setOverride] = useState("");
  const addNote = () => {
    noteCounter += 1;
    dispatch({
      type: "add_note",
      id: `coach-${Date.now()}-${noteCounter}`,
      text,
      repIndex: pin === "rep" ? (activeRep?.index ?? null) : null,
      timestampMs: pin === "time" ? currentMs : null,
      at: Date.now(),
    });
    setText("");
  };
  return (
    <div data-testid="notes-panel" className="space-y-3">
      <div>
        <p className="text-xs font-semibold text-fg">
          <span className="mr-1 rounded-sm bg-depth px-1 py-0.5 font-mono text-[10px]">AI</span>
          What the scoring engine saw
        </p>
        {aiNotes.length === 0 ? (
          <p className="text-xs text-fg-subtle">No faults flagged on scored reps.</p>
        ) : (
          <ul className="space-y-1">
            {aiNotes.map((note) => (
              <li key={note.id} className="text-xs">
                Rep {note.repIndex}: {note.text} <span className="text-fg-subtle">({note.confidence}% confidence)</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold text-fg">
          <span className="mr-1 rounded-sm bg-signal-red/20 px-1 py-0.5 font-mono text-[10px]">Coach</span>
          Coach notes
        </p>
        <p className="text-[11px] text-fg-subtle">Not saved yet. Notes stay on this screen until it closes.</p>
        {review.notes.length > 0 ? (
          <ul className="space-y-1">
            {review.notes.map((note) => (
              <li key={note.id} className="flex items-start justify-between gap-2 text-xs">
                <span>
                  {note.repIndex != null ? (
                    <button type="button" className="underline" onClick={() => onSeek(reps.find((r) => r.index === note.repIndex)?.jumpToMs ?? 0)}>
                      Rep {note.repIndex}
                    </button>
                  ) : (
                    <button type="button" className="underline" onClick={() => onSeek(note.timestampMs ?? 0)}>
                      {formatClock(note.timestampMs ?? 0)}
                    </button>
                  )}
                  : {note.text}
                </span>
                <button type="button" aria-label="Remove note" className="text-fg-subtle" onClick={() => dispatch({ type: "remove_note", id: note.id })}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <label className="block text-xs">
          <span className="sr-only">Coach note</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            placeholder="Add a coach note"
            className="w-full rounded-sm border border-edge bg-depth p-2 text-sm text-fg"
          />
        </label>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1">
            <input type="radio" name="pin" checked={pin === "rep"} onChange={() => setPin("rep")} disabled={!activeRep} />
            Pin to rep {activeRep?.index ?? ""}
          </label>
          <label className="flex items-center gap-1">
            <input type="radio" name="pin" checked={pin === "time"} onChange={() => setPin("time")} />
            Pin to {formatClock(currentMs)}
          </label>
          <Button size="sm" variant="secondary" onClick={addNote} disabled={!text.trim()}>
            Add note
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "agree", at: Date.now() })}>
            Agree with AI
          </Button>
          <input
            value={override}
            onChange={(e) => setOverride(e.target.value)}
            placeholder="Coach verdict"
            aria-label="Coach verdict"
            className="min-w-0 flex-1 rounded-sm border border-edge bg-depth px-2 py-1 text-sm text-fg"
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={!override.trim()}
            onClick={() => {
              dispatch({ type: "override", text: override, at: Date.now() });
              setOverride("");
            }}
          >
            Override
          </Button>
          {review.verdict.kind !== "none" ? (
            <Button size="sm" variant="ghost" onClick={() => dispatch({ type: "clear_verdict" })}>
              Clear
            </Button>
          ) : null}
        </div>
      </div>
      <UnscoredReps reps={reps} onSelect={(rep) => onSeek(rep.jumpToMs)} />
    </div>
  );
}

type PanelTab = "live" | "rep" | "coach";

function PanelTabs({ tab, onTab, repIndex }: { tab: PanelTab; onTab: (tab: PanelTab) => void; repIndex: number | null }) {
  const tabs: { id: PanelTab; label: string }[] = [
    { id: "live", label: "Live" },
    { id: "rep", label: repIndex != null ? `Rep ${repIndex}` : "Rep" },
    { id: "coach", label: "Coach" },
  ];
  return (
    <div role="tablist" aria-label="Analysis sections" data-testid="panel-tabs" className="grid grid-cols-3 gap-1 rounded-md border border-edge bg-depth p-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          id={`ra-tab-${t.id}`}
          aria-selected={tab === t.id}
          aria-controls={`ra-panel-${t.id}`}
          onClick={() => onTab(t.id)}
          className={cn(
            "min-h-[2.5rem] rounded-sm text-xs font-mono uppercase tracking-[0.12em] transition-colors",
            tab === t.id ? "bg-raised text-fg shadow-vanta-sm" : "text-fg-subtle"
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

function TabPanel({ id, tab, children }: { id: PanelTab; tab: PanelTab; children: React.ReactNode }) {
  // Kept mounted so a half-typed coach note survives switching tabs.
  return (
    <div role="tabpanel" id={`ra-panel-${id}`} aria-labelledby={`ra-tab-${id}`} hidden={tab !== id} className="space-y-3">
      {children}
    </div>
  );
}

/**
 * The panel under (phone) or beside (wide screen) the video. Order is what
 * the athlete needs first: rep scores, the one fix, then the detail in
 * three tabs. The grade itself is drawn on the video; the header repeats it
 * on wide screens, where the panel sits apart from the video.
 */
export function RepAnalysisPanel({
  analysis,
  currentMs,
  durationMs,
  readings,
  review,
  dispatch,
  onSeek,
}: {
  analysis: RepAnalysis;
  currentMs: number;
  durationMs: number;
  readings: readonly JointReading[];
  review: CoachReview;
  dispatch: Dispatch<CoachReviewAction>;
  onSeek: (ms: number) => void;
}) {
  const [tab, setTab] = useState<PanelTab>("live");
  const rep = repAtTime(analysis.reps, currentMs);
  const phase = rep && currentMs >= rep.startMs && currentMs <= rep.endMs + 250 ? phaseAtTime(rep, currentMs) : null;
  const scale = analysis.scale;
  return (
    <div data-testid="rep-analysis-panel" className="space-y-3">
      <div className="hidden md:block">
        <RepHeader analysis={analysis} rep={rep} />
      </div>
      <RepCards reps={analysis.reps} activeIndex={rep?.index ?? null} onSelect={(r) => onSeek(r.jumpToMs)} />
      {rep && !rep.scored ? (
        <p data-testid="not-scored-reason" className="rounded-sm border border-edge bg-depth px-2 py-1 text-xs text-fg-muted">
          Rep {rep.index} not scored: {rep.notScoredReason}
        </p>
      ) : null}
      <VerdictBar verdict={analysis.verdict} review={review} />
      <PanelTabs tab={tab} onTab={setTab} repIndex={rep?.index ?? null} />
      <TabPanel id="live" tab={tab}>
        <PhaseBar phases={analysis.phases} current={phase} />
        <Section title={analysis.exercise?.travelLabel ?? "Travel and speed"} testId="section-graph">
          <TravelGraph travel={analysis.travel} unit={analysis.unit} durationMs={durationMs} currentMs={currentMs} reps={analysis.reps} />
          <p data-testid="scale-note" className="mt-1 text-[11px] text-fg-subtle">
            {scale.ok && analysis.unit === "cm"
              ? `Scale: ${scale.scale.heightCm} cm height over ${Math.round(scale.scale.spanPx)} px (${scale.scale.spanPoints === "nose_to_heel" ? "nose to heel" : "nose to ankle"}) = ${scale.scale.cmPerPx.toFixed(3)} cm per px.`
              : "Distances are a share of standing height, not centimetres."}
          </p>
        </Section>
        <Section title="Joints now" testId="section-joints">
          <JointList readings={readings} />
        </Section>
      </TabPanel>
      <TabPanel id="rep" tab={tab}>
        <Section title={rep ? `Rep ${rep.index} numbers` : "Rep numbers"} testId="section-numbers">
          <RepNumbersList rep={rep} unit={analysis.unit} />
        </Section>
        <Section title={rep ? `Rep ${rep.index} checks` : "Rep checks"} testId="section-checks">
          <RepChecksList checks={rep?.checks ?? []} />
        </Section>
      </TabPanel>
      <TabPanel id="coach" tab={tab}>
        <Section title="Coach and AI notes" testId="section-notes">
          <NotesPanel
            aiNotes={analysis.aiNotes}
            reps={analysis.reps}
            review={review}
            dispatch={dispatch}
            currentMs={currentMs}
            activeRep={rep}
            onSeek={onSeek}
          />
        </Section>
      </TabPanel>
      {analysis.notes.length > 0 ? (
        <ul data-testid="analysis-notes" className="space-y-1 text-[11px] text-fg-subtle">
          {analysis.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
      <p className="text-[11px] text-fg-subtle">
        Practice read on this device. Nothing here changes your grade, and the clip is not uploaded or saved.
      </p>
    </div>
  );
}
